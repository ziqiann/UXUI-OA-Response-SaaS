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
import { useParams } from "react-router-dom";
import { StepStepper } from "../components/StepStepper";
import { analysisUnitId, getCurrentStageRun, getWorkspace, postDecision } from "../api/client";
import type {
  OaWorkspace,
  ParsingSegmentation,
  ParsingExamination,
  ParsingClaims,
  SectionsByUnit,
  AnalysisUnitSections,
} from "../types/workspace";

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
  const [workspace, setWorkspace] = useState<OaWorkspace | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedClaim, setSelectedClaim] = useState<number | null>(null);
  const [expandedClaim, setExpandedClaim] = useState<number | null>(null);
  const [activeUnitIndex, setActiveUnitIndex] = useState(0);
  const [activeCategory, setActiveCategory] = useState<string>("unit");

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

  if (!workspace) return <p style={{ padding: 32 }}>Loading…</p>;

  const stageRun = getCurrentStageRun(workspace);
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

  const effectiveSelectedClaim = selectedClaim ?? claims.find((c) => c.claim_type === "independent")?.claim_number ?? null;

  // Every (route, claim) pair that assesses the selected claim — this is our best client-side reconstruction of
  // the backend's "analysis units" without calling GET .../objects. Each becomes one unit tab below.
  const unitsForSelectedClaim = (examination?.routes ?? [])
    .flatMap((route) =>
      route.claim_assessments
        .filter((a) => a.claim_number === effectiveSelectedClaim)
        .map((a) => ({
          routeOrder: route.route_order,
          baseLabel: route.base_evidence_label ?? `route ${route.route_order}`,
          claimNumber: a.claim_number,
          unitId: analysisUnitId(oaRound, route.route_order, a.claim_number),
        }))
    );

  const activeUnit = unitsForSelectedClaim[activeUnitIndex] ?? unitsForSelectedClaim[0];
  const activeSections: AnalysisUnitSections | undefined = activeUnit && sectionsByUnit?.[activeUnit.unitId];

  async function handleConfirm() {
    if (!workspaceId || !stageRun) return;
    setBusy(true);
    try {
      await postDecision(workspaceId, { stage_run_id: stageRun.id, decision: "approve" });
      window.location.href = `/workspaces/${workspaceId}/processing`;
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
      <StepStepper currentStep="confirm-inputs" />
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

        {/* Claims to Argue */}
        <section style={{ border: "1px solid var(--rule)", borderRadius: 8, padding: 20 }}>
          <h3>Claims to Argue</h3>
          <p style={{ fontSize: 12, color: "var(--faint)" }}>
            Source: as-filed claims {claims[0]?.claim_number ?? "?"}–{claims[claims.length - 1]?.claim_number ?? "?"}
          </p>
          {claims.length === 0 && <p style={{ color: "var(--faint)", fontSize: 13 }}>No claims parsed yet — check the console.</p>}
          {claims.map((claim) => {
            const expanded = expandedClaim === claim.claim_number;
            const selected = effectiveSelectedClaim === claim.claim_number;
            return (
              <div key={claim.claim_number} style={{ border: "1px solid var(--rule)", borderRadius: 8, marginTop: 8, overflow: "hidden" }}>
                <button
                  onClick={() => {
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
        </section>

        {/* Cited references */}
        <section style={{ border: "1px solid var(--rule)", borderRadius: 8, padding: 20 }}>
          <h3>Cited references (parsed)</h3>
          {evidence.length === 0 && <p style={{ color: "var(--faint)", fontSize: 13 }}>No cited evidence parsed yet — check the console.</p>}
          {evidence.map((ev, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                border: "1px solid var(--rule)",
                borderRadius: 8,
                padding: 10,
                marginTop: 8,
              }}
            >
              <span>
                {ev.examiner_label ?? "Evidence"} {ev.document_identifier ?? ev.title ?? ""}
              </span>
              {/* No confirmed "replace this cited reference's file" endpoint yet — disabled until one exists. */}
              <button disabled title="Not wired up yet — no confirmed re-upload endpoint for a single cited reference">
                Re-upload
              </button>
            </div>
          ))}
        </section>

        {/* Office Action Body */}
        <section style={{ border: "1px solid var(--rule)", borderRadius: 8, padding: 20 }}>
          <h3>Office Action Body</h3>
          {unitsForSelectedClaim.length === 0 ? (
            <p style={{ color: "var(--faint)", fontSize: 13 }}>Select a claim on the left to see the office action's text about it.</p>
          ) : (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                {unitsForSelectedClaim.map((unit, i) => (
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
                    Claim {unit.claimNumber}-{unit.baseLabel}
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
              {!activeSections ? (
                <p style={{ color: "var(--faint)", fontSize: 13 }}>
                  No sections data found for unit <code>{activeUnit?.unitId}</code> — agent_specific_output.sections may use a
                  different key or shape than guessed. Check the console.
                </p>
              ) : activeCategory === "unit" ? (
                renderExcerpts(activeSections.base_reference_factual_findings)
              ) : (
                renderExcerpts(activeSections[activeCategory as keyof AnalysisUnitSections])
              )}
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

      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 24 }}>
        <button onClick={handleConfirm} disabled={!canContinue || busy} style={{ padding: "10px 20px" }}>
          {busy ? "Submitting…" : "Confirm & Continue →"}
        </button>
      </div>
    </div>
  );
}
