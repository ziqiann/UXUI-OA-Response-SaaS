// Step 4 result screen — "Amend Claims" (Agent 4 / claim-amendment-agent), built from the real backend
// source (confirmed 2026-11-25 by reading ClaimAmendmentStageHandler.java and AmendmentBuilder.java
// directly — not yet seen in a live response, so this page logs every raw objects array once on load,
// like every other step page; check the console first if anything here renders empty).
//
// What's confirmed and shown here:
//   - The claim set (ObjectType.CLAIM_SET, claim_set_type "agent_draft") and its claims (ObjectType.CLAIM),
//     fetched via GET .../objects?object_type=claim_set / ?object_type=claim, filtered to this stage run.
//   - 修改对照页 (marked_claims_html: red strikethrough deletions, blue underline additions) and 修改替换页
//     (clean_claims_text) are both built fields on the claim set — rendered as a toggle, not two screens.
//   - Per claim: its amendment.change (amended / unchanged / renumbered / amended_to_correspond), the
//     confirmed plan's own summary for a target claim (amendment.plan_summary), and what was added
//     (amendment.added[] — each dependent claim folded in or description paragraph inserted, with the
//     source's own words and, when the model reworded them, what they actually became in the claim).
//   - The claim_mapping (what became of every ORIGINAL claim — folded, amended, renumbered, unchanged).
//
// Gate (confirmed from workflow-service's TextCorrections.java MODIFICATION Gate + the README): "the
// attorney adjusts the claims in the editor before confirming" — claim_text only, one UPDATE ObjectChange
// per edited claim (full Claim object, only claim_text differing — anything else differing is rejected).
// decision_details is auto-filled by the backend for this gate when omitted, so handleConfirm doesn't build
// one itself (unlike Step3, where strategy_selection has no auto-fill). What's folded or added is changed
// at Agent 3's gate, by going back and rerunning Agent 4 — not editable here.
import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { StepStepper } from "../components/StepStepper";
import { ReadOnlyBanner } from "../components/ReadOnlyBanner";
import { ConfirmContinueButton } from "../components/ConfirmContinueButton";
import {
  IssueResolutionPanel,
  buildIssueResolutions,
  hasUnansweredRequiredIssues,
  type IssueResolutionState,
} from "../components/IssueResolutionPanel";
import { getCurrentStageRun, getStageRunByStage, getWorkspace, getWorkspaceObjects, latestLiveObject, latestLiveObjects, postDecision } from "../api/client";
import type { ClaimAmendmentChange, ClaimBody, ClaimSetBody, IssueBody, OaWorkspace } from "../types/workspace";

const CHANGE_LABEL: Record<ClaimAmendmentChange, string> = {
  unchanged: "Unchanged",
  amended: "Amended",
  amended_to_correspond: "Amended to correspond",
  renumbered: "Renumbered only",
};

const CHANGE_COLOR: Record<ClaimAmendmentChange, string> = {
  unchanged: "var(--muted)",
  amended: "var(--blue)",
  amended_to_correspond: "var(--purple)",
  renumbered: "var(--amber)",
};

