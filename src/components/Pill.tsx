// Shared small status/label badge — see styles/badges.css's header comment for why this replaces the
// one-off inline-styled pills that used to live in Step3/4/5/6 (StrategyCard's "AI recommended", Step4's
// CHANGE_LABEL badge, Step5's "Edited"/alert-count pills, Step6's passing-count pill, etc.).
import type { ReactNode } from "react";

export type PillTone = "blue" | "green" | "amber" | "red" | "purple" | "muted";

export function Pill({ tone, dot, children }: { tone: PillTone; dot?: boolean; children: ReactNode }) {
  return <span className={`pill pill-${tone}${dot ? " pill-dot" : ""}`}>{children}</span>;
}
