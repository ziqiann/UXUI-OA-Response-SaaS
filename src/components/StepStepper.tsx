// Shared 6-step pipeline stepper, present on every screen from "Confirm Inputs" through
// "Compliance Check" (see claimshield_claude_design_prompts_full_flow.md, "Shared design tokens"
// section, for the full visual spec — this is the functional skeleton to style against it).
import "./StepStepper.css";

export const PIPELINE_STEPS = [
  { key: "confirm-inputs", label: "Confirm Inputs" },
  { key: "feature-mapping", label: "Feature Mapping" },
  { key: "response-strategy", label: "Response Strategy" },
  { key: "amend-claims", label: "Amend Claims" },
  { key: "three-step-test", label: "Three-Step-Test Argument" },
  { key: "compliance-check", label: "Compliance Check" },
] as const;

export type PipelineStepKey = (typeof PIPELINE_STEPS)[number]["key"];

interface StepStepperProps {
  currentStep: PipelineStepKey;
  // Steps earlier than currentStep in PIPELINE_STEPS render as "completed"; later ones as "upcoming".
}

export function StepStepper({ currentStep }: StepStepperProps) {
  const currentIndex = PIPELINE_STEPS.findIndex((s) => s.key === currentStep);

  return (
    <nav className="step-stepper" aria-label="ClaimShield pipeline progress">
      {PIPELINE_STEPS.map((step, i) => {
        const state = i < currentIndex ? "completed" : i === currentIndex ? "active" : "upcoming";
        return (
          <div className="step-stepper__item" data-state={state} key={step.key}>
            <span className="step-stepper__circle">{i + 1}</span>
            <span className="step-stepper__label">{step.label}</span>
            {i < PIPELINE_STEPS.length - 1 && <span className="step-stepper__line" />}
          </div>
        );
      })}
    </nav>
  );
}
