// Step 1 result screen — "Confirm Case Inputs". Matches the artimuth Figma design (four-panel layout:
// Prosecution stage / Claims to Argue / Cited references / Office Action Body) as closely as the data we've
// confirmed allows.
//
// Verified against a real completed Agent 1 run (case 202311664703.X): display_summary, user_confirmation and
// agent_specific_output (segmentation, examination.routes, claims.claims) all live on the CURRENT stage run
// (getCurrentStageRun(workspace)), not on the workspace object directly.
//
// Three things below are built from the backend's real source (parsing-agent's *.schema.json and
// ObjectBuilder.java) but NOT yet confirmed against a real captured HTTP response — each is flagged inline:
//   1. agent_specific_output.claims.claims[] (ParsingClaims) — the "Claims to Argue" list.
//   2. agent_specific_output.examination.evidence[] (ParsingEvidence) — the "Cited references" list.
//   3. agent_specific_output.sections, keyed by analysis_unit_id — the "Office Action Body" tab content.
// If any of these renders empty or wrong on first real test, open the browser console (this file logs the raw
// agent_specific_output once on load) and compare field names against what actually comes back.
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { StepStepper } from "../components/StepStepper";
import { ReadOnlyBanner } from "../components/ReadOnlyBanner";
import { ConfirmContinueButton } from "../components/ConfirmContinueButton";
import {
  IssueResolutionPanel,
  buildIssueResolutions,
  hasUnansweredRequiredIssues,
  type IssueResolutionState,
} from "../components/IssueResolutionPanel";
import { analysisUnitId, getCurrentStageRun, getStageRunByStage, getWorkspace, getWorkspaceObjects, latestLiveObjects, postDecision } from "../api/client";
import { useToast } from "../components/Toast";
import type {
  IssueBody,
  OaWorkspace,
  ParsingSegmentation,
  ParsingExamination,
  ParsingClaims,
  ParsingClaim,
  SectionsByUnit,
  AnalysisUnitSections,
} from "../types/workspace";

// A claim group: one independent claim (the "root") plus every claim that depends on it, directly or
// transitively, plus any other independent claim that "corresponds to" it (e.g. a device claim mirroring a
// method claim — claims.schema.json's corresponds_to_claim_number). Confirmed concept from backend feedback
// (Evan, 2026-11-12): analysis units are per (route × claim GROUP), not per individual claim — 2 claim
// groups × 2 examination routes = 4 analysis units for this case, not one unit per dependent claim. Before
// this fix, selecting a dependent claim (e.g. claim 3) looked up its OWN claim number instead of its group's
// root (claim 1), which is why Office Action Body showed "Claim 3-D1" tabs that should have read "Claim 1-D1".
interface ClaimGroup {
  root: number;
  members: number[];
}

