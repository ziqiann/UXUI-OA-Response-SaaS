// Local, per-device record of cases this browser has opened — added 2026-12-06 per Daai's request to show
// "uploaded and processed" cases on the Cases page. This is NOT a real case directory: there is still no
// confirmed "list all application cases" endpoint anywhere in the backend (re-checked 2026-12-06 against
// the current pull, 01582c4 — ApplicationCaseController.java only has POST / GET-by-id / POST .../
// oa-workspaces, same as before). Faking a real multi-user list here would be building UI on top of an
// endpoint that doesn't exist, which is exactly what this project's rule says not to do. This is instead an
// honest, clearly-labeled local history (CaseManagementPage says "Recently opened on this device"):
// localStorage entries this same browser creates as it visits workspace pages, nothing synced from the
// backend, nothing another device or another browser profile will ever see. If a real list-cases endpoint
// is ever confirmed, this should be replaced, not kept alongside it.
export interface CaseHistoryEntry {
  workspaceId: string;
  applicationCaseId?: string;
  inventionTitle: string;
  applicationNumber: string;
  // PipelineStage code (e.g. "parsing") or "upload" if recorded before Agent 1 has run yet.
  currentStage: string;
  workspaceStatus: string;
  createdAt: string; // ISO — first time this workspace was recorded here
  updatedAt: string; // ISO — most recent time this workspace was recorded here
}

const STORAGE_KEY = "claimshield:case-history";
const MAX_ENTRIES = 50;

function readAll(): CaseHistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(entries: CaseHistoryEntry[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    // Private window / storage blocked / quota exceeded — history just doesn't persist this time.
  }
}

// Creates or updates this workspace's entry (by workspaceId) and bumps it to the top. Call this whenever a
// workspace's identity/stage/status becomes known — a later call always wins over an earlier one for the
// same workspaceId, so it's safe to call on every page visit rather than just once at creation.
export function recordCaseHistory(entry: Omit<CaseHistoryEntry, "createdAt" | "updatedAt">) {
  const now = new Date().toISOString();
  const existing = readAll();
  const prior = existing.find((e) => e.workspaceId === entry.workspaceId);
  const updated: CaseHistoryEntry = { ...entry, createdAt: prior?.createdAt ?? now, updatedAt: now };
  const rest = existing.filter((e) => e.workspaceId !== entry.workspaceId);
  writeAll([updated, ...rest]);
}

// Most recently updated first.
export function listCaseHistory(): CaseHistoryEntry[] {
  return [...readAll()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function removeCaseHistory(workspaceId: string) {
  writeAll(readAll().filter((e) => e.workspaceId !== workspaceId));
}
