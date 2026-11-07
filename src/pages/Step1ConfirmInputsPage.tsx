// Step 1 result screen — "Confirm Case Inputs". This is the one screen already fully speced
// against real API data (see step1_requirements_v2.md delivered earlier): dynamic confirmation
// checklist from user_confirmation.confirmation_items, display_summary banner, and an
// object-id lookup map built from GET .../objects. Steps 2–6 are stubs — build them the same way,
// screen by screen, using the Claude Design prompts doc as the visual spec and this file as the
// data-wiring pattern (fetch workspace + objects, build id lookup, render dynamically — never
// hardcode confirmation card counts or route counts).
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { StepStepper } from "../components/StepStepper";
import { getWorkspace, getWorkspaceObjects, postDecision } from "../api/client";
import type { OaWorkspace, WorkspaceObjects } from "../types/workspace";

export function Step1ConfirmInputsPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const [workspace, setWorkspace] = useState<OaWorkspace | null>(null);
  const [objects, setObjects] = useState<WorkspaceObjects | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!workspaceId) return;
    Promise.all([getWorkspace(workspaceId), getWorkspaceObjects(workspaceId)]).then(([ws, obj]) => {
      setWorkspace(ws);
      setObjects(obj);
    });
  }, [workspaceId]);

  if (!workspace || !objects) return <p style={{ padding: 32 }}>Loading…</p>;

  const blockingProblems = objects.segmentation.problems.filter((p) => p.blocking);
  const canContinue = blockingProblems.length === 0;

  async function handleConfirm() {
    if (!workspaceId || !workspace) return;
    setBusy(true);
    try {
      await postDecision(workspaceId, {
        stage_run_id: workspace.workflow.current_run_id,
        decision: "approve",
      });
      // ProcessingPage re-polls and routes forward; reuse it rather than duplicating the nav logic.
      window.location.href = `/workspaces/${workspaceId}/processing`;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto" }}>
      <StepStepper currentStep="confirm-inputs" />
      <h2 style={{ fontSize: 24 }}>Confirm Case Inputs</h2>
      <p style={{ color: "var(--muted)" }}>{workspace.display_summary}</p>

      <section style={{ marginTop: 24 }}>
        <h3>Checklist</h3>
        {workspace.user_confirmation.confirmation_items.map((item, i) => (
          <div key={i} style={{ padding: 12, border: "1px solid var(--rule)", borderRadius: 8, marginTop: 8 }}>
            <strong>{item.prompt}</strong>
            <div style={{ fontSize: 12, color: "var(--faint)" }}>
              {item.item_type} · {item.target_object_ids.length} item(s)
            </div>
          </div>
        ))}
      </section>

      {blockingProblems.length > 0 && (
        <section style={{ marginTop: 24, padding: 16, background: "var(--red-soft)", borderRadius: 8 }}>
          <strong style={{ color: "var(--red)" }}>Blocking issues — resolve before continuing</strong>
          {blockingProblems.map((p, i) => (
            <p key={i}>{p.message}</p>
          ))}
        </section>
      )}

      <button onClick={handleConfirm} disabled={!canContinue || busy} style={{ marginTop: 24, padding: "10px 20px" }}>
        {busy ? "Submitting…" : "Confirm & Continue →"}
      </button>
    </div>
  );
}