function computeClaimGroups(claims: ParsingClaim[]): ClaimGroup[] {
  const byNumber = new Map(claims.map((c) => [c.claim_number, c]));

  function rootOf(claimNumber: number, seen = new Set<number>()): number {
    if (seen.has(claimNumber)) return claimNumber; // guard against a malformed dependency cycle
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

// Patent Law Art. 22(2) = novelty, Art. 22(3) = inventive step — standard CN practice, not itself part of the
// API response (the OA's own legal_basis_findings only say "novelty" / "inventive_step").
const LEGAL_ISSUE_LABEL: Record<string, string> = {
  novelty: "Patent Law Art. 22(2) — lack of novelty",
  inventive_step: "Patent Law Art. 22(3) — lack of inventive step",
};

const CATEGORY_TABS = [
  { key: "differences_and_issues", label: "Differences & issues" },
  { key: "other_prior_art", label: "Other prior art" },
  { key: "other_claims", label: "Other claims" },
  { key: "other", label: "Other" },
] as const;

export function Step1ConfirmInputsPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const [searchParams] = useSearchParams();
  const readonly = searchParams.get("readonly") === "1";
  const { showToast } = useToast();
  const [workspace, setWorkspace] = useState<OaWorkspace | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [selectedClaim, setSelectedClaim] = useState<number | null>(null);
  // null means "not touched yet" — defaults to showing the lowest-numbered claim expanded (usually claim 1,
  // the one that matters most per client feedback 2026-11-12); once the user clicks any claim, only that one
  // stays expanded.
  const [expandedClaim, setExpandedClaim] = useState<number | null>(null);
  const [touchedExpand, setTouchedExpand] = useState(false);
  const [activeUnitIndex, setActiveUnitIndex] = useState(0);
  const [activeCategory, setActiveCategory] = useState<string>("unit");
  const [issues, setIssues] = useState<IssueBody[]>([]);
  const [issueResolutions, setIssueResolutions] = useState<Record<string, IssueResolutionState>>({});

  // IMPORTANT: every hook in this component must run on every render, regardless of whether workspace/
  // stageRun are loaded yet — calling a hook only after an early "if (!x) return ..." (as a previous version
  // of this file did) breaks React's Rules of Hooks and crashes to a blank page the moment data finishes
  // loading. All data-dependent work below happens in plain variables computed after the hooks, not in
  // another hook.
  useEffect(() => {
    if (!workspaceId) return;
    getWorkspace(workspaceId).then((ws) => {
      // One-time console dump so the first real render tells us immediately whether claims/evidence/sections
      // match what we guessed from the schemas (see the file header comment).
      const run = getCurrentStageRun(ws);
      console.log("[Step1] raw agent_specific_output:", run?.agent_specific_output);
      setWorkspace(ws);
    });
  }, [workspaceId]);

  const stageRun = workspace ? (readonly ? getStageRunByStage(workspace, "parsing") : getCurrentStageRun(workspace)) : undefined;

  // See IssueResolutionPanel.tsx's header comment: a "blocking" or "requires_user_confirmation" open Issue
  // 409s Confirm & Continue unless answered in issue_resolutions. Issues aren't on the stage run — fetched
  // via GET .../objects?object_type=issue, like Step2/Step3.
  useEffect(() => {
    if (!workspaceId || !stageRun) return;
    getWorkspaceObjects<IssueBody>(workspaceId, { objectType: "issue" }).then((issueObjs) => {
      console.log("[Step1] raw issue objects:", issueObjs);
      // latestLiveObjects (see client.ts): dedupes to each Issue's current version, so a corrected/resolved
      // issue's older, already-superseded row can't still show up next to (or instead of) the live one.
      setIssues(latestLiveObjects(issueObjs, (o) => o.stage_run_id === stageRun.id).map((o) => o.body));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, stageRun?.id]);

  if (!workspace) return <p style={{ padding: 32 }}>Loading…</p>;
  if (!stageRun) {
    return <p style={{ padding: 32, color: "var(--red)" }}>No stage run matches workflow.current_run_id — check the console.</p>;
  }

  const segmentation = stageRun.agent_specific_output.segmentation as ParsingSegmentation | undefined;
  const examination = stageRun.agent_specific_output.examination as ParsingExamination | undefined;
  const parsingClaims = stageRun.agent_specific_output.claims as ParsingClaims | undefined;
  const sectionsByUnit = stageRun.agent_specific_output.sections as SectionsByUnit | undefined;
  const blockingProblems = (segmentation?.problems ?? []).filter((p) => (p as { blocking?: boolean }).blocking === true);
  const canContinue = blockingProblems.length === 0;

  const claims = parsingClaims?.claims ?? [];
  const evidence = examination?.evidence ?? [];
  const oaRound = segmentation?.office_action?.oa_round ?? 1;

  const claimGroups = computeClaimGroups(claims);
  const effectiveSelectedClaim = selectedClaim ?? claims.find((c) => c.claim_type === "independent")?.claim_number ?? null;
  const selectedGroup = claimGroups.find((g) => g.members.includes(effectiveSelectedClaim ?? -1)) ?? claimGroups[0];

  // Every route that assesses this claim GROUP (any member claim) — one tab per route, using the group's
  // root claim number for both the label and the analysis-unit id, per the real backend model: an analysis
  // unit is (route × claim group), not (route × individual claim). See the ClaimGroup comment above.
  const unitsForSelectedGroup = selectedGroup
    ? (examination?.routes ?? [])
        .filter((route) => route.claim_assessments.some((a) => selectedGroup.members.includes(a.claim_number)))
        .map((route) => ({
          routeOrder: route.route_order,
          baseLabel: route.base_evidence_label ?? `route ${route.route_order}`,
          groupRoot: selectedGroup.root,
          unitId: analysisUnitId(oaRound, route.route_order, selectedGroup.root),
        }))
    : [];

  const activeUnit = unitsForSelectedGroup[activeUnitIndex] ?? unitsForSelectedGroup[0];
  const activeSections: AnalysisUnitSections | undefined = activeUnit && sectionsByUnit?.[activeUnit.unitId];

  async function handleConfirm() {
    if (!workspaceId || !stageRun) return;
    setBusy(true);
    setConfirmError(null);
    try {
      await postDecision(workspaceId, {
        stage_run_id: stageRun.id,
        decision: "approve",
        issue_resolutions: buildIssueResolutions(issues, issueResolutions),
      });
      window.location.href = `/workspaces/${workspaceId}/processing`;
    } catch (e) {
      // Common causes: the dev bearer token expired (401 — re-run mint-dev-jwt.sh), or this stage_run_id no
      // longer matches the workspace's current run (409/400 — someone else already confirmed/reran this
      // stage, or the page was left open past a rerun). Previously this failed silently; see Daai's
      // "点击没有反应" report, 2026-11-12.
      const message = e instanceof Error ? e.message : String(e);
      setConfirmError(message);
      showToast(message, "error");
    } finally {
      setBusy(false);
    }
  }

  function renderExcerpts(items: Array<{ verbatim_text: string }> | undefined) {
    if (!items || items.length === 0) {
      return <p style={{ color: "var(--faint)", fontSize: 13 }}>Nothing in this category for this unit.</p>;
    }
    return items.map((item, i) => (
      <p key={i} style={{ fontSize: 14, lineHeight: 1.6, marginBottom: 12 }}>
        {item.verbatim_text}
      </p>
    ));
  }

  return (
    <div style={{ padding: 32, maxWidth: 1600, margin: "0 auto" }}>
      <StepStepper currentStep="confirm-inputs" workspaceId={workspaceId} />
      {readonly && <ReadOnlyBanner workspace={workspace} />}
      <h2 style={{ fontSize: 24 }}>Confirm Case Inputs</h2>
      <p style={{ color: "var(--muted)" }}>Four inputs feed every downstream step. Resolve any unresolved references, then continue.</p>
      <p style={{ color: "var(--faint)", fontSize: 13 }}>{stageRun.display_summary}</p>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginTop: 20 }}>
        {/* Prosecution stage */}
        <section style={{ border: "1px solid var(--rule)", borderRadius: 8, padding: 20 }}>
          <h3>Prosecution stage</h3>
          <label style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase" }}>Stage</label>
          <div style={{ padding: "6px 10px", background: "var(--rule2)", borderRadius: 6, display: "inline-block", marginBottom: 16 }}>
            OA{String(oaRound).padStart(1, "0")}
          </div>
          <label style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase", display: "block" }}>Legal basis</label>
          <div style={{ padding: "10px 12px", border: "1px solid var(--rule)", borderRadius: 6, marginBottom: 16 }}>
            {(segmentation?.office_action?.legal_basis_findings ?? []).length > 0
              ? [...new Set(segmentation!.office_action.legal_basis_findings.map((f) => f.legal_issue))]
                  .map((issue) => LEGAL_ISSUE_LABEL[issue] ?? issue)
                  .join("; ")
              : "Not yet determined"}
          </div>
          <label style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase", display: "block" }}>Prior response summary</label>
          <div style={{ padding: "10px 12px", background: "var(--rule2)", borderRadius: 6, color: "var(--faint)" }}>
            — No prior response
          </div>
        </section>

        {/* Claims to Argue — fixed-height scrollbox per client feedback 2026-11-12: don't let claim 1's full
            text push the whole layout down; only claim 1 is expanded by default, the rest are one-line
            headers the user scrolls to and clicks open themselves. */}
        <section style={{ border: "1px solid var(--rule)", borderRadius: 8, padding: 20 }}>
          <h3>Claims to Argue</h3>
          <p style={{ fontSize: 12, color: "var(--faint)" }}>
            Source: as-filed claims {claims[0]?.claim_number ?? "?"}–{claims[claims.length - 1]?.claim_number ?? "?"}
          </p>
          {claims.length === 0 && <p style={{ color: "var(--faint)", fontSize: 13 }}>No claims parsed yet — check the console.</p>}
          <div style={{ maxHeight: 340, overflowY: "auto", paddingRight: 4 }}>
            {claims.map((claim) => {
              const defaultExpanded = !touchedExpand && claim.claim_number === (claims[0]?.claim_number ?? 1);
              const expanded = touchedExpand ? expandedClaim === claim.claim_number : defaultExpanded;
              const selected = effectiveSelectedClaim === claim.claim_number;
              return (
                <div key={claim.claim_number} style={{ border: "1px solid var(--rule)", borderRadius: 8, marginTop: 8, overflow: "hidden" }}>
                  <button
                    onClick={() => {
                      setTouchedExpand(true);
                      setExpandedClaim(expanded ? null : claim.claim_number);
                      setSelectedClaim(claim.claim_number);
                      setActiveUnitIndex(0);
                    }}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: 12,
                      background: selected ? "var(--blue-soft)" : "transparent",
                      border: "none",
                      cursor: "pointer",
                      fontWeight: 600,
                    }}
                  >
                    Claim {claim.claim_number} ({claim.claim_type === "independent" ? "Independent" : "Dependent"})
                  </button>
                  {expanded && (
                    <p style={{ padding: "0 12px 12px", fontSize: 14, lineHeight: 1.7, color: "var(--muted)" }}>{claim.claim_text}</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Cited references — per Daai's uploaded alignment doc, §3 Agent1 row: "证据名称可打开对应原文...
            按后端提供的文件和页码定位" (clicking an evidence name should open its original text, located by
            the backend's own file+page). ParsingEvidence.citation ({ file_label, page_start, page_end,
            quoted_text }) is a confirmed real field — Step2's Office Action Body viewer already reads the
            exact same field off this exact same examination.evidence array, this page just never rendered
            it. Each reference is now a <details> the attorney can open to its quoted passage + page, instead
            of only showing the bare label with a disabled "Re-upload" button. */}
        <section style={{ border: "1px solid var(--rule)", borderRadius: 8, padding: 20 }}>
          <h3>Cited references (parsed)</h3>
          {evidence.length === 0 && <p style={{ color: "var(--faint)", fontSize: 13 }}>No cited evidence parsed yet — check the console.</p>}
          {evidence.map((ev, i) => {
            const pageRange =
              ev.citation.page_start === ev.citation.page_end
                ? `p.${ev.citation.page_start}`
                : `pp.${ev.citation.page_start}–${ev.citation.page_end}`;
            return (
              <details key={i} className="ui-details" style={{ marginTop: 8 }}>
                <summary>
                  <span className="ui-details__title-text" style={{ flex: 1 }}>
                    {ev.examiner_label ?? "Evidence"} {ev.document_identifier ?? ev.title ?? ""}
                  </span>
                  {/* No confirmed "replace this cited reference's file" endpoint yet — disabled until one
                      exists, kept out of the <summary> toggle so clicking it doesn't also open/close. */}
                  <button
                    disabled
                    onClick={(e) => e.stopPropagation()}
                    title="Not wired up yet — no confirmed re-upload endpoint for a single cited reference"
                    style={{ marginRight: 8 }}
                  >
                    Re-upload
                  </button>
                  <span className="ui-details__chevron" aria-hidden="true" />
                </summary>
                <div className="ui-details__body">
                  <div style={{ background: "var(--surface)", border: "1px solid var(--rule2)", borderRadius: 8, padding: "12px 14px", fontSize: 13, color: "var(--ink2)", lineHeight: 1.8, whiteSpace: "pre-line" }}>
                    <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--muted)", marginBottom: 6, display: "block" }}>
                      {ev.citation.file_label}, {pageRange}
                    </span>
                    {ev.citation.quoted_text || "(No quoted passage captured for this reference.)"}
                  </div>
                </div>
              </details>
            );
          })}
        </section>

        {/* Office Action Body */}
        <section style={{ border: "1px solid var(--rule)", borderRadius: 8, padding: 20 }}>
          <h3>Office Action Body</h3>
          {selectedGroup && (
            <p style={{ fontSize: 12, color: "var(--faint)", marginTop: -8 }}>
              Claim group {selectedGroup.root} (claims {selectedGroup.members[0]}–{selectedGroup.members[selectedGroup.members.length - 1]})
            </p>
          )}
          {unitsForSelectedGroup.length === 0 ? (
            <p style={{ color: "var(--faint)", fontSize: 13 }}>Select a claim on the left to see the office action's text about it.</p>
          ) : (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                {unitsForSelectedGroup.map((unit, i) => (
                  <button
                    key={unit.unitId}
                    onClick={() => {
                      setActiveUnitIndex(i);
                      setActiveCategory("unit");
                    }}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 999,
                      border: "1px solid var(--rule)",
                      background: i === activeUnitIndex && activeCategory === "unit" ? "var(--blue)" : "transparent",
                      color: i === activeUnitIndex && activeCategory === "unit" ? "white" : "inherit",
                      cursor: "pointer",
                    }}
                  >
                    Claim {unit.groupRoot}-{unit.baseLabel}
                  </button>
                ))}
                {CATEGORY_TABS.map((tab) => (
                  <button
                    key={tab.key}
                    onClick={() => setActiveCategory(tab.key)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 999,
                      border: "1px solid var(--rule)",
                      background: activeCategory === tab.key ? "var(--blue)" : "transparent",
                      color: activeCategory === tab.key ? "white" : "inherit",
                      cursor: "pointer",
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              {/* Fixed-height scrollbox, same pattern as "Claims to Argue" — a long OA passage shouldn't push
                  this section (and the whole 2x2 grid) taller than the other three panels. */}
              <div style={{ maxHeight: 340, overflowY: "auto", paddingRight: 4 }}>
                {!activeSections ? (
                  <p style={{ color: "var(--faint)", fontSize: 13 }}>
                    No sections data found for unit <code>{activeUnit?.unitId}</code> — agent_specific_output.sections may use
                    a different key or shape than guessed. Check the console.
                  </p>
                ) : activeCategory === "unit" ? (
                  renderExcerpts(activeSections.base_reference_factual_findings)
                ) : (
                  renderExcerpts(activeSections[activeCategory as keyof AnalysisUnitSections])
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {blockingProblems.length > 0 && (
        <section style={{ marginTop: 24, padding: 16, background: "var(--red-soft)", borderRadius: 8 }}>
          <strong style={{ color: "var(--red)" }}>Blocking issues — resolve before continuing</strong>
          <pre style={{ fontSize: 12, whiteSpace: "pre-wrap" }}>{JSON.stringify(blockingProblems, null, 2)}</pre>
        </section>
      )}

      <IssueResolutionPanel
        issues={issues}
        resolutions={issueResolutions}
        onChange={(issueId, patch) =>
          setIssueResolutions((prev) => ({ ...prev, [issueId]: { ...(prev[issueId] ?? { status: null, summary: "" }), ...patch } }))
        }
        readonly={readonly}
      />

      {!readonly && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8, marginTop: 24 }}>
          {confirmError && (
            <p style={{ color: "var(--red)", fontSize: 13, margin: 0, maxWidth: 480, textAlign: "right" }}>
              Submit failed: {confirmError}
            </p>
          )}
          <ConfirmContinueButton
            onClick={handleConfirm}
            busy={busy}
            blockedReason={
              !canContinue
                ? "There are blocking issues in the parsed document above — resolve them before continuing."
                : hasUnansweredRequiredIssues(issues, issueResolutions)
                  ? "Resolve all the issues flagged above (pick Resolved / Accept risk / Dismiss and explain why) before continuing."
                  : null
            }
          />
        </div>
      )}
    </div>
  );
}
