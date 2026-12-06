// Shared "resolve the open issues before confirming" panel, used by every step page's Confirm & Continue
// flow. Confirmed the hard way (Daai's "点击没有反应" report, 2026-11-12): WorkflowServiceImpl.java's
// requireNoUnresolvedIssues() rejects POST /decisions with 409 whenever an Issue object for this workspace
// is "blocking" or "requires_user_confirmation" and still "open"/"awaiting_user" — the error names the
// issue_id and says to answer it in issue_resolutions. Every step's handleConfirm must build that array from
// what the attorney picks here and send it alongside the approve decision, or every stage that raises an
// issue (we've now seen Agent 2 do it; Agent 3's StrategyBuilder.java issue() does the same) will silently
// 409 on first Confirm & Continue.
//
// 2026-12-03 — checked against Daai's alignment doc, §5 "确认操作与完成状态不能混用":
//   - "'接受风险继续'与'修正后复核通过'须分别显示...不把它变成绿色的'已修复'" — STATUS_SELECTED_STYLE below
//     already gives accepted_risk its own amber styling, distinct from resolved's green; they were never the
//     same color. "Resolved" here is also honestly labeled (not "passed"/"已修复") — it's the attorney's own
//     attestation, sent to the backend as-is (RESOLUTION_ACTIONS: resolved->accept, accepted_risk->
//     accept_risk, dismissed->reject in WorkflowServiceImpl.java); it's a genuinely different object
//     (IssueBody.status) from Step6's compliance_checklist check.status ("passed"/"warning"/"failed", the
//     backend's own machine re-check), and the two are never conflated or shown as the same badge anywhere.
//     No change needed.
//   - "'采用系统推荐'...二者都不等于审核问题已修复" — picking a resolution status here only ever changes
//     this Issue's own status; nothing here or in any step page auto-flips a compliance_checklist check or
//     another Issue to "resolved"/"passed" as a side effect of answering a different one. No change needed.
//
// 2026-12-06 — backend pulled to 01582c4: read CorrectionPass.java + WorkflowServiceImpl.java (both new/
// changed) in full. Confirmed a real gap found while checking what else changed: an Agent 6 (Integration)
// review Issue with handling === "correction_needed" (pre-existing field, not previously read by this
// frontend) does NOT need the attorney to pick a resolution here at all — confirming the gate instead starts
// an automatic correction pass (Agent 4/5/6 rerun once), which resolves or reopens the Issue itself. Before
// this change, needsResolution() didn't know about `handling`, so these issues sat in "requires your
// decision" and silently disabled Confirm & Continue (via hasUnansweredRequiredIssues) for something the
// backend never required an answer to. `autoCorrectedIds` (passed only from Step6, the Integration gate —
// every other step page omits it and is unaffected) carries the issue_ids this run will auto-correct.
import { CheckCircleIcon } from "./Icons";
import type { IssueBody } from "../types/workspace";

export type IssueResolutionStatus = "resolved" | "accepted_risk" | "dismissed";

export interface IssueResolutionState {
  status: IssueResolutionStatus | null;
  summary: string;
}

const UNRESOLVED_STATUSES = new Set(["open", "awaiting_user"]);

// Mirrors requireNoUnresolvedIssues()'s own filter exactly — an issue that's neither blocking nor
// requires_user_confirmation (or already resolved/accepted_risk/dismissed), OR one this run's correction
// pass will handle automatically (autoCorrectedIds — see WorkflowServiceImpl.java's correctionsNeeded(),
// which excludes exactly these from that same backend check), doesn't block the gate, so it's shown
// read-only below instead of demanding an answer.
export function needsResolution(issue: IssueBody, autoCorrectedIds?: ReadonlySet<string>): boolean {
  if (autoCorrectedIds?.has(issue.issue_id)) return false;
  return (issue.blocking || issue.requires_user_confirmation) && UNRESOLVED_STATUSES.has(issue.status);
}

// Builds the POST /decisions issue_resolutions array. Only includes issues the attorney actually answered —
// an unanswered required issue is left out, so the 409 (if it still happens) at least names exactly what's
// missing rather than this silently sending a bad summary.
export function buildIssueResolutions(
  issues: IssueBody[],
  resolutions: Record<string, IssueResolutionState>,
  autoCorrectedIds?: ReadonlySet<string>
): Array<{ issue_id: string; status: IssueResolutionStatus; summary: string }> {
  return issues
    .filter((i) => needsResolution(i, autoCorrectedIds))
    .map((issue) => {
      const r = resolutions[issue.issue_id];
      return r?.status && r.summary.trim() ? { issue_id: issue.issue_id, status: r.status, summary: r.summary.trim() } : null;
    })
    .filter((x): x is { issue_id: string; status: IssueResolutionStatus; summary: string } => x !== null);
}

// Confirmed from WorkflowServiceImpl.java's requireWellFormed(): a resolution with no status, or a blank
// summary, is rejected outright (400 "Each issue resolution needs issue_id, status and summary") — the
// summary can't be empty even for "dismiss, not a real problem". Use this to disable Confirm & Continue
// client-side instead of letting the attorney hit that 400 after already picking a status.
export function hasUnansweredRequiredIssues(
  issues: IssueBody[],
  resolutions: Record<string, IssueResolutionState>,
  autoCorrectedIds?: ReadonlySet<string>
): boolean {
  return issues.filter((i) => needsResolution(i, autoCorrectedIds)).some((issue) => {
    const r = resolutions[issue.issue_id];
    return !r?.status || !r.summary.trim();
  });
}

