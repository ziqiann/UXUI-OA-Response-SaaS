// Placeholder for Steps 2–6. Build these one at a time following Step1ConfirmInputsPage's
// pattern (fetch workspace + objects, render dynamically from real field names) and the matching
// section of claimshield_claude_design_prompts_full_flow.md for the visual spec.
import { useParams } from "react-router-dom";
import { StepStepper, type PipelineStepKey } from "../components/StepStepper";

export function StepStub({ step, title }: { step: PipelineStepKey; title: string }) {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  return (
    <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto" }}>
      <StepStepper currentStep={step} workspaceId={workspaceId} />
      <h2>{title}</h2>
      <p style={{ color: "var(--muted)" }}>
        Not built yet. Workspace: <code>{workspaceId}</code>
      </p>
    </div>
  );
}
