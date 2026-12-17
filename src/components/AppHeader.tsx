// Persistent top bar, added 2026-12-06 per Daai's UX review request: previously there was no way back to
// the case list from inside a workspace (StepStepper only lets you jump between THIS workspace's own
// steps) and no page past Upload Files ever showed which case/application you were even looking at. Shown
// on every route via AppLayout except Sign In (see App.tsx).
//
// invention_title / application_number_display: confirmed real fields (types/workspace.ts,
// ParsingSegmentation.application), but they only ever live inside the "parsing" stage run's own
// agent_specific_output.segmentation — there is no separate, always-available "case summary" endpoint
// (ApplicationCase itself is still just { application_case_id }, per that type's own comment). stage_runs
// keeps every attempt of every stage, oldest first (OaWorkspace's comment), so the parsing run is still
// there to read from at Step4/5/6 just as it is at Step1 — getStageRunByStage(ws, "parsing") is the same
// confirmed lookup Step2/Step3 already use for the same reason.
import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { getStageRunByStage, getWorkspace } from "../api/client";
import { useGuardedNavigate } from "../contexts/UnsavedChangesContext";
import { useTheme, type ThemePreference } from "../hooks/useTheme";
import { recordCaseHistory } from "../lib/caseHistory";
import { useAuth } from "../contexts/AuthContext";
import { LogoutIcon } from "./Icons";

interface CaseIdentity {
  inventionTitle: string;
  applicationNumber: string;
}

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: "system", label: "Auto" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function AppHeader() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const navigate = useGuardedNavigate();
  const plainNavigate = useNavigate();
  const [theme, setTheme] = useTheme();
  const [identity, setIdentity] = useState<CaseIdentity | null>(null);
  const { user, signOut } = useAuth();

  async function handleSignOut() {
    await signOut();
    // Plain navigate, not useGuardedNavigate — signing out should never be blocked by an
    // unsaved-changes prompt the way in-app navigation is; the session is already gone.
    plainNavigate("/sign-in", { replace: true });
  }

  useEffect(() => {
    setIdentity(null);
    if (!workspaceId) return;
    let cancelled = false;
    getWorkspace(workspaceId)
      .then((ws) => {
        // 2026-12-06 — Daai saw the Cases page keep showing "Agent running" for a workspace that had
        // already reached its next gate. Cause: recordCaseHistory used to sit behind this same `cancelled`
        // guard as setIdentity below — fine for setIdentity (a React state update on an unmounted component
        // would warn/do nothing useful), but wrong for recordCaseHistory, which only ever writes to
        // localStorage and has no React lifecycle to respect. A fast navigation away from this page (e.g.
        // clicking "back to Cases" right after a page load, before this fetch resolved) set `cancelled` and
        // silently skipped the record entirely — leaving the Cases list showing whatever stale status was
        // last actually recorded (e.g. "in_progress" from mid-processing), not the fresh one this exact
        // visit just fetched. recordCaseHistory now runs unconditionally; only setIdentity stays guarded.
        const app = getStageRunByStage(ws, "parsing")?.agent_specific_output as
          | { segmentation?: { application?: { invention_title?: string; application_number_display?: string } } }
          | undefined;
        const application = app?.segmentation?.application;
        const inventionTitle = application?.invention_title ?? "";
        const applicationNumber = application?.application_number_display ?? "";
        if (!cancelled && (inventionTitle || applicationNumber)) {
          setIdentity({ inventionTitle, applicationNumber });
        }
        // Every visit to a workspace page re-records it (see caseHistory.ts's header comment for why this
        // is a local history, not a real case directory) — keeps the Cases page's "Recent cases" list
        // current with whatever stage/status this workspace is actually at now, not just a stale snapshot
        // from when it was first created.
        recordCaseHistory({
          workspaceId,
          applicationCaseId: ws.application_case_id,
          inventionTitle,
          applicationNumber,
          currentStage: ws.workflow.current_stage,
          workspaceStatus: ws.workspace_status,
        });
      })
      // Identity is a nice-to-have label, not a requirement for the page to work — a failed/ongoing fetch
      // just means the header shows no subtitle yet, never an error of its own.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  return (
    <header
      style={{
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "10px 24px",
        borderBottom: "1px solid var(--rule)",
        background: "var(--card)",
        position: "sticky",
        top: 0,
        zIndex: 100,
      }}
    >
      <button
        type="button"
        onClick={() => navigate("/cases")}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          background: "none",
          border: "none",
          cursor: "pointer",
          padding: 0,
          color: "var(--ink)",
          font: "inherit",
        }}
        title="Back to Cases"
      >
        <span style={{ fontWeight: 700, fontSize: 15 }}>ClaimShield</span>
      </button>

      {identity && (
        <div style={{ minWidth: 0, borderLeft: "1px solid var(--rule)", paddingLeft: 16, flex: 1 }}>
          <div
            style={{
              fontSize: 13,
              fontWeight: 600,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={identity.inventionTitle}
          >
            {identity.inventionTitle || "(untitled application)"}
          </div>
          {identity.applicationNumber && (
            <div style={{ fontSize: 11, color: "var(--faint)", fontFamily: "var(--mono)" }}>{identity.applicationNumber}</div>
          )}
        </div>
      )}
      {!identity && <div style={{ flex: 1 }} />}

      <div className="segmented" style={{ flexShrink: 0 }}>
        {THEME_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className="segmented__option"
            aria-pressed={theme === opt.value}
            onClick={() => setTheme(opt.value)}
            title={`Theme: ${opt.label}`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {user?.email && (
        <span style={{ fontSize: 12, color: "var(--faint)", flexShrink: 0 }} title={user.email}>
          {user.email}
        </span>
      )}
      <button
        type="button"
        onClick={() => void handleSignOut()}
        title="Sign out"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          background: "none",
          border: "1px solid var(--rule)",
          borderRadius: 8,
          padding: "6px 10px",
          cursor: "pointer",
          color: "var(--ink2)",
          font: "inherit",
          fontSize: 12,
          flexShrink: 0,
        }}
      >
        <LogoutIcon size={14} />
        Sign out
      </button>
    </header>
  );
}