const SEVERITY_BG: Record<string, string> = { high: "var(--red-soft)", medium: "var(--amber-soft)", low: "var(--surface)" };
const SEVERITY_COLOR: Record<string, string> = { high: "var(--red)", medium: "var(--amber)", low: "var(--muted)" };

const STATUS_OPTIONS: Array<{ value: IssueResolutionStatus; label: string }> = [
  { value: "resolved", label: "Resolved" },
  { value: "accepted_risk", label: "Accept risk" },
  { value: "dismissed", label: "Dismiss — not a real problem" },
];

// Daai's feedback (2026-11-30): once picked, the status button should visibly turn green (etc.) rather than
// just getting a thin outline — "resolved" is the good/done outcome so it's green; "accepted_risk" is a
// conscious compromise so amber; "dismissed" is neutral gray.
const STATUS_SELECTED_STYLE: Record<IssueResolutionStatus, { bg: string; fg: string; border: string }> = {
  resolved: { bg: "#eafaf0", fg: "#15803d", border: "#15803d" },
  accepted_risk: { bg: "var(--amber-soft)", fg: "var(--amber)", border: "var(--amber)" },
  dismissed: { bg: "var(--surface)", fg: "var(--ink2)", border: "var(--rule)" },
};

export function IssueResolutionPanel({
  issues,
  resolutions,
  onChange,
  readonly,
  autoCorrectedIds,
}: {
  issues: IssueBody[];
  resolutions: Record<string, IssueResolutionState>;
  onChange: (issueId: string, patch: Partial<IssueResolutionState>) => void;
  readonly?: boolean;
  // Only Step6 (the Integration gate) passes this — see the 2026-12-06 file header note.
  autoCorrectedIds?: ReadonlySet<string>;
}) {
  if (issues.length === 0) return null;
  const toResolve = issues.filter((i) => needsResolution(i, autoCorrectedIds));
  const autoCorrecting = issues.filter((i) => autoCorrectedIds?.has(i.issue_id));
  const informational = issues.filter((i) => !needsResolution(i, autoCorrectedIds) && !autoCorrectedIds?.has(i.issue_id));

  return (
    <section style={{ border: "1px solid var(--rule)", borderRadius: 10, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
      {toResolve.length > 0 && (
        <>
          <p style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.4, margin: 0 }}>
            {toResolve.length} issue(s) require your decision before Confirm & Continue
          </p>
          {toResolve.map((issue) => {
            const r = resolutions[issue.issue_id] ?? { status: null, summary: "" };
            return (
              <div
                key={issue.issue_id}
                style={{ borderRadius: 8, padding: 10, background: SEVERITY_BG[issue.severity] ?? "var(--surface)" }}
              >
                <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <span
                    style={{
                      flexShrink: 0,
                      fontSize: 11,
                      fontWeight: 700,
                      padding: "2px 8px",
                      borderRadius: 999,
                      textTransform: "uppercase",
                      color: SEVERITY_COLOR[issue.severity] ?? "var(--muted)",
                      background: "#fff",
                    }}
                  >
                    {issue.severity}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{issue.title}</div>
                    <div style={{ fontSize: 12.5, color: "var(--ink2)", marginTop: 2 }}>{issue.description}</div>
                    {issue.recommendation && (
                      <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>→ {issue.recommendation}</div>
                    )}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
                  {STATUS_OPTIONS.map((opt) => {
                    const picked = r.status === opt.value;
                    const sel = STATUS_SELECTED_STYLE[opt.value];
                    return (
                      <button
                        key={opt.value}
                        onClick={() => !readonly && onChange(issue.issue_id, { status: opt.value })}
                        disabled={readonly}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          padding: "5px 11px",
                          borderRadius: 6,
                          border: `1px solid ${picked ? sel.border : "var(--rule)"}`,
                          background: picked ? sel.bg : "transparent",
                          color: picked ? sel.fg : "inherit",
                          fontWeight: picked ? 700 : 400,
                          fontSize: 12,
                          cursor: readonly ? "default" : "pointer",
                        }}
                      >
                        {picked && opt.value === "resolved" && <CheckCircleIcon size={13} />}
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <textarea
                  value={r.summary}
                  onChange={(e) => onChange(issue.issue_id, { summary: e.target.value })}
                  disabled={readonly}
                  placeholder="Required — what did you decide, and why? (even for 'dismiss': say why it isn't a real problem)"
                  rows={2}
                  style={{ width: "100%", marginTop: 8, fontSize: 12.5, border: "1px solid var(--rule)", borderRadius: 6, padding: 7, boxSizing: "border-box" }}
                />
              </div>
            );
          })}
        </>
      )}
      {autoCorrecting.length > 0 && (
        <div style={{ borderRadius: 8, padding: 10, background: "var(--surface)", border: "1px dashed var(--rule)" }}>
          <p style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.4, margin: "0 0 8px" }}>
            {autoCorrecting.length} issue(s) will be corrected automatically if you confirm
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {autoCorrecting.map((issue) => (
              <div key={issue.issue_id} style={{ fontSize: 12, color: "var(--ink2)" }}>
                <strong>{issue.title}</strong> — {issue.description}
                <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
                  → Confirming starts one automatic correction pass; if it's still found after the recheck, it
                  reopens here for you to decide.
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {informational.length > 0 && (
        <details>
          <summary style={{ fontSize: 11.5, color: "var(--muted)", cursor: "pointer" }}>
            {informational.length} other issue(s) (informational / already resolved)
          </summary>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
            {informational.map((issue) => (
              <div key={issue.issue_id} style={{ fontSize: 12, color: "var(--ink2)" }}>
                <strong>{issue.title}</strong> — {issue.description}
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
