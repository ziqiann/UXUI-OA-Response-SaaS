// Step 3 result screen — "Response Strategy" (Agent 3 / strategy-agent), matching the artimuth Figma
// prototype Daai shared ("Low-fi prototype user flow — OA Response Flow.html", isStrategize section) as
// closely as what's actually confirmed from the backend allows.
//
// IMPORTANT — different from Step1/Step2: the finalized strategy data is NOT in agent_specific_output.
// StrategyStageHandler.java puts only the model's raw, unvalidated answer there (keys: model,
// prompt_version, vulnerability_weight, findings_digest, strategy, usage — logged once below, like Step1/2,
// but not otherwise used). The validated StrategyResult (exactly one recommended strategy; Strategy B's
// candidates padded to every real dependent claim; Strategy C's candidates restricted to verbatim
// specification text) is built by StrategyBuilder.java and emitted as an ObjectChange of type
// STRATEGY_RESULT, fetched here via GET /v1/oa-workspaces/{id}/objects?object_type=strategy_result. Issues
// (ObjectType.ISSUE) are proposed the same way, confirmed from WorkflowServiceImpl.applyResult() — both are
// NOT yet seen in a live response, so this page logs the raw objects array once on load; check the console
// first if anything here renders empty.
//
// Left out of this build, on purpose, because nothing in the confirmed schema backs them (rather than guess):
//   - The top case-info bar (Application No. / Case title / Response deadline) from the mockup — no confirmed
//     field holds these yet.
//   - The "Inherited from Agent 2" per-feature soundness cards — Step 2's attorney review state isn't sent to
//     the backend yet (see the TODO in Step2FeatureMappingPage.tsx), so there's nothing real to summarize here.
//   - The mockup's bespoke narrative paragraph ("D1 is the closest prior art...") — that's write-up specific
//     to the mockup's example case, not a field. The real equivalent (why_this_score + route_scores per
//     strategy) is surfaced in each strategy card's "Pipeline's reasoned estimate" panel below.
import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { StepStepper } from "../components/StepStepper";
import { ReadOnlyBanner } from "../components/ReadOnlyBanner";
import { ConfirmContinueButton } from "../components/ConfirmContinueButton";
import { Pill } from "../components/Pill";
import {
  IssueResolutionPanel,
  buildIssueResolutions,
  hasUnansweredRequiredIssues,
  type IssueResolutionState,
} from "../components/IssueResolutionPanel";
import { getCurrentStageRun, getStageRunByStage, getWorkspace, getWorkspaceObjects, latestLiveObject, latestLiveObjects, postDecision } from "../api/client";
import { useToast } from "../components/Toast";
import type {
  IssueBody,
  OaWorkspace,
  ParsingClaim,
  ParsingClaims,
  StrategyDependentClaimPlanItem,
  StrategyDescriptionFeaturePlanItem,
  StrategyEntry,
  StrategyId,
  StrategyResultBody,
} from "../types/workspace";

// English summary for decision_details.decision_summary — required non-blank by
// WorkflowServiceImpl.java's requireWellFormed()-equivalent check in approve() whenever changes is sent.
function buildStrategySelectionSummary(
  strategyResult: StrategyResultBody,
  selectedStrategyId: StrategyId,
  dependentClaims: StrategyDependentClaimPlanItem[],
  descriptionFeatures: StrategyDescriptionFeaturePlanItem[]
): string {
  const entry = strategyResult.strategies.find((s) => s.strategy_id === selectedStrategyId);
  const folded = dependentClaims.filter((d) => d.is_checked).map((d) => d.claim_no);
  const added = descriptionFeatures.filter((d) => d.is_checked).map((d) => d.paragraph_number);
  const parts = [`Selected ${entry?.strategy_name ?? selectedStrategyId}.`];
  parts.push(folded.length > 0 ? `Folded dependent claim(s): ${folded.join(", ")}.` : "No dependent claims folded in.");
  parts.push(added.length > 0 ? `Added description paragraph(s): ${added.join(", ")}.` : "No description paragraphs added.");
  return parts.join(" ");
}