export function Step4AmendClaimsPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const readonly = searchParams.get("readonly") === "1";

  const [workspace, setWorkspace] = useState<OaWorkspace | null>(null);
  const [claimSet, setClaimSet] = useState<ClaimSetBody | null>(null);
  const [claims, setClaims] = useState<ClaimBody[]>([]);
  const [issues, setIssues] = useState<IssueBody[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [issueResolutions, setIssueResolutions] = useState<Record<string, IssueResolutionState>>({});
  const [editedText, setEditedText] = useState<Record<string, string>>({});
  const [view, setView] = useState<"marked" | "clean">("marked");
  const [mappingOpen, setMappingOpen] = useState(false);

  useEffect(() => {
    if (!workspaceId) return;
    getWorkspace(workspaceId).then((ws) => {
      const run = getCurrentStageRun(ws);
      console.log("[Step4] raw agent_specific_output (model's unvalidated join/correspond calls, not what's shown below):", run?.agent_specific_output);
      setWorkspace(ws);
    });
  }, [workspaceId]);

  // "modification" is WorkflowStage.MODIFICATION's real serialized stage name — confirmed 2026-11-25 after
  // "amendment" (guessed from the agent's folder name / UI label) routed to a broken URL. See
  // PipelineStage's comment in types/workspace.ts.
  const stageRun = workspace ? (readonly ? getStageRunByStage(workspace, "modification") : getCurrentStageRun(workspace)) : undefined;

  useEffect(() => {
    if (!workspaceId || !stageRun) return;
    Promise.all([
      getWorkspaceObjects<ClaimSetBody>(workspaceId, { objectType: "claim_set" }),
      getWorkspaceObjects<ClaimBody>(workspaceId, { objectType: "claim" }),
      getWorkspaceObjects<IssueBody>(workspaceId, { objectType: "issue" }),
    ]).then(([claimSetObjs, claimObjs, issueObjs]) => {
      console.log("[Step4] raw claim_set objects:", claimSetObjs);
      console.log("[Step4] raw claim objects:", claimObjs);
      console.log("[Step4] raw issue objects:", issueObjs);
      // latestLiveObject(s) (see client.ts): never let an already-superseded version of this run's own
      // objects shadow the current one.
      const mine = latestLiveObject(claimSetObjs, (o) => o.stage_run_id === stageRun.id);
      setClaimSet(mine?.body ?? null);
      const mineClaims = latestLiveObjects(claimObjs, (o) => o.stage_run_id === stageRun.id).map((o) => o.body);
      setClaims([...mineClaims].sort((a, b) => a.claim_number - b.claim_number));
      setIssues(latestLiveObjects(issueObjs, (o) => o.stage_run_id === stageRun.id).map((o) => o.body));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, stageRun?.id]);

  if (!workspace) return <p style={{ padding: 32 }}>Loading…</p>;
  if (!stageRun) {
    return <p style={{ padding: 32, color: "var(--red)" }}>No stage run matches workflow.current_run_id — check the console.</p>;
  }
  if (!claimSet) {
    return (
      <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto" }}>
        <StepStepper currentStep="amend-claims" />
        {readonly && <ReadOnlyBanner workspace={workspace} />}
        <p style={{ color: "var(--faint)", marginTop: 20 }}>
          Loading the amended claim set… (or none found for this run — check the console for the raw objects array).
        </p>
      </div>
    );
  }

  function textFor(claim: ClaimBody): string {
    return editedText[claim.claim_id] ?? claim.claim_text;
  }
  function isEdited(claim: ClaimBody): boolean {
    return editedText[claim.claim_id] !== undefined && editedText[claim.claim_id] !== claim.claim_text;
  }

  async function handleConfirm() {
    if (!workspaceId || !stageRun) return;
    setBusy(true);
    setConfirmError(null);
    try {
      const changes = claims
        .filter(isEdited)
        .map((claim) => ({
          operation: "update",
          object_type: "claim",
          object_id: claim.claim_id,
          object: { ...claim, claim_text: editedText[claim.claim_id] },
        }));
      await postDecision(workspaceId, {
        stage_run_id: stageRun.id,
        decision: "approve",
        // No decision_details: approve() auto-fills claim_text_edit/modify for this gate when changes is
        // non-empty and decision_details is omitted (see WorkflowServiceImpl.java's approve()).
        ...(changes.length > 0 ? { changes } : {}),
        issue_resolutions: buildIssueResolutions(issues, issueResolutions),
      });
      window.location.href = `/workspaces/${workspaceId}/processing`;
    } catch (e) {
      setConfirmError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
      <StepStepper currentStep="amend-claims" />
      {readonly && <ReadOnlyBanner workspace={workspace} />}
      <div>
        <h2 style={{ fontSize: 24, marginBottom: 4 }}>Amend Claims</h2>
        <p style={{ color: "var(--muted)", marginTop: 0 }}>{claimSet.version_description}</p>
      </div>

      <IssueResolutionPanel
        issues={issues}
        resolutions={issueResolutions}
        onChange={(issueId, patch) =>
          setIssueResolutions((prev) => ({ ...prev, [issueId]: { ...(prev[issueId] ?? { status: null, summary: "" }), ...patch } }))
        }
        readonly={readonly}
      />

      {!claimSet.is_amended && (
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--rule)",
            borderRadius: 8,
            padding: "10px 14px",
            fontSize: 12.5,
            color: "var(--ink2)",
          }}
        >
          Strategy A (argue as-is) was selected, or nothing was ticked at Step 3 — the claims below are carried
          over unamended, only possibly renumbered.
        </div>
      )}

      <div>
        <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
          <button
            onClick={() => setView("marked")}
            style={{
              padding: "7px 14px",
              fontSize: 12.5,
              borderRadius: 6,
              border: "1px solid var(--rule)",
              background: view === "marked" ? "var(--blue)" : "#fff",
              color: view === "marked" ? "#fff" : "var(--ink)",
              fontWeight: 600,
            }}
          >
            修改对照页 · Marked-up
          </button>
          <button
            onClick={() => setView("clean")}
            style={{
              padding: "7px 14px",
              fontSize: 12.5,
              borderRadius: 6,
              border: "1px solid var(--rule)",
              background: view === "clean" ? "var(--blue)" : "#fff",
              color: view === "clean" ? "#fff" : "var(--ink)",
              fontWeight: 600,
            }}
          >
            修改替换页 · Clean
          </button>
        </div>
        <section style={{ border: "1px solid var(--rule)", borderRadius: 10, padding: 20, background: "#fff" }}>
          {view === "marked" ? (
            // marked_claims_html is server-built from the confirmed claim objects (red strikethrough
            // deletions, blue underline additions) — not raw model text, but still backend-authored markup.
            <div style={{ fontSize: 14, lineHeight: 2 }} dangerouslySetInnerHTML={{ __html: claimSet.marked_claims_html }} />
          ) : (
            <pre style={{ fontSize: 14, lineHeight: 2, whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0 }}>
              {claimSet.clean_claims_text}
            </pre>
          )}
        </section>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h3 style={{ fontSize: 13, margin: 0 }}>Review and edit each claim's text</h3>
        {claims.map((claim) => (
          <ClaimCard key={claim.claim_id} claim={claim} text={textFor(claim)} edited={isEdited(claim)} readonly={readonly} onChangeText={(t) => setEditedText((prev) => ({ ...prev, [claim.claim_id]: t }))} />
        ))}
      </div>

      <div>
        <span
          onClick={() => setMappingOpen((v) => !v)}
          style={{ fontSize: 12.5, color: "var(--blue)", cursor: "pointer", textDecoration: "underline" }}
        >
          {mappingOpen ? "Hide original-claim mapping" : "Show what became of every original claim"}
        </span>
        {mappingOpen && (
          <div style={{ marginTop: 10, border: "1px solid var(--rule2)", borderRadius: 10, overflow: "hidden", background: "#fff" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ textAlign: "left", background: "var(--surface)", borderBottom: "1px solid var(--rule)" }}>
                  <th style={{ padding: "7px 14px" }}>Original claim</th>
                  <th style={{ padding: "7px 14px" }}>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {claimSet.claim_mapping.map((m) => (
                  <tr key={m.original_claim_id} style={{ borderBottom: "1px solid var(--rule2)" }}>
                    <td style={{ padding: "7px 14px", fontWeight: 600 }}>权利要求{m.original_claim_number}</td>
                    <td style={{ padding: "7px 14px" }}>
                      {m.outcome === "folded"
                        ? `Folded into claim ${m.folded_into_claim_number}`
                        : `${m.outcome === "unchanged" ? "Unchanged" : m.outcome === "amended" ? "Amended" : m.outcome === "amended_to_correspond" ? "Amended to correspond" : "Renumbered"}${
                            m.new_claim_number != null ? ` → claim ${m.new_claim_number}` : ""
                          }`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {confirmError && <p style={{ color: "var(--red)", fontSize: 13 }}>{confirmError}</p>}

      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
        <button type="button" className="btn btn-secondary" onClick={() => navigate(`/workspaces/${workspaceId}/step3?readonly=1`)}>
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

function ClaimCard({
  claim,
  text,
  edited,
  readonly,
  onChangeText,
}: {
  claim: ClaimBody;
  text: string;
  edited: boolean;
  readonly: boolean;
  onChangeText: (text: string) => void;
}) {
  const color = CHANGE_COLOR[claim.amendment.change];
  return (
    <div style={{ border: `1px solid ${edited ? "var(--blue)" : "var(--rule)"}`, borderRadius: 10, padding: 16, background: "#fff" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 700 }}>权利要求{claim.claim_number}</span>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {edited && (
            <span style={{ fontSize: 11, fontWeight: 600, color: "var(--blue)", background: "var(--blue-soft)", borderRadius: 999, padding: "2px 9px" }}>
              Edited
            </span>
          )}
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              color,
              background: "var(--surface)",
              borderRadius: 999,
              padding: "2px 10px",
              textTransform: "uppercase",
              letterSpacing: 0.3,
            }}
          >
            {CHANGE_LABEL[claim.amendment.change]}
          </span>
        </div>
      </div>
      {claim.amendment.plan_summary && (
        <p style={{ fontSize: 12.5, color: "var(--ink2)", lineHeight: 1.6, marginTop: 0, marginBottom: 10 }}>
          {claim.amendment.plan_summary}
        </p>
      )}
      <textarea
        value={text}
        onChange={(e) => !readonly && onChangeText(e.target.value)}
        disabled={readonly}
        rows={4}
        style={{
          width: "100%",
          boxSizing: "border-box",
          border: "1px solid var(--rule)",
          borderRadius: 6,
          padding: "9px 11px",
          fontFamily: "inherit",
          fontSize: 13.5,
          lineHeight: 1.75,
          resize: "vertical",
        }}
      />
      {claim.amendment.added.length > 0 && (
        <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.4 }}>
            Added into this claim
          </span>
          {claim.amendment.added.map((item, i) => (
            <div
              key={item.source_id + i}
              style={{ fontSize: 12, color: "var(--ink2)", background: "var(--surface)", borderLeft: "2px solid var(--rule)", padding: "6px 10px", borderRadius: "0 6px 6px 0" }}
            >
              <span style={{ fontFamily: "var(--mono)", fontWeight: 700, color: "var(--blue)" }}>
                {item.source_type === "dependent_claim" ? `权利要求${item.claim_number}` : `说明书【${item.paragraph_number}】段`}
              </span>
              {" — "}
              {item.inserted_text ?? item.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
