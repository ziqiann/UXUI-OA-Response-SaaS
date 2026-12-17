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
  OaObject,
  OaObjectType,
  OaObjectStatus,
} from "../types/workspace";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";
const USE_MOCK = import.meta.env.VITE_USE_MOCK_API === "true";

// Real auth, replacing the old DEV_BEARER_TOKEN/mint-dev-jwt.sh placeholder (2026-12-17). Per the
// backend README's "Signing in" section: there is no login endpoint on the gateway — every call
// carries the signed-in user's Identity Platform ID token as a Bearer token, which the gateway
// verifies itself against Google's public keys. auth.currentUser.getIdToken() both returns the
// cached token and silently refreshes it first if it's close to expiring (confirmed from the
// README's own code example), so this always hands back a current, valid token for whoever is
// signed in right now — or null if nobody is (never throws for "not signed in").
import { auth } from "../firebase";

async function getAuthToken(): Promise<string | null> {
  return auth.currentUser ? auth.currentUser.getIdToken() : null;
}

// Carries the HTTP status so callers (RequireAuth, ProcessingPage, etc.) can tell apart the two
// auth failure modes the README calls out: "401 = no valid token (sign in again); 403 = no tenant."
// A plain Error lost this distinction — every failed call looked the same regardless of cause.
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAuthToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new ApiError(
      response.status,
      `${init.method ?? "GET"} ${path} failed: ${response.status} ${response.statusText} ${body}`
    );
  }

  // 204 / empty-body responses (e.g. some decisions calls) — guard against JSON parse on empty text
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

// GET /v1/me — confirmed from the README's code example: "{"user_id": "...", "tenant_id": "...",
// "roles": ["USER"]}". tenant_id is null for a signed-in user nobody has assigned to a tenant yet
// (every other route 403s for them) — this is what RequireAuth checks to show the "pending approval"
// screen instead of letting the app 403-loop on every real call.
export interface MeResponse {
  user_id: string;
  tenant_id: string | null;
  roles: string[];
}