const STRATEGY_ORDER: StrategyId[] = ["STRATEGY_A", "STRATEGY_B", "STRATEGY_C"];
const STRATEGY_COLOR: Record<StrategyId, string> = {
  STRATEGY_A: "var(--blue)",
  STRATEGY_B: "var(--amber)",
  STRATEGY_C: "var(--amber)",
};

// Same claim-group concept as Step1ConfirmInputsPage.tsx (see that file for the full rationale): one
// independent "root" claim plus every claim depending on it, directly or transitively. Used only to resolve
// which claim number the plan's dependent claims are being folded INTO, and to build the renumbering
// preview — duplicated locally rather than imported, matching how sourceLabel()/referenceFeatureText() are
// duplicated per page in this codebase rather than shared.
interface ClaimGroup {
  root: number;
  members: number[];
}

function computeClaimGroups(claims: ParsingClaim[]): ClaimGroup[] {
  const byNumber = new Map(claims.map((c) => [c.claim_number, c]));
  function rootOf(claimNumber: number, seen = new Set<number>()): number {
    if (seen.has(claimNumber)) return claimNumber;
    seen.add(claimNumber);
    const claim = byNumber.get(claimNumber);
    if (!claim) return claimNumber;
    if (claim.corresponds_to_claim_number != null) return rootOf(claim.corresponds_to_claim_number, seen);
    if (claim.claim_type === "dependent" && claim.depends_on_claim_numbers.length > 0) {
      return rootOf(Math.min(...claim.depends_on_claim_numbers), seen);
    }
    return claimNumber;
  }
  const groups = new Map<number, number[]>();
  for (const claim of claims) {
    const root = rootOf(claim.claim_number);
    groups.set(root, [...(groups.get(root) ?? []), claim.claim_number]);
  }
  return [...groups.entries()]
    .map(([root, members]) => ({ root, members: members.sort((a, b) => a - b) }))
    .sort((a, b) => a.root - b.root);
}

