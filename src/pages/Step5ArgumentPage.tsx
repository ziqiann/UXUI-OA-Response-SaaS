// Step 5 result screen — "Three-Step-Test Argument" (Agent 5 / argument-agent), built from the real backend
// source (confirmed 2026-11-25 by reading ArgumentStageHandler.java and ArgumentBuilder.java directly — not
// yet seen in a live response, so this page logs every raw objects array once on load, like every other
// step page; check the console first if anything here renders empty).
//
// One ArgumentUnit per amended target claim x examining route (ObjectType.ARGUMENT_UNIT), each carrying the
// Agent 5 spec's four steps under stage_results:
//   - agent_5_0: the claim-vs-base-reference difference statement
//   - agent_5_1: the distinguishing features (green = examiner_retained, carried on from the examiner's own
//     groups; blue = system_newly_formed, found by this agent) and an audit of them
//   - agent_5_2: the overall evaluation mode (rebut the examiner's issue, or adopt it) and, per feature, its
//     actual technical problem / technical effect
//   - agent_5_3: per feature, the non-obviousness rebuttal against each of the route's references (which
//     "weapons" it deploys) and one unified argument statement
// agent_5_4 (statement assembly) is Agent 6's job and is always null here.
//
// Grouped here by feature (not as four separate stage_results sections) since 5.1/5.2/5.3 all key off the
// same per-unit feature_id — one card per distinguishing feature holds its text, problem/effect and rebuttal
// together, which is how an attorney actually reviews one.
//
// Gate (confirmed from workflow-service's TextCorrections.java DEBATE Gate + the README): the attorney may
// edit argument TEXT only — claim1_d1_diff_statement, feature_text, basis_note,
// overall_rebuttal_or_adopt_statement, actual_technical_problem, technical_effect, argument_text,
// unified_feature_argument_statement — sent as an UPDATE ObjectChange per edited unit (full object, only
// those fields differing). Adding/removing a distinguishing feature needs rerunning Agent 5 with feedback,
// not editable here. decision_details is auto-filled by the backend for this gate when omitted, like Step4.
//
// 2026-12-03 — checked this page against Daai's uploaded alignment doc ("前端收尾对齐说明"), Agent5 row:
//   - "区别特征组按返回数量完整显示，不设置最多4组" — already true below: `distinguishing_features.map(...)`
//     renders every feature the backend returned, no slice/cap. No change needed.
//   - "保留后端来源分类，不把...自行改成..." — source_category only ever renders via SOURCE_TONE, which is
//     keyed off the confirmed two-value union ("examiner_retained"/"system_newly_formed"); no third/invented
//     label is introduced anywhere. No change needed.
//   - "保留八类反驳维度，但按适用结果显示，不要求每组勾选最低数量" — ArgumentDeployedWeapon is confirmed to
//     have exactly 8 values; evidence_rebuttals already renders only the weapons actually deployed for that
//     evidence (no all-8-checkbox UI, no minimum-count validation anywhere). No change needed.
//   - "basis_note等依据说明可展开查看，与正式争辩文字区分" — WAS a plain textarea sitting directly under
//     feature_text with no visual separation. Now wrapped in its own collapsible <details> (see
//     BasisNoteField below), labeled "依据说明 (basis note)" and defaulting closed, so it reads as backing
//     material you expand into, not a second line of the formal argument text above it.
import { useEffect, useState, type CSSProperties } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { StepStepper } from "../components/StepStepper";
import { ReadOnlyBanner } from "../components/ReadOnlyBanner";
import { ConfirmContinueButton } from "../components/ConfirmContinueButton";
import { Pill, type PillTone } from "../components/Pill";
import {
  IssueResolutionPanel,
  buildIssueResolutions,
  hasUnansweredRequiredIssues,
  type IssueResolutionState,
} from "../components/IssueResolutionPanel";
import { getCurrentStageRun, getStageRunByStage, getWorkspace, getWorkspaceObjects, latestLiveObjects, postDecision } from "../api/client";
import type { ArgumentUnitBody, EvidenceBody, IssueBody, OaWorkspace } from "../types/workspace";
import { useReportUnsavedChanges } from "../contexts/UnsavedChangesContext";
import { useToast } from "../components/Toast";

// Was raw hex (#15803d/#eafaf0 for "green") — those don't adapt under dark mode like every other color
// token in the app. Now reuses the same --green/--green-soft pair tokens.css already carries dark variants
// for.
const SOURCE_TONE: Record<"green" | "blue", PillTone> = { green: "green", blue: "blue" };

