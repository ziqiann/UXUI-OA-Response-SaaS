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
// 2026-12-03 — per Daai's uploaded alignment doc ("前端收尾对齐说明"), Agent4 row: each ClaimCard now also
// shows (a) old→new numbering inline (ClaimAmendment.original_claim_number vs. claim.claim_number, only when
// they differ), and (b) each added[] item as two separate lines — the source's own verbatim words (`text`)
// and, only when the model reworded them, what actually got inserted (`inserted_text`) — labeled "部分内容"
// (a portion) rather than naming the bare source, so picking one excerpt doesn't read as the whole source
// claim/paragraph being merged in wholesale. Both fields were already confirmed 2026-11-25 (see
// ClaimAmendmentAddedItem in types/workspace.ts) — this is a display change only, no new backend confirmation
// needed. NOT changed: the "edit claim_text, Confirm & Continue re-syncs both panes" flow already matches the
// doc's "用户编辑后须保存到后端并同步两栏，不能仅修改浏览器内的预览" — editing a claim here only updates local
// `editedText` (never the marked/clean panes above, which stay untouched previews of the last-saved claim set);
// the panes only change once the edit is posted via the MODIFICATION gate below and the page reloads against
// the new result. There's no confirmed backend contract for live-resyncing those two panes without a save
// round-trip, so that's intentionally left alone rather than faked client-side.
//
// Gate (confirmed from workflow-service's TextCorrections.java MODIFICATION Gate + the README): "the
// attorney adjusts the claims in the editor before confirming" — claim_text only, one UPDATE ObjectChange
// per edited claim (full Claim object, only claim_text differing — anything else differing is rejected).
// decision_details is auto-filled by the backend for this gate when omitted, so handleConfirm doesn't build
// one itself (unlike Step3, where strategy_selection has no auto-fill). What's folded or added is changed
// at Agent 3's gate, by going back and rerunning Agent 4 — not editable here.
import { useEffect, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { StepStepper } from "../components/StepStepper";
import { ReadOnlyBanner } from "../components/ReadOnlyBanner";
import { ConfirmContinueButton } from "../components/ConfirmContinueButton";
import { Pill, type PillTone } from "../components/Pill";
import { DownloadIcon } from "../components/Icons";
import {
  IssueResolutionPanel,
  buildIssueResolutions,
  hasUnansweredRequiredIssues,
  type IssueResolutionState,
} from "../components/IssueResolutionPanel";
import {
  fetchExport,
  getCurrentStageRun,
  getStageRunByStage,
  getWorkspace,
  getWorkspaceObjects,
  latestLiveObject,
  latestLiveObjects,
  postDecision,
} from "../api/client";
import type { ClaimAmendmentChange, ClaimBody, ClaimSetBody, IssueBody, OaWorkspace } from "../types/workspace";
import { useReportUnsavedChanges } from "../contexts/UnsavedChangesContext";
import { useToast } from "../components/Toast";

const CHANGE_LABEL: Record<ClaimAmendmentChange, string> = {
  unchanged: "Unchanged",
  amended: "Amended",
  amended_to_correspond: "Amended to correspond",
  renumbered: "Renumbered only",
};

const CHANGE_TONE: Record<ClaimAmendmentChange, PillTone> = {
  unchanged: "muted",
  amended: "blue",
  amended_to_correspond: "purple",
  renumbered: "amber",
};

export function Step4AmendClaimsPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const readonly = searchParams.get("readonly") === "1";
  const { showToast } = useToast();

  const [workspace, setWorkspace] = useState<OaWorkspace | null>(null);
  const [claimSet, setClaimSet] = useState<ClaimSetBody | null>(null);
  const [claims, setClaims] = useState<ClaimBody[]>([]);
  const [issues, setIssues] = useState<IssueBody[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [issueResolutions, setIssueResolutions] = useState<Record<string, IssueResolutionState>>({});
  const [editedText, setEditedText] = useState<Record<string, string>>({});
  const [mappingOpen, setMappingOpen] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportingFile, setExportingFile] = useState<string | null>(null);
  // Hover-sync highlighting between the tracked and clean panes — finally possible now that claim_views
  // (and matching data-claim-id attributes inside marked_claims_html) exist (see ClaimViewEntry's comment
  // in types/workspace.ts). This was blocked for most of the engagement on both blobs being opaque text
  // with no per-claim marker to line them up by.
  const [hoveredClaimId, setHoveredClaimId] = useState<string | null>(null);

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

  // 2026-12-06: warns before the attorney loses an in-progress claim_text edit by navigating away (Cases
  // link, a StepStepper jump) or closing the tab — isEdited is a hoisted function declaration (below), so
  // referencing it here before its textual definition is fine.
  useReportUnsavedChanges(claims.some(isEdited));

  if (!workspace) return <p style={{ padding: 32 }}>Loading…</p>;
  if (!stageRun) {
    return <p style={{ padding: 32, color: "var(--red)" }}>No stage run matches workflow.current_run_id — check the console.</p>;
  }
  if (!claimSet) {
    return (
      <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto" }}>
        <StepStepper currentStep="amend-claims" workspaceId={workspaceId} />
        {readonly && <ReadOnlyBanner workspace={workspace} />}
        <p style={{ color: "var(--faint)", marginTop: 20 }}>
          Loading the amended claim set… (or none found for this run — check the console for the raw objects array).
        </p>
      </div>
    );
  }

  // Event delegation on the pane container, rather than a handler per claim paragraph — works for both
  // the dangerouslySetInnerHTML marked pane (its <p data-claim-id> elements aren't React elements we could
  // attach a handler to directly) and the claim_views-rendered clean pane. relatedTarget check on mouseOut
  // avoids flicker when the pointer moves between a <p> and its own <ins>/<del> children.
  function handlePaneMouseOver(e: ReactMouseEvent<HTMLDivElement>) {
    const el = (e.target as HTMLElement).closest("[data-claim-id]");
    const id = el?.getAttribute("data-claim-id");
    if (id) setHoveredClaimId(id);
  }
  function handlePaneMouseOut(e: ReactMouseEvent<HTMLDivElement>) {
    const related = e.relatedTarget as HTMLElement | null;
    if (!related?.closest?.("[data-claim-id]")) setHoveredClaimId(null);
  }

  function textFor(claim: ClaimBody): string {
    return editedText[claim.claim_id] ?? claim.claim_text;
  }
  function isEdited(claim: ClaimBody): boolean {
    return editedText[claim.claim_id] !== undefined && editedText[claim.claim_id] !== claim.claim_text;
  }

  // Recap stats for the "Step 3 Strategy Recap" banner — every number here comes straight out of
  // claimSet.claim_mapping (every ORIGINAL claim, folded or not — confirmed field) and claims[].amendment.added
  // (confirmed field), not a new fetch of Step3's strategy_result: Daai's design draft shows a "Strategy C ·
  // fold claims 2,4,5,6, add 【0031】【0034】【0037】 → claims reduced from 12 to 8" line, but which letter
  // (A/B/C) was selected isn't present on the claim set itself, so that part is left out rather than guessed
  // — the fold/add/count numbers below are real.
  const foldedMappings = claimSet.claim_mapping.filter((m) => m.outcome === "folded");
  const foldedClaimNumbers = foldedMappings.map((m) => m.original_claim_number);
  const foldedIntoNumbers = [...new Set(foldedMappings.map((m) => m.folded_into_claim_number).filter((n): n is number => n != null))];
  const addedParagraphNumbers = [
    ...new Set(
      claims.flatMap((c) => c.amendment.added.filter((a) => a.source_type === "description").map((a) => a.paragraph_number))
    ),
  ].filter((n): n is string => n != null);

  async function handleExport(file: "claims-marked.pdf" | "claims-clean.pdf" | "claims-marked.docx" | "claims-clean.docx") {
    if (!workspaceId) return;
    setExportError(null);
    setExportingFile(file);
    try {
      const blob = await fetchExport(workspaceId, file);
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setExportError(message);
      showToast(message, "error");
    } finally {
      setExportingFile(null);
    }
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
      const message = e instanceof Error ? e.message : String(e);
      setConfirmError(message);
      showToast(message, "error");
    } finally {
      setBusy(false);
    }
  }

  const claimViews = claimSet.claim_views ?? [];
  const hasClaimViews = claimViews.length > 0;
  // Defensive: claim_id is a backend-generated id in a confirmed format (e.g. "CLM_OA01_DRAFT01_01",
  // README's own example) — this just refuses to interpolate anything unexpected into the <style> tag
  // below rather than trusting it blindly.
  const safeHoveredClaimId = hoveredClaimId && /^[A-Za-z0-9_-]+$/.test(hoveredClaimId) ? hoveredClaimId : null;

  return (
    <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
      <StepStepper currentStep="amend-claims" workspaceId={workspaceId} />
      {readonly && <ReadOnlyBanner workspace={workspace} />}
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <h2 style={{ fontSize: 24, margin: 0 }}>Amend Claims</h2>
        {/* claim_set.status is a confirmed real field ("draft" | "user_confirmed") — shown so the tracked/
            clean exports below are never mistaken for a finalized version when nothing has been confirmed
            yet, per the alignment doc's "预览或下载草稿若已支持，仍应清楚标明其状态". */}
        <Pill tone={claimSet.status === "user_confirmed" ? "green" : "amber"}>
          {claimSet.status === "user_confirmed" ? "Confirmed" : "Draft"}
        </Pill>
        {/* version_label is the backend's own version identifier (confirmed field) — shown per the alignment
            doc's §6 "比较基准必须清楚...页面显示后端提供的版本标识和编号映射，不能...只按文件名或显示顺序
            认定版本": this claim set's identity should come from the backend's own label, not from "whatever
            is currently on screen". */}
        <span style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "var(--faint)" }}>{claimSet.version_label}</span>
      </div>
      <p style={{ color: "var(--muted)", margin: 0 }}>{claimSet.version_description}</p>

      <IssueResolutionPanel
        issues={issues}
        resolutions={issueResolutions}
        onChange={(issueId, patch) =>
          setIssueResolutions((prev) => ({ ...prev, [issueId]: { ...(prev[issueId] ?? { status: null, summary: "" }), ...patch } }))
        }
        readonly={readonly}
      />

      {!claimSet.is_amended ? (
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
      ) : (
        // "Step 3 Strategy Recap" banner, per Daai's design draft — the fold/add/count numbers are all real
        // (claim_mapping + amendment.added, see the comment above foldedMappings), the recap text itself is
        // claimSet.version_description (already a real, backend-authored sentence). Not shown: which lettered
        // strategy (A/B/C) was picked — that lives on Step3's strategy_result, not on this claim set, so it's
        // left out rather than guessed.
        <div className="ui-card" style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 20px", flexWrap: "wrap" }}>
          <Pill tone="purple">Step 3 Strategy Recap</Pill>
          <span style={{ fontSize: 13, color: "var(--ink2)", flex: 1, minWidth: 260 }}>
            {claimSet.version_description}
            {foldedClaimNumbers.length > 0 && (
              <>
                {" "}
                · Fold claim(s) {foldedClaimNumbers.join(", ")} into claim {foldedIntoNumbers.join(", ")}
              </>
            )}
            {addedParagraphNumbers.length > 0 && <> · Add specification {addedParagraphNumbers.map((p) => `【${p}】`).join("、")}</>}
            {" → "}Claims reduced from {claimSet.claim_mapping.length} to {claims.length}
          </span>
        </div>
      )}

      {/* Both views side by side, per Daai's design draft (previously a marked/clean toggle showing one at a
          time). Both stay READ-ONLY renders of claimSet's own fields, not live editors: marked_claims_html is
          server-built diff markup and clean_claims_text is its plain-text counterpart (both confirmed real
          fields — see the file header), but there is no confirmed backend contract for editing either of
          them directly or for keeping two such views "in sync" as you type. The real edit path is still the
          per-claim cards below (claim_text only, per the MODIFICATION gate) — editing there and confirming is
          what actually changes these two views, on the next load.

          Hover-sync (2026-12-17): claim_views gives each claim a stable claim_id shared by both panes
          (marked_claims_html's own <p data-claim-id> and claim_views[].clean_text/marked_html — see
          ClaimViewEntry's comment in types/workspace.ts), so hovering a claim in either pane can now
          highlight the same claim in the other. Falls back to the old plain-blob rendering below (no hover
          affordance, same as before) for a claim set made before 2026-12-11, which has neither claim_views
          nor the data-claim-id attributes to hang this on. */}
      {hasClaimViews && (
        <span style={{ fontSize: 11.5, color: "var(--faint)" }}>Hover a claim in either pane to see it highlighted in the other.</span>
      )}
      {safeHoveredClaimId && (
        <style>{`[data-step4-claim-pane] [data-claim-id="${safeHoveredClaimId}"] { background: var(--amber-soft); outline: 1px solid var(--amber); border-radius: 4px; }`}</style>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <DocPane title="Amended Claims — tracked changes" badge="redline">
          <div
            data-step4-claim-pane
            style={{ fontSize: 13.5, lineHeight: 1.9 }}
            onMouseOver={hasClaimViews ? handlePaneMouseOver : undefined}
            onMouseOut={hasClaimViews ? handlePaneMouseOut : undefined}
            dangerouslySetInnerHTML={{ __html: claimSet.marked_claims_html }}
          />
        </DocPane>
        <DocPane title="Amended Claims — clean" badge="clean">
          {hasClaimViews ? (
            <div data-step4-claim-pane onMouseOver={handlePaneMouseOver} onMouseOut={handlePaneMouseOut}>
              {claimViews
                .filter((v) => v.clean_text != null)
                .map((v) => (
                  <p
                    key={v.original_claim_id}
                    data-claim-id={v.claim_id ?? undefined}
                    data-claim-number={v.claim_number ?? undefined}
                    data-outcome={v.outcome}
                    style={{ fontSize: 13.5, lineHeight: 1.9, whiteSpace: "pre-wrap", margin: "0 0 14px" }}
                  >
                    {v.clean_text}
                  </p>
                ))}
            </div>
          ) : (
            <pre style={{ fontSize: 13.5, lineHeight: 1.9, whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0 }}>
              {claimSet.clean_claims_text}
            </pre>
          )}
        </DocPane>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11.5, color: "var(--faint)", flex: 1, minWidth: 260 }}>
          Export both panes — real filing-ready files, each available as PDF or Word (ResponseExports.java,
          confirmed 2026-12-06: same content either way).
        </span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport("claims-marked.pdf")} disabled={exportingFile !== null}>
          {exportingFile !== "claims-marked.pdf" && <DownloadIcon size={14} />}
          {exportingFile === "claims-marked.pdf" ? "Rendering…" : "Export tracked.pdf"}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport("claims-marked.docx")} disabled={exportingFile !== null}>
          {exportingFile !== "claims-marked.docx" && <DownloadIcon size={14} />}
          {exportingFile === "claims-marked.docx" ? "Rendering…" : "Export tracked.docx"}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport("claims-clean.pdf")} disabled={exportingFile !== null}>
          {exportingFile !== "claims-clean.pdf" && <DownloadIcon size={14} />}
          {exportingFile === "claims-clean.pdf" ? "Rendering…" : "Export clean.pdf"}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleExport("claims-clean.docx")} disabled={exportingFile !== null}>
          {exportingFile !== "claims-clean.docx" && <DownloadIcon size={14} />}
          {exportingFile === "claims-clean.docx" ? "Rendering…" : "Export clean.docx"}
        </button>
      </div>
      {exportError && <p style={{ color: "var(--red)", fontSize: 13 }}>{exportError}</p>}

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h3 style={{ fontSize: 13, margin: 0 }}>Review and edit each claim's text</h3>
        {claims.map((claim) => (
          <ClaimCard key={claim.claim_id} claim={claim} text={textFor(claim)} edited={isEdited(claim)} readonly={readonly} onChangeText={(t) => setEditedText((prev) => ({ ...prev, [claim.claim_id]: t }))} />
        ))}
      </div>

      <details className="ui-details" open={mappingOpen} onToggle={(e) => setMappingOpen(e.currentTarget.open)}>
        <summary>
          <span className="ui-details__title-text" style={{ flex: 1 }}>
            What became of every original claim
          </span>
          <span className="ui-details__chevron" aria-hidden="true" />
        </summary>
        <div className="ui-details__body">
          <div style={{ border: "1px solid var(--rule2)", borderRadius: 10, overflow: "hidden", background: "var(--card)" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ textAlign: "left", background: "var(--surface)", borderBottom: "1px solid var(--rule)" }}>
                  <th style={{ padding: "7px 14px" }}>Original claim</th>
                  <th style={{ padding: "7px 14px" }}>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {claimSet.claim_mapping.map((m) => (
                  <tr key={m.original_claim_id} style={{ borderBottom: "1px dotted var(--rule)" }}>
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
        </div>
      </details>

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

// Window-chrome framing (●●● dots + filename + badge) matching Daai's design draft's "looks like a Word
// window" pane style — purely decorative CSS, no actual document-editor behavior implied.
function DocPane({ title, badge, children }: { title: string; badge: string; children: ReactNode }) {
  return (
    <section className="ui-card" style={{ padding: 0, overflow: "hidden" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 16px",
          borderBottom: "1px solid var(--rule)",
          background: "var(--surface)",
        }}
      >
        <span style={{ display: "flex", gap: 4 }}>
          {["#e8a4a0", "#eccb8e", "#a7cf9f"].map((c) => (
            <span key={c} style={{ width: 9, height: 9, borderRadius: "50%", background: c, display: "inline-block" }} />
          ))}
        </span>
        <span style={{ fontSize: 12.5, fontWeight: 700, flex: 1 }}>{title}</span>
        <Pill tone="muted">{badge}</Pill>
      </div>
      <div style={{ padding: 16, maxHeight: 520, overflowY: "auto" }}>{children}</div>
    </section>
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
  // Old→new numbering, right on the card — per the alignment doc's "修改摘要显示...新旧编号" (the summary
  // must show old/new numbering, not bury it in the separate claim_mapping accordion below). original_claim_number
  // is a confirmed ClaimAmendment field ("this claim's number before renumbering") — only shown when it actually
  // changed, so an untouched claim doesn't get a pointless "(was 3)" next to "3".
  const renumbered = claim.amendment.original_claim_number !== claim.claim_number;

  return (
    <div className="ui-card" style={{ padding: 16, borderColor: edited ? "var(--blue)" : undefined }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 700 }}>
          权利要求{claim.claim_number}
          {renumbered && (
            <span style={{ fontSize: 11.5, fontWeight: 500, color: "var(--faint)", marginLeft: 6 }}>
              （原权{claim.amendment.original_claim_number}）
            </span>
          )}
        </span>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {edited && <Pill tone="blue">Edited</Pill>}
          <Pill tone={CHANGE_TONE[claim.amendment.change]}>{CHANGE_LABEL[claim.amendment.change]}</Pill>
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
        <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.4 }}>
            Added into this claim
          </span>
          {/* Per the alignment doc: "来源引文与实际新增文字分开...选一条分支不等于并入整项" — each added item is one
              excerpt pulled from its source, not the whole source claim/paragraph folded in verbatim, so the label
              says "部分内容" (a portion) rather than naming the bare source as if it were merged wholesale. `text`
              (the source's own words, verbatim) and `inserted_text` (what it actually became, only present when it
              differs — e.g. normalized phrasing) are two separate confirmed fields; shown as two separate lines
              rather than collapsing to whichever one exists, per "允许保持技术含义的规范化表达，不要求逐字粘贴说明书"
              (a reworded-but-equivalent insertion is fine — it just has to stay visibly distinguished from the
              original quote, not silently replace it). */}
          {claim.amendment.added.map((item, i) => {
            const reworded = item.inserted_text != null && item.inserted_text !== item.text;
            return (
              <div
                key={item.source_id + i}
                style={{ fontSize: 12, color: "var(--ink2)", background: "var(--surface)", borderLeft: "2px solid var(--rule)", padding: "8px 10px", borderRadius: "0 6px 6px 0" }}
              >
                <div>
                  <span style={{ fontFamily: "var(--mono)", fontWeight: 700, color: "var(--blue)" }}>
                    {item.source_type === "dependent_claim" ? `权利要求${item.claim_number}的部分内容` : `说明书【${item.paragraph_number}】段的部分内容`}
                  </span>
                </div>
                <div style={{ marginTop: 4 }}>
                  <span style={{ fontSize: 10.5, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.3 }}>来源引文</span>
                  <div style={{ marginTop: 1 }}>{item.text}</div>
                </div>
                {reworded && (
                  <div style={{ marginTop: 5 }}>
                    <span style={{ fontSize: 10.5, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.3 }}>实际新增文字（规范化表达）</span>
                    <div style={{ marginTop: 1, color: "var(--ink)" }}>{item.inserted_text}</div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