export function Step3StrategyPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const readonly = searchParams.get("readonly") === "1";
  const { showToast } = useToast();

  const [workspace, setWorkspace] = useState<OaWorkspace | null>(null);
  const [strategyResult, setStrategyResult] = useState<StrategyResultBody | null>(null);
  const [issues, setIssues] = useState<IssueBody[]>([]);
  const [parsingClaims, setParsingClaims] = useState<ParsingClaim[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  // Local-only review state — mirrors Step2's pattern: nothing here is sent anywhere until the real decision
  // contract for "attorney corrections to a proposed object" is confirmed (see the TODO in handleConfirm).
  const [selectedStrategyId, setSelectedStrategyId] = useState<StrategyId | null>(null);
  const [checkedClaims, setCheckedClaims] = useState<Record<number, boolean>>({});
  const [checkedParagraphs, setCheckedParagraphs] = useState<Record<string, boolean>>({});
  const [scoreOpen, setScoreOpen] = useState<Record<StrategyId, boolean>>({
    STRATEGY_A: false,
    STRATEGY_B: false,
    STRATEGY_C: false,
  });
  const [numberPreviewOpen, setNumberPreviewOpen] = useState(false);
  const [manualClaims, setManualClaims] = useState("");
  const [manualSpec, setManualSpec] = useState("");
  const [issueResolutions, setIssueResolutions] = useState<Record<string, IssueResolutionState>>({});

  useEffect(() => {
    if (!workspaceId) return;
    getWorkspace(workspaceId).then((ws) => {
      const run = getCurrentStageRun(ws);
      console.log("[Step3] raw agent_specific_output (model's unvalidated answer, not what's shown below):", run?.agent_specific_output);
      setWorkspace(ws);
      const parsingRun = getStageRunByStage(ws, "parsing");
      const claims = (parsingRun?.agent_specific_output.claims as ParsingClaims | undefined)?.claims ?? [];
      setParsingClaims(claims);
    });
  }, [workspaceId]);

  const stageRun = workspace ? (readonly ? getStageRunByStage(workspace, "strategy") : getCurrentStageRun(workspace)) : undefined;

  useEffect(() => {
    if (!workspaceId || !stageRun) return;
    Promise.all([
      getWorkspaceObjects<StrategyResultBody>(workspaceId, { objectType: "strategy_result" }),
      getWorkspaceObjects<IssueBody>(workspaceId, { objectType: "issue" }),
    ]).then(([strategyObjs, issueObjs]) => {
      console.log("[Step3] raw strategy_result objects:", strategyObjs);
      console.log("[Step3] raw issue objects:", issueObjs);
      // latestLiveObject(s) (see client.ts): never let an already-superseded version of this run's own
      // objects shadow the current one.
      const mine = latestLiveObject(strategyObjs, (o) => o.stage_run_id === stageRun.id);
      setStrategyResult(mine?.body ?? null);
      setIssues(latestLiveObjects(issueObjs, (o) => o.stage_run_id === stageRun.id).map((o) => o.body));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, stageRun?.id]);

  if (!workspace) return <p style={{ padding: 32 }}>Loading…</p>;
  if (!stageRun) {
    return <p style={{ padding: 32, color: "var(--red)" }}>No stage run matches workflow.current_run_id — check the console.</p>;
  }
  if (!strategyResult) {
    return (
      <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto" }}>
        <StepStepper currentStep="response-strategy" workspaceId={workspaceId} />
        {readonly && <ReadOnlyBanner workspace={workspace} />}
        <p style={{ color: "var(--faint)", marginTop: 20 }}>
          Loading the strategy result… (or none found for this run — check the console for the raw objects array).
        </p>
      </div>
    );
  }

  const plan = strategyResult.recommended_amendment_plan;
  const effectiveSelected = selectedStrategyId ?? strategyResult.selected_strategy_id;

  function isClaimChecked(item: StrategyDependentClaimPlanItem): boolean {
    return checkedClaims[item.claim_no] ?? item.is_checked;
  }
  function isParagraphChecked(item: StrategyDescriptionFeaturePlanItem): boolean {
    const key = item.feature_id ?? item.paragraph_number;
    return checkedParagraphs[key] ?? item.is_checked;
  }

  // Resolve which claim number the plan's dependent claims fold INTO: the claim group whose members include
  // the plan's dependent claims. Falls back to "the only claim group there is" when the plan has none
  // (Strategy A / argue as-is, nothing to fold); otherwise left unresolved rather than guessed.
  const claimGroups = computeClaimGroups(parsingClaims);
  const targetGroup =
    plan.selected_dependent_claims.length > 0
      ? claimGroups.find((g) => g.members.includes(plan.selected_dependent_claims[0].claim_no))
      : claimGroups.length === 1
        ? claimGroups[0]
        : undefined;
  const targetClaimNumber = targetGroup?.root;

  const foldedNumbers = new Set(plan.selected_dependent_claims.filter(isClaimChecked).map((d) => d.claim_no));
  const sortedAllClaims = [...parsingClaims].sort((a, b) => a.claim_number - b.claim_number);
  let nextNewNumber = 1;
  const renumberRows = sortedAllClaims.map((c) => {
    const folded = foldedNumbers.has(c.claim_number);
    const newNumber = folded ? null : nextNewNumber++;
    return { old: c.claim_number, folded, newNumber };
  });

  // Confirmed from the README (2026-11-25) and cross-checked against WorkflowServiceImpl.java's approve():
  // "the attorney's choice is a correction to the round's StrategyResult: set selected_strategy_id and tick
  // or untick is_checked on the plan's claims and description features, with decision_details of type
  // strategy_selection." Sent as a `changes` entry shaped exactly like ObjectChange.java's record
  // (operation/object_type/object_id/object — object is the FULL corrected StrategyResultBody, not a patch,
  // since validate() checks the resulting object against Agent 3's write scope). decision_details is
  // required by approve() whenever changes is non-empty for this stage (strategy isn't one of the four
  // "text gate" stages that auto-synthesize it), so it's only attached when something was actually changed.
  async function handleConfirm() {
    if (!workspaceId || !stageRun || !strategyResult) return;
    setBusy(true);
    setConfirmError(null);
    try {
      const correctedDependentClaims = strategyResult.recommended_amendment_plan.selected_dependent_claims.map(
        (item) => ({ ...item, is_checked: isClaimChecked(item) })
      );
      const correctedDescriptionFeatures = strategyResult.recommended_amendment_plan.selected_description_features.map(
        (item) => ({ ...item, is_checked: isParagraphChecked(item) })
      );
      const strategyChanged = effectiveSelected !== strategyResult.selected_strategy_id;
      const claimsChanged = correctedDependentClaims.some(
        (item, i) => item.is_checked !== strategyResult.recommended_amendment_plan.selected_dependent_claims[i].is_checked
      );
      const paragraphsChanged = correctedDescriptionFeatures.some(
        (item, i) => item.is_checked !== strategyResult.recommended_amendment_plan.selected_description_features[i].is_checked
      );
      const anyChanged = strategyChanged || claimsChanged || paragraphsChanged;

      const correctedBody: StrategyResultBody = {
        ...strategyResult,
        selected_strategy_id: effectiveSelected,
        recommended_amendment_plan: {
          ...strategyResult.recommended_amendment_plan,
          selected_dependent_claims: correctedDependentClaims,
          selected_description_features: correctedDescriptionFeatures,
        },
      };

      await postDecision(workspaceId, {
        stage_run_id: stageRun.id,
        decision: "approve",
        ...(anyChanged
          ? {
              changes: [
                {
                  operation: "update",
                  object_type: "strategy_result",
                  object_id: strategyResult.strategy_result_id,
                  object: correctedBody,
                },
              ],
              decision_details: {
                decision_type: "strategy_selection",
                decision_summary: buildStrategySelectionSummary(
                  strategyResult,
                  effectiveSelected,
                  correctedDependentClaims,
                  correctedDescriptionFeatures
                ),
              },
            }
          : {}),
        issue_resolutions: buildIssueResolutions(issues, issueResolutions),
      });
      window.location.href = `/workspaces/${workspaceId}/processing`;
    } catch (e) {
      // Common causes: the dev bearer token expired (401 — re-run mint-dev-jwt.sh), or this stage_run_id no
      // longer matches the workspace's current run (409/400). Previously this failed silently; see Daai's
      // "点击没有反应" report, 2026-11-12.
      const message = e instanceof Error ? e.message : String(e);
      setConfirmError(message);
      showToast(message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
      <StepStepper currentStep="response-strategy" workspaceId={workspaceId} />
      {readonly && <ReadOnlyBanner workspace={workspace} />}
      <div>
        <h2 style={{ fontSize: 24, marginBottom: 4 }}>Response Strategy</h2>
        <p style={{ color: "var(--muted)", marginTop: 0 }}>
          Based on Step 2's feature mapping, choose whether to argue
          {targetClaimNumber != null ? ` claim ${targetClaimNumber}` : " the target claim"} as-is or amend it before
          arguing.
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

      <div>
        <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Choose response path</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 16 }}>
          {STRATEGY_ORDER.map((id) => {
            const entry = strategyResult.strategies.find((s) => s.strategy_id === id);
            if (!entry) return null;
            const selected = effectiveSelected === id;
            const color = STRATEGY_COLOR[id];
            return (
              <StrategyCard
                key={id}
                entry={entry}
                selected={selected}
                color={color}
                readonly={readonly}
                open={scoreOpen[id]}
                onToggleOpen={() => setScoreOpen((prev) => ({ ...prev, [id]: !prev[id] }))}
                onSelect={() => !readonly && setSelectedStrategyId(id)}
              />
            );
          })}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          gap: 10,
          background: "var(--surface)",
          border: "1px solid var(--rule)",
          borderRadius: 8,
          padding: "12px 14px",
          fontSize: 12.5,
          color: "var(--ink2)",
          lineHeight: 1.6,
        }}
      >
        <span>§</span>
        <span>
          Article 33 constraint — every amendment carries the original wording through unchanged: claim features come
          verbatim from the as-filed claims, added embodiments verbatim from the specification. Nothing is paraphrased
          or generated, so no new matter and no broadened scope can enter. Agent 6 re-checks this before download.
        </span>
      </div>

      {plan.selected_dependent_claims.length > 0 && (
        <section className="ui-card" style={{ padding: 16 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 4 }}>
            <h3 style={{ fontSize: 13, margin: 0 }}>
              Step 1 · Fold dependent claims into Claim {targetClaimNumber ?? "—"}
            </h3>
            <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
              {plan.selected_dependent_claims.filter(isClaimChecked).length} of {plan.selected_dependent_claims.length}{" "}
              recommended
            </span>
          </div>
          <p style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.6, marginTop: 0, marginBottom: 12 }}>
            Try this first. Each feature is copied verbatim from the as-filed claims, so folding alone raises no
            Article 33 question. Only if the folded set still leaves a gap should you add specification support
            below.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {plan.selected_dependent_claims.map((item) => {
              const checked = isClaimChecked(item);
              return (
                <div
                  key={item.claim_no}
                  onClick={() =>
                    !readonly && setCheckedClaims((prev) => ({ ...prev, [item.claim_no]: !isClaimChecked(item) }))
                  }
                  style={{
                    border: `1px solid ${checked ? "var(--blue)" : "var(--rule)"}`,
                    borderRadius: 8,
                    padding: "10px 12px",
                    cursor: readonly ? "default" : "pointer",
                    background: checked ? "var(--blue-soft)" : "var(--card)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>权利要求{item.claim_no}</span>
                    {checked ? <Pill tone="blue">✓ Selected</Pill> : <span style={{ fontSize: 13, color: "var(--faint)" }}>—</span>}
                  </div>
                  <div
                    style={{
                      fontSize: 12.5,
                      color: "var(--ink)",
                      marginTop: 6,
                      lineHeight: 1.65,
                      background: "var(--surface)",
                      borderLeft: "2px solid var(--rule)",
                      padding: "7px 10px",
                      borderRadius: "0 6px 6px 0",
                    }}
                  >
                    {item.additional_feature}
                  </div>
                  <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 5, lineHeight: 1.55 }}>{item.amend_reason}</div>
                </div>
              );
            })}
          </div>
          <div
            style={{
              marginTop: 12,
              background: "var(--surface)",
              border: "1px solid var(--rule)",
              borderRadius: 8,
              padding: "10px 14px",
              fontSize: 12.5,
              color: "var(--ink2)",
            }}
          >
            ⚠ Folding a dependent claim narrows claim 1's scope. Remaining claims will be renumbered automatically.
          </div>
        </section>
      )}

      {strategyResult.specification_available && plan.selected_description_features.length > 0 && (
        <section className="ui-card" style={{ padding: 16 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 4 }}>
            <h3 style={{ fontSize: 13, margin: 0, color: "var(--ink)" }}>
              Step 2 · Add embodiments from the specification into Claim {targetClaimNumber ?? "—"}
            </h3>
            <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
              {plan.selected_description_features.filter(isParagraphChecked).length} of{" "}
              {plan.selected_description_features.length} recommended
            </span>
          </div>
          <p style={{ fontSize: 12, color: "var(--ink2)", lineHeight: 1.6, marginTop: 0, marginBottom: 12 }}>
            Only reach for this when the folded claims above still leave a feature the examiner can dismiss as
            routine. Each paragraph is quoted verbatim and cannot be reworded here — Article 33 requires amendments to
            stay within the wording of the as-filed documents.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {plan.selected_description_features.map((item, i) => {
              const checked = isParagraphChecked(item);
              const key = item.feature_id ?? item.paragraph_number;
              return (
                <div
                  key={key + i}
                  onClick={() => !readonly && setCheckedParagraphs((prev) => ({ ...prev, [key]: !isParagraphChecked(item) }))}
                  style={{
                    border: `1px solid ${checked ? "var(--blue)" : "var(--rule)"}`,
                    borderRadius: 8,
                    padding: "10px 12px",
                    cursor: readonly ? "default" : "pointer",
                    background: checked ? "var(--blue-soft)" : "var(--card)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 13, color: checked ? "var(--blue)" : "var(--faint)" }}>{checked ? "✓" : "—"}</span>
                    <span style={{ fontFamily: "var(--mono)", fontSize: 12, fontWeight: 700, color: "var(--blue)" }}>
                      说明书【{item.paragraph_number}】段
                    </span>
                    {!item.checked_against_references && <Pill tone="amber">Not checked against cited documents</Pill>}
                    <span style={{ marginLeft: "auto", fontFamily: "var(--mono)", fontSize: 10, color: "var(--faint)" }}>
                      🔒 verbatim
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: 12.5,
                      color: "var(--ink)",
                      lineHeight: 1.7,
                      marginTop: 7,
                      background: "var(--surface)",
                      borderLeft: "2px solid var(--rule)",
                      padding: "8px 10px",
                      borderRadius: "0 6px 6px 0",
                    }}
                  >
                    {item.feature_text}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--ink2)", lineHeight: 1.6, marginTop: 6 }}>{item.amend_reason}</div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="ui-card" style={{ padding: 16 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 4 }}>
          <h3 style={{ fontSize: 13, margin: 0 }}>Step 3 · Override the recommendation — add your own material</h3>
          <span style={{ fontSize: 11.5, color: "var(--muted)" }}>optional · local notes, not yet sent to Agent 4</span>
        </div>
        <p style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.6, marginTop: 0, marginBottom: 12 }}>
          If the AI's picks are wrong or incomplete, name what should be folded or inserted instead. Reference the
          original numbering — Agent 4 pulls the wording verbatim from the source, it will not draft new text.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: "var(--ink2)" }}>Other dependent claims to fold in</label>
            <textarea
              value={manualClaims}
              onChange={(e) => setManualClaims(e.target.value)}
              disabled={readonly}
              placeholder="e.g. 权利要求8 — 其附加技术特征与本次争辩的特征直接相关"
              style={{
                width: "100%",
                boxSizing: "border-box",
                border: "1px solid var(--rule)",
                borderRadius: 6,
                padding: "9px 11px",
                fontFamily: "inherit",
                fontSize: 12.5,
                lineHeight: 1.7,
                resize: "vertical",
                minHeight: 82,
              }}
            />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: "var(--ink2)" }}>Other specification paragraphs to insert</label>
            <textarea
              value={manualSpec}
              onChange={(e) => setManualSpec(e.target.value)}
              disabled={readonly}
              placeholder="e.g. 说明书【0043】段 — 补充相关结构的具体角度范围"
              style={{
                width: "100%",
                boxSizing: "border-box",
                border: "1px solid var(--rule)",
                borderRadius: 6,
                padding: "9px 11px",
                fontFamily: "inherit",
                fontSize: 12.5,
                lineHeight: 1.7,
                resize: "vertical",
                minHeight: 82,
              }}
            />
          </div>
        </div>
      </section>

      {parsingClaims.length > 0 && (
        // Native <details> accordion (accordion.css) in place of a styled <span onClick> toggle — gives this
        // disclosure real keyboard/find-in-page support, same as Step6's checklist rows.
        <details className="ui-details" open={numberPreviewOpen} onToggle={(e) => setNumberPreviewOpen(e.currentTarget.open)}>
          <summary>
            <span className="ui-details__title-text" style={{ flex: 1 }}>
              Claim renumbering preview
            </span>
            <span className="ui-details__chevron" aria-hidden="true" />
          </summary>
          <div className="ui-details__body">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
              <div style={{ border: "1px solid var(--rule2)", borderRadius: 10, overflow: "hidden", background: "var(--card)" }}>
                <div
                  style={{
                    padding: "9px 14px",
                    background: "var(--surface)",
                    borderBottom: "1px solid var(--rule)",
                    fontFamily: "var(--mono)",
                    fontSize: 10,
                    letterSpacing: 0.4,
                    textTransform: "uppercase",
                    color: "var(--muted)",
                  }}
                >
                  Before · {renumberRows.length} claims
                </div>
                {renumberRows.map((r) => (
                  <div
                    key={r.old}
                    style={{
                      padding: "7px 14px",
                      borderBottom: "1px dotted var(--rule)",
                      fontSize: 12.5,
                      color: "var(--ink2)",
                      textDecoration: r.folded ? "line-through" : "none",
                    }}
                  >
                    权利要求{r.old}
                  </div>
                ))}
              </div>
              <div style={{ border: "1px solid var(--rule2)", borderRadius: 10, overflow: "hidden", background: "var(--card)" }}>
                <div
                  style={{
                    padding: "9px 14px",
                    background: "var(--surface)",
                    borderBottom: "1px solid var(--rule)",
                    fontFamily: "var(--mono)",
                    fontSize: 10,
                    letterSpacing: 0.4,
                    textTransform: "uppercase",
                    color: "var(--muted)",
                  }}
                >
                  After · {renumberRows.filter((r) => !r.folded).length} claims
                </div>
                {renumberRows.map((r) => (
                  <div
                    key={r.old}
                    style={{
                      padding: "7px 14px",
                      borderBottom: "1px dotted var(--rule)",
                      fontSize: 12.5,
                      color: r.folded ? "var(--faint)" : "var(--ink)",
                      fontWeight: r.folded ? 400 : 600,
                    }}
                  >
                    {r.folded ? `(folded into claim ${targetClaimNumber ?? "—"})` : `权利要求${r.newNumber}`}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </details>
      )}

      {/* Was set on a failed confirm but never rendered anywhere on this page — fixed alongside the
          stage_run_id/latestLiveObject fetch fix (2026-11-30): a failed Confirm & Continue was silently
          swallowed here, unlike every other step page. */}
      {confirmError && <p style={{ color: "var(--red)", fontSize: 13 }}>{confirmError}</p>}

      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
        <button type="button" className="btn btn-secondary" onClick={() => navigate(`/workspaces/${workspaceId}/step2?readonly=1`)}>
          ← Previous Step
        </button>
        {!readonly && (
          // selectedStrategyId / checkedClaims / checkedParagraphs are now sent as a real correction to the
          // StrategyResult (see handleConfirm above) — confirmed against the README's gate contract and
          // WorkflowServiceImpl.java's approve(). manualClaims/manualSpec stay local-only free-text notes:
          // nothing in the confirmed schema backs an attorney-authored addition outside the agent's own
          // candidate list, so there's nowhere real to send them yet.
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

function StrategyCard({
  entry,
  selected,
  color,
  readonly,
  open,
  onToggleOpen,
  onSelect,
}: {
  entry: StrategyEntry;
  selected: boolean;
  color: string;
  readonly: boolean;
  open: boolean;
  onToggleOpen: () => void;
  onSelect: () => void;
}) {
  const hasRouteScores = entry.route_scores.length > 0;
  const isBlue = color === "var(--blue)";
  const softBg = isBlue ? "var(--blue-soft)" : "var(--amber-soft)";
  const ring = isBlue ? "var(--blue-ring)" : "var(--amber-ring)";
  return (
    <div
      onClick={onSelect}
      style={{
        border: `2px solid ${selected ? color : "var(--rule)"}`,
        borderRadius: 12,
        padding: "16px 18px",
        cursor: readonly ? "default" : "pointer",
        background: selected ? softBg : "var(--card)",
        boxShadow: selected ? `0 0 0 3px ${ring}` : "none",
        display: "flex",
        flexDirection: "column",
        transition: "background-color 0.15s, box-shadow 0.15s",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", letterSpacing: "0.05em" }}>
          {entry.strategy_id.replace("STRATEGY_", "STRATEGY ")}
        </span>
        {entry.is_recommended && <Pill tone="amber">◆ AI recommended</Pill>}
      </div>
      <div style={{ fontWeight: 700, fontSize: 16, margin: "8px 0 12px 0" }}>{entry.strategy_name}</div>
      {/* Labeled "Strategy score" per Daai's alignment doc ("分数显示为'策略评分'，不使用授权概率或成功率百分
          比") — it was previously a bare, unlabeled "%" that could read as a grant probability or success
          rate, neither of which this number is: entry.score is StrategyBuilder.java's own relative scoring
          between the 3 strategies, not a probability of anything. */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 2 }}>
        <span style={{ fontSize: 10.5, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.3 }}>Strategy score</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <div style={{ flex: 1, height: 6, background: "var(--rule2)", borderRadius: 999, overflow: "hidden" }}>
          <div style={{ width: `${entry.score}%`, height: "100%", background: color }} />
        </div>
        <span style={{ fontSize: 13, fontWeight: 600, color }}>{entry.score}%</span>
      </div>
      <div style={{ fontSize: 13, color: "var(--ink2)", lineHeight: 1.6 }}>{entry.why_this_score}</div>
      <div style={{ marginTop: 12, borderTop: "1px dotted var(--rule)", paddingTop: 10 }}>
        <span
          onClick={(e) => {
            e.stopPropagation();
            onToggleOpen();
          }}
          style={{ fontSize: 12, color: "var(--blue)", cursor: "pointer", textDecoration: "underline" }}
        >
          {open ? "Hide reasoning" : "Pipeline's reasoned estimate"}
        </span>
        {open && (
          <div style={{ marginTop: 8, background: "var(--surface)", border: "1px solid var(--rule2)", borderRadius: 8, padding: "10px 12px" }}>
            <div
              style={{
                fontFamily: "var(--mono)",
                fontSize: 10,
                letterSpacing: 0.4,
                textTransform: "uppercase",
                color: "var(--purple)",
                marginBottom: 6,
              }}
            >
              ◆ Pipeline's reasoned estimate
            </div>
            {hasRouteScores ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                {entry.route_scores.map((r) => (
                  <div key={r.route_id} style={{ display: "flex", gap: 8, fontSize: 12, lineHeight: 1.65, color: "var(--ink2)" }}>
                    <span
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 10,
                        fontWeight: 700,
                        color: "var(--purple)",
                        background: "var(--purple-soft)",
                        borderRadius: 4,
                        padding: "1px 6px",
                        flexShrink: 0,
                        height: "fit-content",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {r.route_name} {r.score ?? "—"}%{r.route_id === entry.weakest_route_id ? " · weakest" : ""}
                    </span>
                    <span style={{ minWidth: 0 }}>{r.reason}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: "var(--ink2)", lineHeight: 1.65 }}>
                Only one route attacks this claim, so the score above is this strategy's whole answer to it — see the
                reasoning above the fold line.
              </div>
            )}
            {entry.basis_feature_ids.length > 0 && (
              <div style={{ fontSize: 11, color: "var(--faint)", marginTop: 8 }}>
                Based on: {entry.basis_feature_ids.join(", ")}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