export function Step5ArgumentPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const readonly = searchParams.get("readonly") === "1";

  const [workspace, setWorkspace] = useState<OaWorkspace | null>(null);
  const [originalUnits, setOriginalUnits] = useState<ArgumentUnitBody[]>([]);
  const [workingUnits, setWorkingUnits] = useState<Record<string, ArgumentUnitBody>>({});
  const [evidenceById, setEvidenceById] = useState<Map<string, EvidenceBody>>(new Map());
  const [issues, setIssues] = useState<IssueBody[]>([]);
  const [issueResolutions, setIssueResolutions] = useState<Record<string, IssueResolutionState>>({});
  const [busy, setBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const { showToast } = useToast();

  useEffect(() => {
    if (!workspaceId) return;
    getWorkspace(workspaceId).then((ws) => {
      const run = getCurrentStageRun(ws);
      console.log("[Step5] raw agent_specific_output (model's unvalidated per-call answers, not what's shown below):", run?.agent_specific_output);
      setWorkspace(ws);
    });
  }, [workspaceId]);

  const stageRun = workspace ? (readonly ? getStageRunByStage(workspace, "debate") : getCurrentStageRun(workspace)) : undefined;

  useEffect(() => {
    if (!workspaceId || !stageRun) return;
    Promise.all([
      getWorkspaceObjects<ArgumentUnitBody>(workspaceId, { objectType: "argument_unit" }),
      getWorkspaceObjects<EvidenceBody>(workspaceId, { objectType: "evidence" }),
      getWorkspaceObjects<IssueBody>(workspaceId, { objectType: "issue" }),
    ]).then(([unitObjs, evidenceObjs, issueObjs]) => {
      console.log("[Step5] raw argument_unit objects:", unitObjs);
      console.log("[Step5] raw issue objects:", issueObjs);
      // latestLiveObjects (see client.ts): never let an already-superseded version of this run's own
      // objects shadow the current one.
      const mine = latestLiveObjects(unitObjs, (o) => o.stage_run_id === stageRun.id).map((o) => o.body);
      setOriginalUnits(mine);
      setWorkingUnits(Object.fromEntries(mine.map((u) => [u.argument_unit_id, u])));
      setEvidenceById(new Map(latestLiveObjects(evidenceObjs, () => true).map((o) => [o.object_id, o.body])));
      setIssues(latestLiveObjects(issueObjs, (o) => o.stage_run_id === stageRun.id).map((o) => o.body));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, stageRun?.id]);

  // 2026-12-06: same guard as Step4/Step6 — isEdited is a hoisted function declaration (below).
  useReportUnsavedChanges(originalUnits.some((u) => isEdited(u.argument_unit_id)));

  if (!workspace) return <p style={{ padding: 32 }}>Loading…</p>;
  if (!stageRun) {
    return <p style={{ padding: 32, color: "var(--red)" }}>No stage run matches workflow.current_run_id — check the console.</p>;
  }
  if (originalUnits.length === 0) {
    return (
      <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto" }}>
        <StepStepper currentStep="three-step-test" workspaceId={workspaceId} />
        {readonly && <ReadOnlyBanner workspace={workspace} />}
        <p style={{ color: "var(--faint)", marginTop: 20 }}>
          Loading the arguments… (or none found for this run — check the console for the raw objects array).
        </p>
      </div>
    );
  }

  function evidenceLabel(evidenceId: string): string {
    return evidenceById.get(evidenceId)?.examiner_label ?? evidenceId;
  }

  function isEdited(unitId: string): boolean {
    const original = originalUnits.find((u) => u.argument_unit_id === unitId);
    return !!original && JSON.stringify(workingUnits[unitId]) !== JSON.stringify(original);
  }

  function update(unitId: string, recipe: (u: ArgumentUnitBody) => ArgumentUnitBody) {
    setWorkingUnits((prev) => ({ ...prev, [unitId]: recipe(prev[unitId]) }));
  }

  async function handleConfirm() {
    if (!workspaceId || !stageRun) return;
    setBusy(true);
    setConfirmError(null);
    try {
      const changes = originalUnits
        .filter((u) => isEdited(u.argument_unit_id))
        .map((u) => ({
          operation: "update",
          object_type: "argument_unit",
          object_id: u.argument_unit_id,
          object: workingUnits[u.argument_unit_id],
        }));
      await postDecision(workspaceId, {
        stage_run_id: stageRun.id,
        decision: "approve",
        // No decision_details: approve() auto-fills argument_edit/modify for this gate when changes is
        // non-empty and decision_details is omitted (see WorkflowServiceImpl.java's approve()).
        ...(changes.length > 0 ? { changes } : {}),
        issue_resolutions: buildIssueResolutions(issues, issueResolutions),
      });
      window.location.href = `/workspaces/${workspaceId}/processing`;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setConfirmError(message);
      showToast(message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
      <StepStepper currentStep="three-step-test" workspaceId={workspaceId} />
      {readonly && <ReadOnlyBanner workspace={workspace} />}
      <div>
        <h2 style={{ fontSize: 24, marginBottom: 4 }}>Three-Step-Test Argument</h2>
        <p style={{ color: "var(--muted)", marginTop: 0 }}>
          One argument per amended claim and examining route — the claim-vs-reference difference, the
          distinguishing features, and the non-obviousness rebuttal for each.
        </p>
      </div>

      <IssueResolutionPanel
        issues={issues}
        resolutions={issueResolutions}
        onChange={(issueId, patch) =>
          setIssueResolutions((prev) => ({ ...prev, [issueId]: { ...(prev[issueId] ?? { status: null, summary: "" }), ...patch } }))
        }
        readonly={readonly}
      />

      {originalUnits.map((original) => {
        const unit = workingUnits[original.argument_unit_id] ?? original;
        return (
          <ArgumentUnitCard
            key={unit.argument_unit_id}
            unit={unit}
            edited={isEdited(unit.argument_unit_id)}
            readonly={readonly}
            evidenceLabel={evidenceLabel}
            update={(recipe) => update(unit.argument_unit_id, recipe)}
          />
        );
      })}

      {confirmError && <p style={{ color: "var(--red)", fontSize: 13 }}>{confirmError}</p>}

      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
        <button type="button" className="btn btn-secondary" onClick={() => navigate(`/workspaces/${workspaceId}/step4?readonly=1`)}>
          ← Previous Step
        </button>
        {!readonly && (
          <ConfirmContinueButton
            onClick={handleConfirm}
            busy={busy}
            blockedReason={
              hasUnansweredRequiredIssues(issues, issueResolutions)
                ? "Resolve all the issues flagged above (pick Resolved / Accept risk / Dismiss and explain why) before continuing."
                : null
            }
          />
        )}
      </div>
    </div>
  );
}

const textareaStyle: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  border: "1px solid var(--rule)",
  borderRadius: 6,
  padding: "8px 10px",
  fontFamily: "inherit",
  fontSize: 13,
  lineHeight: 1.7,
  resize: "vertical",
};

function ArgumentUnitCard({
  unit,
  edited,
  readonly,
  evidenceLabel,
  update,
}: {
  unit: ArgumentUnitBody;
  edited: boolean;
  readonly: boolean;
  evidenceLabel: (id: string) => string;
  update: (recipe: (u: ArgumentUnitBody) => ArgumentUnitBody) => void;
}) {
  const r = unit.stage_results;

  function setDiff(text: string) {
    update((u) => ({ ...u, stage_results: { ...u.stage_results, agent_5_0: { claim1_d1_diff_statement: text } } }));
  }
  function setOverallStatement(text: string) {
    update((u) => ({
      ...u,
      stage_results: { ...u.stage_results, agent_5_2: { ...u.stage_results.agent_5_2, overall_rebuttal_or_adopt_statement: text } },
    }));
  }
  function setFeature(featureId: number, patch: Partial<{ feature_text: string; basis_note: string }>) {
    update((u) => ({
      ...u,
      stage_results: {
        ...u.stage_results,
        agent_5_1: {
          ...u.stage_results.agent_5_1,
          distinguishing_features: u.stage_results.agent_5_1.distinguishing_features.map((f) =>
            f.feature_id === featureId ? { ...f, ...patch } : f
          ),
        },
      },
    }));
  }
  function setProblem(featureId: number, patch: Partial<{ actual_technical_problem: string; technical_effect: string }>) {
    update((u) => ({
      ...u,
      stage_results: {
        ...u.stage_results,
        agent_5_2: {
          ...u.stage_results.agent_5_2,
          technical_problems_table: u.stage_results.agent_5_2.technical_problems_table.map((p) =>
            p.feature_id === featureId ? { ...p, ...patch } : p
          ),
        },
      },
    }));
  }
  function setUnifiedStatement(featureId: number, text: string) {
    update((u) => ({
      ...u,
      stage_results: {
        ...u.stage_results,
        agent_5_3: {
          ...u.stage_results.agent_5_3,
          rebuttals: u.stage_results.agent_5_3.rebuttals.map((p) =>
            p.feature_id === featureId ? { ...p, unified_feature_argument_statement: text } : p
          ),
        },
      },
    }));
  }
  function setEvidenceArgumentText(featureId: number, evidenceIndex: number, text: string) {
    update((u) => ({
      ...u,
      stage_results: {
        ...u.stage_results,
        agent_5_3: {
          ...u.stage_results.agent_5_3,
          rebuttals: u.stage_results.agent_5_3.rebuttals.map((p) =>
            p.feature_id !== featureId
              ? p
              : {
                  ...p,
                  evidence_rebuttals: p.evidence_rebuttals.map((e, i) => (i === evidenceIndex ? { ...e, argument_text: text } : e)),
                },
          ),
        },
      },
    }));
  }

  return (
    <section className="ui-card" style={{ borderColor: edited ? "var(--blue)" : undefined }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
        <h3 style={{ fontSize: 15, margin: 0 }}>
          权利要求{unit.target_claim_number} vs {evidenceLabel(unit.base_evidence_id)}
          {unit.other_evidence_ids.length > 0 && ` (+ ${unit.other_evidence_ids.map(evidenceLabel).join(", ")})`}
        </h3>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {edited && <Pill tone="blue">Edited</Pill>}
          {!r.agent_5_1.audit_result.is_passed && (
            <Pill tone="amber" dot>
              {r.agent_5_1.audit_result.audit_alerts.length} alert(s)
            </Pill>
          )}
        </div>
      </div>
      <span style={{ fontSize: 11, color: "var(--faint)" }}>{unit.route_id}</span>

      {!r.agent_5_1.audit_result.is_passed && (
        <div style={{ marginTop: 10, background: "var(--amber-soft)", borderRadius: 8, padding: "9px 12px", fontSize: 12, color: "var(--ink2)" }}>
          {r.agent_5_1.audit_result.audit_alerts.map((a, i) => (
            <div key={i}>⚠ {a}</div>
          ))}
        </div>
      )}
      {/* audit_result is computed by the backend from the last SAVED version of this unit — editing the
          textareas below only changes local state until Confirm & Continue. Per the alignment doc's "编辑前
          的'已通过'标记不能继续代表编辑后的内容", say so explicitly rather than letting a stale pass/alert
          state silently sit next to text the attorney just changed. */}
      {edited && (
        <p style={{ marginTop: 8, fontSize: 11, color: "var(--faint)", fontStyle: "italic" }}>
          The alert state above reflects the last saved version — it won't update until you Confirm &amp; Continue.
        </p>
      )}

      <div style={{ marginTop: 14 }}>
        <label style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.4 }}>
          5.0 · Claim vs. base reference — difference statement
        </label>
        <textarea
          value={r.agent_5_0.claim1_d1_diff_statement}
          onChange={(e) => !readonly && setDiff(e.target.value)}
          disabled={readonly}
          rows={3}
          style={{ ...textareaStyle, marginTop: 4 }}
        />
      </div>

      <div style={{ marginTop: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <label style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.4 }}>
            5.2 · Overall position
          </label>
          <Pill tone={r.agent_5_2.overall_evaluation_mode === "rebut_examiner_issue" ? "blue" : "amber"}>
            {r.agent_5_2.overall_evaluation_mode === "rebut_examiner_issue" ? "Rebut the examiner" : "Adopt the examiner's issue"}
          </Pill>
        </div>
        <textarea
          value={r.agent_5_2.overall_rebuttal_or_adopt_statement}
          onChange={(e) => !readonly && setOverallStatement(e.target.value)}
          disabled={readonly}
          rows={2}
          style={{ ...textareaStyle, marginTop: 4 }}
        />
      </div>

      <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
        {r.agent_5_1.distinguishing_features.map((feature) => {
          const problem = r.agent_5_2.technical_problems_table.find((p) => p.feature_id === feature.feature_id);
          const rebuttal = r.agent_5_3.rebuttals.find((p) => p.feature_id === feature.feature_id);
          return (
            <div key={feature.feature_id} style={{ border: "1px solid var(--rule2)", borderRadius: 8, padding: 14, background: "var(--surface)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <Pill tone={SOURCE_TONE[feature.source_color]}>
                  Feature {feature.feature_id} · {feature.source_category === "examiner_retained" ? "From examiner" : "Newly found"}
                </Pill>
              </div>
              <textarea
                value={feature.feature_text}
                onChange={(e) => !readonly && setFeature(feature.feature_id, { feature_text: e.target.value })}
                disabled={readonly}
                rows={2}
                style={{ ...textareaStyle, fontWeight: 600 }}
              />
              <details className="ui-details" style={{ marginTop: 6 }}>
                <summary>
                  <span className="ui-details__title-text" style={{ flex: 1, fontSize: 11.5, color: "var(--faint)" }}>
                    依据说明 (basis note)
                  </span>
                  <span className="ui-details__chevron" aria-hidden="true" />
                </summary>
                <div className="ui-details__body">
                  <textarea
                    value={feature.basis_note}
                    onChange={(e) => !readonly && setFeature(feature.feature_id, { basis_note: e.target.value })}
                    disabled={readonly}
                    rows={2}
                    placeholder="Basis note"
                    style={{ ...textareaStyle, fontSize: 12, color: "var(--ink2)" }}
                  />
                </div>
              </details>

              {problem && (
                <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <div>
                    <label style={{ fontSize: 10.5, color: "var(--faint)" }}>Actual technical problem</label>
                    <textarea
                      value={problem.actual_technical_problem}
                      onChange={(e) => !readonly && setProblem(feature.feature_id, { actual_technical_problem: e.target.value })}
                      disabled={readonly}
                      rows={2}
                      style={{ ...textareaStyle, marginTop: 2, fontSize: 12 }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 10.5, color: "var(--faint)" }}>Technical effect</label>
                    <textarea
                      value={problem.technical_effect}
                      onChange={(e) => !readonly && setProblem(feature.feature_id, { technical_effect: e.target.value })}
                      disabled={readonly}
                      rows={2}
                      style={{ ...textareaStyle, marginTop: 2, fontSize: 12 }}
                    />
                  </div>
                  {problem.description_paragraphs.length > 0 && (
                    <div style={{ gridColumn: "1 / -1", fontSize: 11, color: "var(--muted)" }}>
                      Support: {problem.description_paragraphs.map((p) => `[${p}]`).join(" ")}
                    </div>
                  )}
                </div>
              )}

              {rebuttal && (
                <div style={{ marginTop: 10, borderTop: "1px dotted var(--rule)", paddingTop: 10 }}>
                  <label style={{ fontSize: 10.5, color: "var(--faint)", textTransform: "uppercase" }}>Non-obviousness rebuttal</label>
                  {rebuttal.evidence_rebuttals.map((e, i) => (
                    <div key={e.evidence_id + i} style={{ marginTop: 6, background: "var(--card)", border: "1px solid var(--rule2)", borderRadius: 6, padding: "8px 10px" }}>
                      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 4 }}>
                        <span style={{ fontFamily: "var(--mono)", fontWeight: 700, fontSize: 12, color: "var(--blue)" }}>
                          {evidenceLabel(e.evidence_id)}
                        </span>
                        {!e.is_explicitly_cited_in_oa && (
                          <span style={{ fontSize: 10.5, color: "var(--muted)" }}>(not explicitly cited in the OA)</span>
                        )}
                        {e.deployed_weapons.map((w) => (
                          <Pill key={w} tone="purple">
                            {w.replace(/_/g, " ")}
                          </Pill>
                        ))}
                      </div>
                      <textarea
                        value={e.argument_text}
                        onChange={(ev) => !readonly && setEvidenceArgumentText(feature.feature_id, i, ev.target.value)}
                        disabled={readonly}
                        rows={2}
                        style={{ ...textareaStyle, fontSize: 12.5 }}
                      />
                    </div>
                  ))}
                  <textarea
                    value={rebuttal.unified_feature_argument_statement}
                    onChange={(e) => !readonly && setUnifiedStatement(feature.feature_id, e.target.value)}
                    disabled={readonly}
                    rows={2}
                    placeholder="Unified feature argument statement"
                    style={{ ...textareaStyle, marginTop: 6, fontWeight: 600 }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
