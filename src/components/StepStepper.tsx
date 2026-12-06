// Shared 6-step pipeline stepper, present on every screen from "Confirm Inputs" through
// "Compliance Check" (see claimshield_claude_design_prompts_full_flow.md, "Shared design tokens"
// section, for the full visual spec — this is the functional skeleton to style against it).
import "./StepStepper.css";
import type { KeyboardEvent } from "react";
import { CheckIcon } from "./Icons";
// 2026-12-06: jumping to a completed step discards any unsaved edit on the CURRENT step exactly like
// leaving to the case list does, so this uses the same guarded navigate (confirms first) rather than a
// plain useNavigate — see UnsavedChangesContext.tsx's header comment.
import { useGuardedNavigate } from "../contexts/UnsavedChangesContext";

export const PIPELINE_STEPS = [
  { key: "confirm-inputs", label: "Confirm Inputs", route: "step1" },
  { key: "feature-mapping", label: "Feature Mapping", route: "step2" },
  { key: "response-strategy", label: "Response Strategy", route: "step3" },
  { key: "amend-claims", label: "Amend Claims", route: "step4" },
  { key: "three-step-test", label: "Three-Step-Test Argument", route: "step5" },
  { key: "compliance-check", label: "Compliance Check", route: "step6" },
] as const;

export type PipelineStepKey = (typeof PIPELINE_STEPS)[number]["key"];

interface StepStepperProps {
  // "upload" is the pre-pipeline Upload Files screen (before Agent 1 has run) — it has no number of its
  // own in PIPELINE_STEPS, so render it as a leading unnumbered item with all 6 pipeline steps upcoming.
  currentStep: PipelineStepKey | "upload";
  // Steps earlier than currentStep in PIPELINE_STEPS render as "completed"; later ones as "upcoming".
  // Needed to make completed steps clickable (navigates to that step's own read-only view, same route the
  // page's own "Previous Step" button already uses) — added 2026-12-01 per Daai's request. Omit it (e.g. on
  // the pre-pipeline Upload Files screen, which has no workspace yet) and every step renders unclickable,
  // same as before.
  workspaceId?: string;
}

export function StepStepper({ currentStep, workspaceId }: StepStepperProps) {
  const navigate = useGuardedNavigate();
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
        // Only a step the attorney has already been through is safe to jump back to — it has real data to
        // show read-only. The active step is already here, and an upcoming one has nothing confirmed yet
        // (its stage hasn't run), so neither is clickable.
        const clickable = state === "completed" && !!workspaceId;
        return (
          <div
            className="step-stepper__item"
            data-state={state}
            data-clickable={clickable || undefined}
            key={step.key}
            {...(clickable
              ? {
                  role: "button",
                  tabIndex: 0,
                  onClick: () => navigate(`/workspaces/${workspaceId}/${step.route}?readonly=1`),
                  onKeyDown: (e: KeyboardEvent) => {
                    if (e.key === "Enter" || e.key === " ") navigate(`/workspaces/${workspaceId}/${step.route}?readonly=1`);
                  },
                }
              : {})}
          >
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
