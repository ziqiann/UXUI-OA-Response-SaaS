// Shared "waiting for the current agent" screen — used after upload, and after every
// Confirm & Continue. Polls GET /v1/oa-workspaces/{id} until workspace_status flips to
// "waiting_for_user" (or the stage fails), then routes into the Step N screen.
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getCurrentStageRun, pollWorkspaceUntilWaiting } from "../api/client";
import type { OaWorkspace } from "../types/workspace";

// Real confirmed value: "parsing" (lowercase). The rest are inferred by the same naming
// convention and NOT yet observed for real — if routing breaks again on Step 2+, this map is the
// first place to check: log workspace.workflow.current_stage and compare against what's here.
const STAGE_TO_ROUTE: Record<OaWorkspace["workflow"]["current_stage"], string> = {
  parsing: "step1",
  fact_verification: "step2",
  strategy: "step3",
  amendment: "step4",
  three_step_test: "step5",
  compliance: "step6",
};

export function ProcessingPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const navigate = useNavigate();
  const [workspace, setWorkspace] = useState<OaWorkspace | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;

    pollWorkspaceUntilWaiting(workspaceId, { onTick: (ws) => !cancelled && setWorkspace(ws) })
      .then((ws) => {
        if (cancelled) return;
        if (ws.workflow.stage_status === "failed") {
          const runError = getCurrentStageRun(ws)?.error;
          setError(runError?.message ?? "This stage failed. Ask the backend team to check the logs, or retry.");
          return;
        }
        navigate(`/workspaces/${workspaceId}/${STAGE_TO_ROUTE[ws.workflow.current_stage]}`);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));

    return () => {
      cancelled = true;
    };
  }, [workspaceId, navigate]);

  return (
    <div style={{ display: "grid", placeItems: "center", minHeight: "60vh", textAlign: "center" }}>
      <div>
        <h2>Processing…</h2>
        <p style={{ color: "var(--muted)" }}>
          {(workspace && getCurrentStageRun(workspace)?.display_summary) ??
            "The agent is reading the uploaded files. This can take a few minutes."}
        </p>
        {error && <p style={{ color: "var(--red)" }}>{error}</p>}
      </div>
    </div>
  );
}