export async function getMe(): Promise<MeResponse> {
  return request<MeResponse>("/v1/me");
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

// Typed version, used from Step3 onward (strategy_result, issue, ...) — confirmed route/params from
// OaWorkspaceController.java's objects() (object_type and status are both optional query params, matched
// case-insensitively against the real enum names). Filter client-side by stage_run_id when you need a
// specific run's objects (e.g. a past, read-only stage) rather than whatever is currently "proposed".
export async function getWorkspaceObjects<TBody = unknown>(
  workspaceId: string,
  params: { objectType?: OaObjectType; status?: OaObjectStatus } = {}
): Promise<OaObject<TBody>[]> {
  const query = new URLSearchParams();
  if (params.objectType) query.set("object_type", params.objectType);
  if (params.status) query.set("status", params.status);
  const qs = query.toString();
  return request<OaObject<TBody>[]>(`/v1/oa-workspaces/${workspaceId}/objects${qs ? `?${qs}` : ""}`);
}

// Real bug found 2026-11-30 (Daai's console dump on Step6, from a workspace where a stage's object had been
// corrected after its first proposal): getWorkspaceObjects with no status filter returns EVERY stored VERSION
// of every object — e.g. two rows for the same document (an older "superseded" one and the current one) and
// two rows for the same Issue object_id. A plain `.find()`/`.filter()` keyed only on stage_run_id can silently
// grab the stale, already-superseded version if it happens to sit earlier in the array — that's exactly why
// Step6's Formal checks card showed article_26_4_check as "Pass" (read from the old, superseded document)
// while the Issue panel still showed the real, un-superseded issue that check's "warning" had raised.
// ObjectStatus.java (confirmed from source): PROPOSED and VALID are the two "live" states (awaiting
// confirmation / confirmed); REJECTED, SUPERSEDED and RETIRED are all dead history. This keeps only the live
// rows for a given predicate (normally `o.stage_run_id === stageRun.id`, same as every page already filters
// by), then the highest `version` among those — use it in place of a raw `.find()`/`.filter()` wherever a page
// reads one specific object (or a specific run's objects) out of a getWorkspaceObjects() result, so an older
// corrected-over version can never shadow the current one.
// Bug found 2026-11-30, same day as the fix above: OaObjectStatus's type is declared uppercase
// ("PROPOSED"/"VALID"/...) but the real serialized values on the wire are lowercase ("proposed"/"valid"/...,
// confirmed straight from Daai's console dump) — comparing against the uppercase set here matched nothing at
// all, so EVERY object got filtered out and Step6 (and every other step) got stuck on "Loading…" forever.
// Normalize to uppercase before comparing, same as OaWorkspaceController.java's own parse() does server-side.
const LIVE_STATUSES = new Set(["PROPOSED", "VALID"]);
const isLive = (status: OaObjectStatus) => LIVE_STATUSES.has(String(status).toUpperCase());

export function latestLiveObject<TBody>(
  objs: OaObject<TBody>[],
  predicate: (o: OaObject<TBody>) => boolean
): OaObject<TBody> | undefined {
  return objs
    .filter((o) => predicate(o) && isLive(o.status))
    .reduce<OaObject<TBody> | undefined>((best, o) => (!best || o.version > best.version ? o : best), undefined);
}

export function latestLiveObjects<TBody>(
  objs: OaObject<TBody>[],
  predicate: (o: OaObject<TBody>) => boolean
): OaObject<TBody>[] {
  const live = objs.filter((o) => predicate(o) && isLive(o.status));
  const byObjectId = new Map<string, OaObject<TBody>>();
  for (const o of live) {
    const current = byObjectId.get(o.object_id);
    if (!current || o.version > current.version) byObjectId.set(o.object_id, o);
  }
  return [...byObjectId.values()];
}

// Real confirmed value: "parsing" (lowercase). The rest are inferred by the same naming convention and NOT
// yet observed for real — if routing breaks again on Step 2+, this map is the first place to check: log
// workspace.workflow.current_stage and compare against what's here. Shared by ProcessingPage (forward
// routing) and every step page's "Previous Step" read-only navigation.
export const STAGE_TO_ROUTE: Record<OaWorkspace["workflow"]["current_stage"], string> = {
  parsing: "step1",
  fact_verification: "step2",
  strategy: "step3",
  modification: "step4", // confirmed 2026-11-25 — NOT "amendment" (see PipelineStage's comment)
  debate: "step5", // confirmed 2026-11-25 from WorkflowStage.java directly — NOT "three_step_test"
  integration: "step6", // confirmed 2026-11-25 from WorkflowStage.java directly — NOT "compliance"
};

// Finds a past stage's run (e.g. the "parsing" run, to pull its cited-evidence list for a later step's
// UI) — the LAST attempt of that stage, since a stage can be rerun more than once.
export function getStageRunByStage(workspace: OaWorkspace, stage: StageRun["stage"]): StageRun | undefined {
  const runs = workspace.stage_runs.filter((r) => r.stage === stage);
  return runs[runs.length - 1];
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

// Builds a claim feature's id the way Features.java's split() does: "MF_{version}_C{claim number}_{3-digit
// order, 1-based}", e.g. "MF_ORIG_C1_001". "ORIG" is confirmed for the original claim set (Labels.claimVersion
// on claim_set_id "CLAIMSET_ORIGINAL") -- every claim we deal with before Step 4 (Amend Claims) is original,
// so this is hardcoded for now; revisit once a later claim set version shows up.
export function claimFeatureId(claimNumber: number, orderOneBased: number): string {
  return `MF_ORIG_C${claimNumber}_${String(orderOneBased).padStart(3, "0")}`;
}

// Builds a description-candidate's id the way Features.java's pick() does: "MF_{version}_SPEC_P{paragraph
// number}_{2-digit count, 1-based per distinct paragraph}", e.g. "MF_ORIG_SPEC_P0036_01". Call this in array
// order over candidates.candidates[] — the counter is per paragraph_number, in the order picks appear.
export function candidateFeatureIds(paragraphNumbers: string[]): string[] {
  const perParagraph = new Map<string, number>();
  return paragraphNumbers.map((raw) => {
    const printed = raw.replace(/[[\]【】\s]/g, "");
    const n = (perParagraph.get(printed) ?? 0) + 1;
    perParagraph.set(printed, n);
    return `MF_ORIG_SPEC_P${printed}_${String(n).padStart(2, "0")}`;
  });
}

// GET /v1/oa-workspaces/{id}/exports/{file} — confirmed from OaWorkspaceController.java's export()
// (gateway-proxied per GatewayRoutesConfig.java) and ResponseExports.java (read in full): works without any
// GCS config ("Without a PdfStore, as locally, nothing is stored" — render() still runs live either way,
// only the end-of-round archive-for-later-download step is skipped). The endpoint needs the same bearer
// auth as every other call here and returns raw bytes, not JSON — request<T>() can't be reused (it always
// does response.text()/JSON.parse), so this fetches directly and hands back a Blob for the caller to
// open/download via an object URL (a plain <a href> can't attach the Authorization header).
//
// 2026-12-06 — backend pulled to 01582c4: ResponseExports.FILES now also lists statement.docx/
// claims-marked.docx/claims-clean.docx (same content as the matching .pdf), so this is no longer PDF-only.
// Renamed from fetchExportPdf; both call sites (Step4/Step6) updated to match.
export type ExportFile =
  | "statement.pdf" | "claims-marked.pdf" | "claims-clean.pdf"
  | "statement.docx" | "claims-marked.docx" | "claims-clean.docx";

export async function fetchExport(workspaceId: string, file: ExportFile): Promise<Blob> {
  const token = await getAuthToken();
  const response = await fetch(`${API_BASE_URL}/v1/oa-workspaces/${workspaceId}/exports/${file}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new ApiError(response.status, `GET exports/${file} failed: ${response.status} ${response.statusText} ${body}`);
  }
  return response.blob();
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
//
// FIXED a real bug 2026-11-30 (found from Daai's Network tab screenshot: 20 near-simultaneous duplicate
// GET /v1/oa-workspaces/{id} requests, ~27MB combined): ProcessingPage's `cancelled` flag only ever gated
// its OWN onTick/.then/.catch callbacks — it never reached into this function, so the `setTimeout(tick, ...)`
// chain below kept running forever in the background even after the component unmounted (i.e. every time
// the attorney left a Processing screen — which happens once per Confirm & Continue, so once per step).
// After 5-6 steps in one sitting, that's 5-6 (or more, after a page reload) immortal zombie pollers all
// hitting the backend every 30s independently, forever — eventually enough of them land in the same instant
// to produce a visible burst, and all of them keep fetching the FULL workspace object (which only grows:
// every stage's agent_specific_output stays in stage_runs[]), which is exactly why the payload was so large.
// Fix: thread an isCancelled() check through the recursive tick() itself, not just through the one-shot
// callbacks, so the loop actually stops for good once the caller says to.
export function pollWorkspaceUntilWaiting(
  workspaceId: string,
  {
    intervalMs = 30_000,
    onTick,
    isCancelled,
  }: { intervalMs?: number; onTick?: (ws: OaWorkspace) => void; isCancelled?: () => boolean } = {}
): Promise<OaWorkspace> {
  return new Promise((resolve, reject) => {
    const tick = async () => {
      if (isCancelled?.()) return; // the caller stopped caring — let this loop die quietly, not forever
      try {
        const ws = await getWorkspace(workspaceId);
        if (isCancelled?.()) return;
        onTick?.(ws);
        // Confirmed 2026-11-30 (see WorkspaceStatus's comment in types/workspace.ts): "completed"/"submitted"
        // are real terminal states, not just "waiting_for_user" — missing these meant a finished workspace
        // polled forever and ProcessingPage never routed anywhere once Agent 6 was confirmed.
        if (
          ws.workspace_status === "waiting_for_user" ||
          ws.workspace_status === "completed" ||
          ws.workspace_status === "submitted" ||
          ws.workflow.stage_status === "failed"
        ) {
          resolve(ws);
          return;
        }
        setTimeout(tick, intervalMs);
      } catch (err) {
        if (!isCancelled?.()) reject(err);
      }
    };
    tick();
  });
}

export const mockMode = USE_MOCK;
