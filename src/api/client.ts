// Real api-gateway client. Routes confirmed against the backend repo's
// api-gateway/src/main/java/.../config/GatewayRoutesConfig.java — every path here is one the
// gateway actually proxies; anything not listed there (e.g. a bare GET /v1/files) 404s.
import type {
  CreateFileRequest,
  CreateFileResponse,
  CreateApplicationCaseRequest,
  ApplicationCase,
  CreateOaWorkspaceRequest,
  OaWorkspace,
  StageRun,
  DecisionRequest,
} from "../types/workspace";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";
const USE_MOCK = import.meta.env.VITE_USE_MOCK_API === "true";

// Dev-only: a bearer token minted with the backend's scripts/mint-dev-jwt.sh, pasted into
// .env.local (gitignored). Tokens expire after ~8h — re-mint when you start seeing 401s.
// This is NOT how the shipped product will authenticate; there is no real login endpoint in the
// backend yet (see README's ## Deploying section: "api-gateway/scripts/mint-dev-jwt.sh ... must be
// replaced by a real identity provider before onboarding customers"). Swap this for a real
// session/token store once that exists.
const DEV_BEARER_TOKEN = import.meta.env.VITE_DEV_BEARER_TOKEN ?? "";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(DEV_BEARER_TOKEN ? { Authorization: `Bearer ${DEV_BEARER_TOKEN}` } : {}),
      ...init.headers,
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`${init.method ?? "GET"} ${path} failed: ${response.status} ${response.statusText} ${body}`);
  }

  // 204 / empty-body responses (e.g. some decisions calls) — guard against JSON parse on empty text
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

// --- Step 0: file upload (3-step, confirmed against the real gateway) ---------
// 1. POST /v1/files -> { file_id, upload_url, upload_headers }
// 2. PUT the raw file bytes to upload_url, with upload_headers attached
// 3. POST /v1/files/{id}/complete -> ingest validates content + marks RECEIVED
export async function createFile(req: CreateFileRequest): Promise<CreateFileResponse> {
  return request<CreateFileResponse>("/v1/files", {
    method: "POST",
    body: JSON.stringify(req),
  });
}

export async function uploadFileBytes(uploadUrl: string, headers: Record<string, string>, file: File): Promise<void> {
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers,
    body: file,
  });
  if (!response.ok) {
    throw new Error(`File upload PUT failed: ${response.status} ${response.statusText}`);
  }
}

export async function completeFile(fileId: string): Promise<void> {
  await request<void>(`/v1/files/${fileId}/complete`, { method: "POST" });
}

// Convenience wrapper combining all 3 steps for one browser File object.
export async function uploadFile(file: File): Promise<string> {
  const { file_id, upload } = await createFile({
    filename: file.name,
    content_type: file.type as CreateFileRequest["content_type"],
    size_bytes: file.size,
  });
  // upload.expires_at is ~15 minutes out — fine for an immediate upload right after createFile,
  // but don't cache/reuse a signed URL across a later retry; always re-call createFile first.
  await uploadFileBytes(upload.url, upload.headers, file);
  await completeFile(file_id);
  return file_id;
}

// --- Case + workspace lifecycle -------------------------------------------------
export async function createApplicationCase(req: CreateApplicationCaseRequest): Promise<ApplicationCase> {
  return request<ApplicationCase>("/v1/application-cases", {
    method: "POST",
    body: JSON.stringify(req),
  });
}

export async function createOaWorkspace(
  applicationCaseId: string,
  req: CreateOaWorkspaceRequest
): Promise<OaWorkspace> {
  return request<OaWorkspace>(`/v1/application-cases/${applicationCaseId}/oa-workspaces`, {
    method: "POST",
    body: JSON.stringify(req),
  });
}

export async function getWorkspace(workspaceId: string): Promise<OaWorkspace> {
  return request<OaWorkspace>(`/v1/oa-workspaces/${workspaceId}`);
}

// display_summary, user_confirmation and agent_specific_output all live on the stage run, not on
// the workspace object directly (confirmed 2026-11-08 — reading workspace.display_summary returned
// undefined and broke routing). Use this instead of reaching into workspace.stage_runs by hand.
export function getCurrentStageRun(workspace: OaWorkspace): StageRun | undefined {
  return workspace.stage_runs.find((run) => run.id === workspace.workflow.current_run_id);
}

// GET .../objects exists per the README but its response shape hasn't been captured from a real
// call yet — the confirmation checklist's target_object_ids (e.g. "DOC_OA01_NOTICE_BODY") don't
// appear anywhere in agent_specific_output, so resolving them to full content likely needs this
// endpoint. Call it and log the raw response before trusting any shape here.
export async function getWorkspaceObjectsRaw(workspaceId: string): Promise<unknown> {
  return request<unknown>(`/v1/oa-workspaces/${workspaceId}/objects?status=proposed`);
}

// Builds the analysis-unit id the backend assigns, per ObjectBuilder.java's buildAnalysisUnits():
// "AU_{round}_ROUTE{2-digit route order}_CLAIM{2-digit claim number}", e.g. "AU_OA01_ROUTE01_CLAIM01".
// Confirmed from the backend source, NOT yet confirmed as the literal key inside
// agent_specific_output.sections — log sections once for real and compare before trusting this.
export function analysisUnitId(oaRound: number, routeOrder: number, claimNumber: number): string {
  return `AU_OA%02d_ROUTE%02d_CLAIM%02d`
    .replace("%02d", String(oaRound).padStart(2, "0"))
    .replace("%02d", String(routeOrder).padStart(2, "0"))
    .replace("%02d", String(claimNumber).padStart(2, "0"));
}

export async function postDecision(workspaceId: string, decision: DecisionRequest): Promise<OaWorkspace> {
  return request<OaWorkspace>(`/v1/oa-workspaces/${workspaceId}/decisions`, {
    method: "POST",
    body: JSON.stringify(decision),
  });
}

// --- Polling helper ---------------------------------------------------------
// The backend has no webhook/SSE for workspace status (unlike file uploads, which do have
// /v1/files/{id}/stream via the gateway's event-stream route) — poll on an interval instead.
// 30s matches what we saw in practice: Agent 1 took ~4 minutes end to end on 4 real files.
export function pollWorkspaceUntilWaiting(
  workspaceId: string,
  { intervalMs = 30_000, onTick }: { intervalMs?: number; onTick?: (ws: OaWorkspace) => void } = {}
): Promise<OaWorkspace> {
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const ws = await getWorkspace(workspaceId);
        onTick?.(ws);
        if (ws.workspace_status === "waiting_for_user" || ws.workflow.stage_status === "failed") {
          // workspace_status is the field actually confirmed to flip to "waiting_for_user" in
          // practice; stage_status "failed" is kept as a belt-and-braces check.
          resolve(ws);
          return;
        }
        setTimeout(tick, intervalMs);
      } catch (err) {
        reject(err);
      }
    };
    tick();
  });
}

export const mockMode = USE_MOCK;
