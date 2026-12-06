// Shown at the top of a step page when it's reached via "Previous Step" (i.e. ?readonly=1) instead of
// being the workspace's actual current stage. See client.ts's getStageRunByStage comment: the real
// /decisions endpoint rejects a decision for any stage_run_id other than the workspace's current one
// (WorkflowServiceImpl.decide(), confirmed 2026-11-13), so going back to edit and resubmit an earlier,
// already-confirmed step isn't something the backend supports yet — this is read-only viewing only, with a
// link back to whatever stage the workspace is actually on.
import { useParams } from "react-router-dom";
import { STAGE_TO_ROUTE } from "../api/client";
import type { OaWorkspace } from "../types/workspace";
import { useGuardedNavigate } from "../contexts/UnsavedChangesContext";

export function ReadOnlyBanner({ workspace }: { workspace: OaWorkspace }) {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const navigate = useGuardedNavigate();
  const currentRoute = STAGE_TO_ROUTE[workspace.workflow.current_stage];
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "10px 16px",
        background: "var(--amber-soft)",
        border: "1px solid var(--amber)",
        borderRadius: 8,
        marginBottom: 16,
        fontSize: 13,
      }}
    >
      <span>
        Read-only — viewing a previous step. Editing and resubmitting an already-confirmed step isn't supported by the
        backend yet.
      </span>
      <button
        type="button"
        onClick={() => navigate(`/workspaces/${workspaceId}/${currentRoute}`)}
        style={{
          fontWeight: 600,
          whiteSpace: "nowrap",
          marginLeft: 16,
          background: "none",
          border: "none",
          padding: 0,
          color: "var(--blue)",
          cursor: "pointer",
          font: "inherit",
        }}
      >
        Back to current step →
      </button>
    </div>
  );
}
