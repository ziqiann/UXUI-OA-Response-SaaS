// Shared "waiting for the current agent" screen — used after upload, and after every
// Confirm & Continue. Polls GET /v1/oa-workspaces/{id} until workspace_status flips to
// "waiting_for_user" (or the stage fails), then routes into the Step N screen.
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { pollWorkspaceUntilWaiting } from "../api/client";
import type { OaWorkspace } from "../types/workspace";

const STAGE_TO_ROUTE: Record<OaWorkspace["workflow"]["current_stage"], string> = {
  PARSING: "step1",
  FACT_VERIFICATION: "step2",
  STRATEGY: "step3",
  AMENDMENT: "step4",
  THREE_STEP_TEST: "step5",
  COMPLIANCE: "step6",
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
          setError(ws.error?.message ?? "This stage failed. Ask the backend team to check the logs, or retry.");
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
          {workspace?.display_summary ?? "The agent is reading the uploaded files. This can take a few minutes."}
        </p>
        {error && <p style={{ color: "var(--red)" }}>{error}</p>}
      </div>
    </div>
  );
}
