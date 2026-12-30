// Shared "waiting for the current agent" screen — used after upload, and after every
// Confirm & Continue. Polls GET /v1/oa-workspaces/{id} until workspace_status flips to
// "waiting_for_user" (or the stage fails), then routes into the Step N screen.
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getCurrentStageRun, pollWorkspaceUntilWaiting, postDecision, STAGE_TO_ROUTE } from "../api/client";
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
  // Set only alongside a confirmed "stage failed" state, so the Retry button below only ever targets
  // a run we've actually confirmed is in the failed state — never shown for a plain network/fetch error.
  const [failedStageRunId, setFailedStageRunId] = useState<string | null>(null);
  // 2026-12-30 — backend README's "When a run fails" section, pulled verbatim, confirms the real
  // shape: workflow.failure.retryable says whether Retry is even worth offering (false means
  // something outside the run has to change first — a key, credits, a re-uploaded file — and
  // retrying fails the same way again), so this now gates the button on that instead of always
  // showing it. user_message is what the README says to show the user; it never names the model
  // provider or a key, unlike the StageRun.error/detail text this used to show.
  const [retryable, setRetryable] = useState(true);
  const [retrying, setRetrying] = useState(false);
  // Bumping this re-runs the effect below from scratch — the only way to restart pollWorkspaceUntilWaiting
  // after a retry without duplicating its whole setup here.
  const [retryNonce, setRetryNonce] = useState(0);
  const elapsed = useElapsedSeconds();

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    setError(null);
    setFailedStageRunId(null);
    setRetryable(true);

    pollWorkspaceUntilWaiting(workspaceId, {
      onTick: (ws) => !cancelled && setWorkspace(ws),
      // This is the actual fix for the zombie-poller bug (see client.ts's comment) — without this, leaving
      // this screen doesn't stop the 30s fetch loop, it just stops reacting to it.
      isCancelled: () => cancelled,
    })
      .then((ws) => {
        if (cancelled) return;
        if (ws.workflow.stage_status === "failed") {
          const currentRun = getCurrentStageRun(ws);
          const failure = ws.workflow.failure;
          // README: "workflow.failure is set only while stage_status is failed" — so this should
          // always be present here. Falling back to the old generic text only for the case where an
          // older/un-upgraded backend response genuinely omits it, rather than assuming it's always there.
          setError(
            failure?.user_message ?? "This stage failed. Ask the backend team to check the logs, or retry."
          );
          setRetryable(failure?.retryable ?? true);
          // 2026-12-25 — Daai noticed this message promised "or retry" with no actual button to do it.
          // DecisionRequest's confirmed "rerun" decision (types/workspace.ts, backed by
          // WorkflowServiceImpl.rerun() — confirmed in an earlier session to re-run the CURRENT stage
          // while it's FAILED or AWAITING_CONFIRMATION) is exactly this situation, so this wires a real
          // Retry button to it below instead of leaving the word as an empty promise — now shown only
          // when the backend itself says retrying is worth trying (see `retryable` above).
          setFailedStageRunId(currentRun?.id ?? null);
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
  }, [workspaceId, navigate, retryNonce]);

  async function handleRetry() {
    if (!workspaceId || !failedStageRunId) return;
    setRetrying(true);
    try {
      // decision_details' exact required shape for a "rerun" decision (if any) hasn't been re-confirmed
      // against live backend source this session — omitted here, same as "approve" already does at every
      // other gate when it isn't required. If the backend actually rejects a bare rerun, that surfaces as
      // the error below rather than this guessing a shape it hasn't seen.
      await postDecision(workspaceId, { stage_run_id: failedStageRunId, decision: "rerun" });
      setWorkspace(null);
      setRetryNonce((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRetrying(false);
    }
  }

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
        {failedStageRunId && retryable && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void handleRetry()}
            disabled={retrying}
            style={{ marginTop: 10 }}
          >
            {retrying ? "Retrying…" : "Retry this stage"}
          </button>
        )}
        {/* retryable: false per the backend README means rerunning unchanged will just fail the same
            way again until something outside the run changes (an expired key, exhausted quota, an
            unreadable file) — showing Retry there would be actively misleading, so this tells the
            user what the README says to say instead: it's on us (or needs a different file), not
            something clicking Retry again can fix. */}
        {failedStageRunId && !retryable && (
          <p style={{ color: "var(--faint)", fontSize: 12, marginTop: 10 }}>
            This needs attention from the team before it can be re-run — retrying now won't help.
          </p>
        )}
      </div>
    </div>
  );
}
