// Real data source: GET /v1/application-cases/{id} per case — there is still no "list all my cases"
// endpoint confirmed in the gateway routes (re-checked 2026-12-06 against the backend's current pull,
// 01582c4: ApplicationCaseController.java only has POST / GET-by-id / POST .../oa-workspaces, same set as
// before). The Figma design assumes a list view, so this still can't be the real thing until backend adds
// one — flagged again, not guessed around.
//
// 2026-12-06 — Daai asked for this page to feel less like a placeholder ("最好是可以明显一点，居中") and for
// finished cases to be easy to get back to ("记录下已经上传和处理过的case"). What changed:
//   - A centered hero in place of the old top-left h1 + plain button, modeled on the empty-state pattern
//     other "create new X" screens use (icon, one-line explanation, one prominent primary action) rather
//     than a bare unstyled <button>.
//   - A "Recent cases" list below it, sourced from caseHistory.ts — a LOCAL, per-browser history (see that
//     file's own header comment for exactly why this isn't a real case directory), recorded as
//     AppHeader/UploadFilesPage visit workspace pages. Each entry links to /processing, which already knows
//     how to route to wherever that workspace actually stands (mid-pipeline, or read-only on the final step
//     if it's done) — this page never guesses that routing itself.
//   - This is NOT the real "pick any of my cases" list the Figma design and backend-confirmed endpoint will
//     eventually provide — it only ever shows what THIS browser has opened. Labeled as such in the UI
//     ("Recently opened on this device") so it's never mistaken for the real thing.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Pill } from "../components/Pill";
import { DescriptionIcon } from "../components/Icons";
import { PIPELINE_STEPS } from "../components/StepStepper";
import { STAGE_TO_ROUTE } from "../api/client";
import { listCaseHistory, removeCaseHistory, type CaseHistoryEntry } from "../lib/caseHistory";

function stageLabel(currentStage: string): string {
  if (currentStage === "upload") return "Upload Files";
  const route = (STAGE_TO_ROUTE as Record<string, string>)[currentStage];
  return PIPELINE_STEPS.find((s) => s.route === route)?.label ?? currentStage;
}

function statusPill(status: string): { label: string; tone: "blue" | "amber" | "green" | "muted" } {
  switch (status) {
    case "in_progress":
      return { label: "Agent running", tone: "blue" };
    case "waiting_for_user":
      return { label: "Needs your review", tone: "amber" };
    case "completed":
      return { label: "Complete", tone: "green" };
    case "submitted":
      return { label: "Submitted", tone: "green" };
    default:
      return { label: status, tone: "muted" };
  }
}

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function CaseManagementPage() {
  const navigate = useNavigate();
  // listCaseHistory() reads synchronously (localStorage) — a lazy initializer avoids an unnecessary extra
  // render that a useEffect + setState would cause here.
  const [history, setHistory] = useState<CaseHistoryEntry[]>(() => listCaseHistory());

  function handleRemove(workspaceId: string) {
    removeCaseHistory(workspaceId);
    setHistory(listCaseHistory());
  }

  return (
    <div style={{ padding: 32, maxWidth: 820, margin: "0 auto" }}>
      <div
        className="ui-card"
        style={{
          textAlign: "center",
          padding: "48px 32px",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 10,
        }}
      >
        <span className="ui-icon-badge ui-icon-badge-blue" style={{ width: 44, height: 44 }}>
          <DescriptionIcon size={22} />
        </span>
        <h1 style={{ fontSize: 22, margin: "4px 0 0" }}>Cases</h1>
        <p style={{ color: "var(--muted)", margin: 0, maxWidth: 440 }}>
          Upload an Office Action and its application to start a new response, or continue one you already
          started below.
        </p>
        <button
          className="btn btn-primary"
          onClick={() => navigate("/cases/new/upload")}
          style={{ marginTop: 10, padding: "10px 22px", fontSize: 14 }}
        >
          + New Case
        </button>
      </div>

      <div style={{ marginTop: 32 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 4 }}>
          <h2 style={{ fontSize: 14, margin: 0 }}>Recent cases</h2>
          <span style={{ fontSize: 11.5, color: "var(--faint)" }}>Recently opened on this device</span>
        </div>

        {history.length === 0 ? (
          <p style={{ color: "var(--faint)", fontSize: 13 }}>Nothing opened yet — start a new case above.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
            {history.map((entry) => {
              const status = statusPill(entry.workspaceStatus);
              return (
                <div
                  key={entry.workspaceId}
                  className="ui-card"
                  style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 18px" }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {entry.inventionTitle || "(untitled application)"}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--faint)", fontFamily: "var(--mono)", marginTop: 2 }}>
                      {entry.applicationNumber || "No application number noted"}
                    </div>
                  </div>
                  <Pill tone="muted">{stageLabel(entry.currentStage)}</Pill>
                  <Pill tone={status.tone} dot>
                    {status.label}
                  </Pill>
                  <span style={{ fontSize: 11.5, color: "var(--faint)", whiteSpace: "nowrap" }}>{relativeTime(entry.updatedAt)}</span>
                  <button className="btn btn-secondary btn-sm" onClick={() => navigate(`/workspaces/${entry.workspaceId}/processing`)}>
                    Continue
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleRemove(entry.workspaceId)}
                    title="Remove from this list (does not delete the case itself)"
                    aria-label="Remove from recent cases"
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
