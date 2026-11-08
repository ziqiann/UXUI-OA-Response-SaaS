// Step 1 result screen — "Confirm Case Inputs". Verified against a real completed Agent 1 run
// (case 202311664703.X): display_summary, user_confirmation and agent_specific_output
// (segmentation.problems, examination.routes, ...) all live on the CURRENT stage run
// (getCurrentStageRun(workspace)), not on the workspace object directly — reading them off
// `workspace` itself returns undefined (this broke routing on first real-data test, 2026-11-08).
//
// GET .../objects is intentionally NOT called yet: its response shape hasn't been captured for
// real, and the confirmation_items' target_object_ids don't resolve against anything in
// agent_specific_output. Until that's confirmed, this screen renders the checklist and the
// segmentation/examination data we DO have directly, without a click-through to full content.
// Steps 2–6: follow this same pattern (getCurrentStageRun first, log the raw agent_specific_output
// once for real, then type it) rather than guessing the shape ahead of time.
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { StepStepper } from "../components/StepStepper";
import { getCurrentStageRun, getWorkspace, postDecision } from "../api/client";
import type { OaWorkspace, ParsingSegmentation, ExaminationRoute } from "../types/workspace";

export function Step1ConfirmInputsPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const [workspace, setWorkspace] = useState<OaWorkspace | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!workspaceId) return;
    getWorkspace(workspaceId).then(setWorkspace);
  }, [workspaceId]);

  if (!workspace) return <p style={{ padding: 32 }}>Loading…</p>;

  const stageRun = getCurrentStageRun(workspace);
  if (!stageRun) {
    return <p style={{ padding: 32, color: "var(--red)" }}>No stage run matches workflow.current_run_id — check the console.</p>;
  }

  const segmentation = stageRun.agent_specific_output.segmentation as ParsingSegmentation | undefined;
  const examination = stageRun.agent_specific_output.examination as { routes: ExaminationRoute[] } | undefined;
  const blockingProblems = (segmentation?.problems ?? []).filter((p) => p.blocking === true);
  const canContinue = blockingProblems.length === 0;

  async function handleConfirm() {
    if (!workspaceId || !stageRun) return;
    setBusy(true);
    try {
      await postDecision(workspaceId, {
        stage_run_id: stageRun.id,
        decision: "approve",
      });
      window.location.href = `/workspaces/${workspaceId}/processing`;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto" }}>
      <StepStepper currentStep="confirm-inputs" />
      <h2 style={{ fontSize: 24 }}>Confirm Case Inputs</h2>
      <p style={{ color: "var(--muted)" }}>{stageRun.display_summary}</p>

      {segmentation?.application && (
        <p style={{ fontSize: 13, color: "var(--faint)" }}>
          {segmentation.application.application_number_display} · {segmentation.application.invention_title}
        </p>
      )}

      <section style={{ marginTop: 24 }}>
        <h3>Checklist</h3>
        {stageRun.user_confirmation.confirmation_items.map((item, i) => (
          <div key={i} style={{ padding: 12, border: "1px solid var(--rule)", borderRadius: 8, marginTop: 8 }}>
            <strong>{item.prompt}</strong>
            <div style={{ fontSize: 12, color: "var(--faint)" }}>
              {item.item_type} · {item.target_object_ids.length} item(s)
            </div>
          </div>
        ))}
      </section>

      {examination?.routes && examination.routes.length > 0 && (
        <section style={{ marginTop: 24 }}>
          <h3>Examination routes ({examination.routes.length})</h3>
          {examination.routes.map((route, i) => (
            <div key={i} style={{ padding: 12, border: "1px solid var(--rule)", borderRadius: 8, marginTop: 8 }}>
              <strong>Route {route.route_order}</strong>
              <p style={{ fontSize: 13, color: "var(--muted)" }}>{route.route_summary}</p>
              <p style={{ fontSize: 12, color: "var(--faint)" }}>{route.claim_assessments.length} claim(s) assessed</p>
            </div>
          ))}
        </section>
      )}

      {blockingProblems.length > 0 && (
        <section style={{ marginTop: 24, padding: 16, background: "var(--red-soft)", borderRadius: 8 }}>
          <strong style={{ color: "var(--red)" }}>Blocking issues — resolve before continuing</strong>
          <pre style={{ fontSize: 12, whiteSpace: "pre-wrap" }}>{JSON.stringify(blockingProblems, null, 2)}</pre>
        </section>
      )}

      <button onClick={handleConfirm} disabled={!canContinue || busy} style={{ marginTop: 24, padding: "10px 20px" }}>
        {busy ? "Submitting…" : "Confirm & Continue →"}
      </button>
    </div>
  );
}
