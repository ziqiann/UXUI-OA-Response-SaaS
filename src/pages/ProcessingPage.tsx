// Shared "waiting for the current agent" screen — used after upload, and after every
// Confirm & Continue. Polls GET /v1/oa-workspaces/{id} until workspace_status flips to
// "waiting_for_user" (or the stage fails), then routes into the Step N screen.
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getCurrentStageRun, pollWorkspaceUntilWaiting, STAGE_TO_ROUTE } from "../api/client";
import type { OaWorkspace } from "../types/workspace";

// Daai's feedback (2026-11-30): this screen can sit on "Processing…" for minutes (Agent 6 in particular —
// 4 real sub-calls in parallel plus the final summary) and, with nothing moving on screen, it's easy to
// worry it's actually frozen. Fix: an elapsed-time counter and a slow pulse, both driven by a local 1s
// interval — purely cosmetic, doesn't touch the real 30s poll in pollWorkspaceUntilWaiting below.
function useElapsedSeconds(): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return seconds;
}

function formatElapsed(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function ProcessingPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const navigate = useNavigate();
  const [workspace, setWorkspace] = useState<OaWorkspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const elapsed = useElapsedSeconds();

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;

    pollWorkspaceUntilWaiting(workspaceId, {
      onTick: (ws) => !cancelled && setWorkspace(ws),
      // This is the actual fix for the zombie-poller bug (see client.ts's comment) — without this, leaving
      // this screen doesn't stop the 30s fetch loop, it just stops reacting to it.
      isCancelled: () => cancelled,
    })
      .then((ws) => {
        if (cancelled) return;
        if (ws.workflow.stage_status === "failed") {
          const runError = getCurrentStageRun(ws)?.error;
          setError(runError?.message ?? "This stage failed. Ask the backend team to check the logs, or retry.");
          return;
        }
        console.log("[Processing] raw workflow (to confirm current_stage's real serialized value):", ws.workflow);
        console.log("[Processing] workspace_status:", ws.workspace_status);
        const route = STAGE_TO_ROUTE[ws.workflow.current_stage];
        if (!route) {
          // Several of STAGE_TO_ROUTE's keys were only "inferred", not yet confirmed against a live
          // response (see PipelineStage's comment in types/workspace.ts) — this is exactly that
          // confirmation moment. Surface the real value instead of routing to a broken "/undefined" URL.
          setError(
            `Unrecognized current_stage "${ws.workflow.current_stage}" — check the console's logged workflow object ` +
              `and update STAGE_TO_ROUTE in api/client.ts to match.`
          );
          return;
        }
        // "completed"/"submitted" (see WorkspaceStatus's comment) mean Agent 6 was already confirmed — there
        // is no next gate waiting for input, so land read-only on the last stage's screen (Step 6) instead of
        // the normal "go confirm this stage" navigation, which would be wrong once it's already done. The
        // extra done=1 (added 2026-12-06, Daai's request) lets Step6 tell "the round is actually finished"
        // apart from "the attorney just clicked a completed StepStepper item to look back" — both reach
        // Step6 with readonly=1, but only this one should show the "back to Cases" completion banner.
        const alreadyDone = ws.workspace_status === "completed" || ws.workspace_status === "submitted";
        navigate(`/workspaces/${workspaceId}/${route}${alreadyDone ? "?readonly=1&done=1" : ""}`);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));

    return () => {
      cancelled = true;
    };
  }, [workspaceId, navigate]);

  return (
    <div style={{ display: "grid", placeItems: "center", minHeight: "60vh", textAlign: "center" }}>
      <div>
        <div
          aria-hidden="true"
          style={{
            width: 34,
            height: 34,
            margin: "0 auto 14px",
            borderRadius: "50%",
            border: "3px solid var(--rule)",
            borderTopColor: "var(--blue)",
            animation: "claimshield-spin 1s linear infinite",
          }}
        />
        <style>{"@keyframes claimshield-spin { to { transform: rotate(360deg); } }"}</style>
        <h2>Processing…</h2>
        <p style={{ color: "var(--muted)" }}>
          {(workspace && getCurrentStageRun(workspace)?.display_summary) ??
            "The agent is reading the uploaded files. This can take a few minutes."}
        </p>
        {/* This page polls the backend every 30s (pollWorkspaceUntilWaiting) — this counter is just visible
            proof it's still alive in between polls, not stuck. A multi-minute wait here is normal, especially
            for Agent 6 (several sub-calls run in parallel, then one final summary call). */}
        <p style={{ color: "var(--faint)", fontSize: 12 }}>Still working… {formatElapsed(elapsed)} elapsed</p>
        {error && <p style={{ color: "var(--red)" }}>{error}</p>}
      </div>
    </div>
  );
}
