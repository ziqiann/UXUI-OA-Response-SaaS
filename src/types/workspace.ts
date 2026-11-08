// Real api-gateway / workflow-service contract, confirmed by live testing against
// https://api-gateway-4tsui5nmaa-uw.a.run.app (staging) with case 202311664703.X / CN117932112A.
// This supersedes the earlier speculative types/agent1.ts, which was written before the backend
// contract existed and only mirrored the Agent1 model-output JSON Schema in isolation.
//
// Keep this in lockstep with the real responses: when a field surprises you in a GET response,
// add it here with a comment citing which call you saw it in, rather than guessing ahead of time.

export type WorkspaceStatus = "in_progress" | "waiting_for_user";
export type StageStatus = "pending" | "running" | "failed" | "succeeded";

// --- POST /v1/files ---------------------------------------------------------
export interface CreateFileRequest {
  filename: string;
  content_type: "application/pdf" | "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  size_bytes: number;
}

export interface CreateFileResponse {
  file_id: string;
  status: "PENDING_UPLOAD" | string;
  // Confirmed shape from a real POST /v1/files response (2026-11-08): the signed PUT URL and the
  // headers that must be sent with it are nested under `upload`, not flat `upload_url`/`upload_headers`.
  upload: {
    url: string;
    method: "PUT" | string;
    headers: Record<string, string>;
    expires_at: string; // ISO timestamp — the real signed URL TTL was 15 minutes (900s), not longer
  };
}

// --- POST /v1/application-cases ---------------------------------------------
export interface CreateApplicationCaseRequest {
  base_application_file_ids: string[];
}

export interface ApplicationCase {
  application_case_id: string;
  // more fields exist (docket, title, etc.) — fill in from a real GET /v1/application-cases/{id}
  // response once that screen (Case Management) is actually wired up.
}

// --- POST /v1/application-cases/{id}/oa-workspaces ---------------------------
export interface CreateOaWorkspaceRequest {
  office_action_file_id: string;
  patent_evidence_file_ids: string[];
}

// --- GET /v1/oa-workspaces/{id} ----------------------------------------------
// This is the single most important response for Step 1–6: it drives the stepper,
// the "waiting for user" gate, the confirmation checklist, and the display summary.
export interface OaWorkspace {
  oa_workspace_id: string;
  workspace_status: WorkspaceStatus;
  // One-sentence, human-readable rollup of what the current stage found.
  // Render this verbatim — do not re-derive your own summary text from the structured fields.
  // Real example: "Split 4 file(s) into 7 document(s); found 10 original claim(s); read 77
  // description paragraph(s); 3 cited document(s) (D1, D2, D3), 14 common knowledge assertion(s),
  // 2 examination route(s) and 4 analysis unit(s). 1 issue(s) to review."
  display_summary: string;
  workflow: {
    current_stage: "PARSING" | "FACT_VERIFICATION" | "STRATEGY" | "AMENDMENT" | "THREE_STEP_TEST" | "COMPLIANCE";
    stage_status: StageStatus;
    // Pass this exact id back in POST .../decisions — it identifies *this* run, not the stage in general.
    current_run_id: string;
  };
  user_confirmation: {
    confirmation_items: ConfirmationItem[];
  };
  // Present only once a stage has actually failed (e.g. Gemini billing errors) — surface this to
  // the attorney rather than just showing a generic spinner forever.
  error?: { message: string; code?: string } | null;
}

export type ConfirmationItemType =
  | "document_boundaries"
  | "office_action_identification"
  | "original_claims"
  | "description_paragraphs"
  | "evidence_identification"
  | "common_knowledge_assertions"
  | "claim_groups"
  | "examination_routes"
  | "analysis_units"
  | "application_details";
// Treat this union as provisional — it's inferred from one real case, not an official enum from
// the backend. A new item_type the frontend doesn't recognize should render as a generic
// "prompt + target_object_ids list" card rather than crash.

export interface ConfirmationItem {
  prompt: string; // render verbatim, do not rewrite
  item_type: ConfirmationItemType | string;
  target_object_ids: string[]; // look these up in GET .../objects to render the actual content
}

// --- GET /v1/oa-workspaces/{id}/objects ---------------------------------------
// The full parsed/analyzed content. Build an id -> object lookup map from this on load;
// confirmation_items only carry pointers (target_object_ids), never inline content.
export interface WorkspaceObjects {
  segmentation: {
    application: {
      application_number_display: string;
      invention_title: string;
      jurisdiction: string;
    };
    // Non-blocking data-quality findings surfaced by Agent 1 (e.g. table vs. body-text conflicts).
    // These must NOT block "Confirm & Continue" — only `blocking: true` issues do.
    problems: SegmentationProblem[];
  };
  examination: {
    routes: ExaminationRoute[];
  };
  // claims, evidence, common_knowledge_assertions, analysis_units, source_anchors, etc. — extend
  // this as each downstream screen (Step 2+) needs more of the real object graph.
  [key: string]: unknown;
}

export type ProblemType = "form_text_conflict" | string;

export interface SegmentationProblem {
  page: number;
  // Written in an engineering tone today — do not show verbatim to end users without either (a) a
  // problem_type -> plain-language template, or (b) asking backend to soften the model prompt.
  message: string;
  blocking: boolean;
  problem_type: ProblemType;
}

export interface ExaminationRoute {
  route_id: string;
  route_order: number;
  route_summary: string;
  base_evidence_label: string; // e.g. "D1"
  claim_assessments: ClaimAssessment[];
}

export interface ClaimAssessment {
  claim_id: string;
  claim_number: number;
  // true  -> examiner gave this claim its own distinguishing-feature + technical-problem reasoning;
  //          render as a full card.
  // false -> examiner just wrote "same reasoning as claim N"; render as a lightweight reference row.
  states_differences_and_problem: boolean;
  references_claim_number?: number; // set when states_differences_and_problem is false
}

// --- POST /v1/oa-workspaces/{id}/decisions -------------------------------------
export interface DecisionRequest {
  stage_run_id: string; // from workflow.current_run_id
  decision: "approve" | "rerun";
  comment?: string;
  changes?: unknown[];
  decision_details?: { decision_type: string; decision_summary: string } | null;
  issue_resolutions?: Array<{
    issue_id: string;
    status: "resolved" | "accepted_risk" | "dismissed";
    summary: string;
  }>;
}
