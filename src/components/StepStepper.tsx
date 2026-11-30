// Shared 6-step pipeline stepper, present on every screen from "Confirm Inputs" through
// "Compliance Check" (see claimshield_claude_design_prompts_full_flow.md, "Shared design tokens"
// section, for the full visual spec — this is the functional skeleton to style against it).
import "./StepStepper.css";
import { CheckIcon } from "./Icons";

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
  // "upload" is the pre-pipeline Upload Files screen (before Agent 1 has run) — it has no number of its
  // own in PIPELINE_STEPS, so render it as a leading unnumbered item with all 6 pipeline steps upcoming.
  currentStep: PipelineStepKey | "upload";
  // Steps earlier than currentStep in PIPELINE_STEPS render as "completed"; later ones as "upcoming".
}

export function StepStepper({ currentStep }: StepStepperProps) {
  const currentIndex = currentStep === "upload" ? -1 : PIPELINE_STEPS.findIndex((s) => s.key === currentStep);

  return (
    <nav className="step-stepper" aria-label="ClaimShield pipeline progress">
      {currentStep === "upload" && (
        <div className="step-stepper__item" data-state="active">
          <span className="step-stepper__circle step-stepper__circle--dot" />
          <span className="step-stepper__label">Upload Files</span>
          <span className="step-stepper__line" />
        </div>
      )}
      {PIPELINE_STEPS.map((step, i) => {
        const state = i < currentIndex ? "completed" : i === currentIndex ? "active" : "upcoming";
        return (
          <div className="step-stepper__item" data-state={state} key={step.key}>
            {/* Completed steps show a check instead of their number — at a glance this tells the attorney
                how far through the 6-stage pipeline they are, not just which step is current (added
                2026-11-30: previously every non-active circle looked the same outlined style, whether
                finished or not yet reached). */}
            <span className="step-stepper__circle">{state === "completed" ? <CheckIcon size={13} color="#fff" /> : i + 1}</span>
            <span className="step-stepper__label">{step.label}</span>
            {i < PIPELINE_STEPS.length - 1 && <span className="step-stepper__line" data-filled={state === "completed"} />}
          </div>
        );
      })}
    </nav>
  );
}
