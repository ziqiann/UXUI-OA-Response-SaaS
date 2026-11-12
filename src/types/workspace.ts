// Real api-gateway / workflow-service contract.
// Verified against two real GET /v1/oa-workspaces/{id} responses:
//   - 2026-11 session, case 202311594208.6 (monkey-head-fixture case)
//   - 2026-11-08, case 202311664703.X / CN117932112A (video-query case) — this is the one every
//     exact field name below is taken from; see the full captured JSON if something looks off.
//
// IMPORTANT correction from the first draft of this file: display_summary, user_confirmation,
// segmentation and examination are NOT top-level fields on the workspace object. They live on
// each entry of `stage_runs[]`, alongside `agent_specific_output`. Reading `workspace.display_summary`
// directly returns undefined and was the cause of the blank-page/"undefined" routing bug on first
// real-data test — use `getCurrentStageRun(workspace)` (in api/client.ts) instead.
//
// Keep this in lockstep with the real responses: when a field surprises you in a GET response,
// add it here with a comment citing which call you saw it in, rather than guessing ahead of time.

export type WorkspaceStatus = "in_progress" | "waiting_for_user";

// Confirmed real values: "awaiting_confirmation" (after a stage completes and needs review),
// "running" and "failed" (seen during real Agent 1 testing — Gemini billing errors surfaced this
// way). "pending" is an educated guess for "queued, not started yet" — not seen for real yet.
export type StageStatus = "pending" | "running" | "awaiting_confirmation" | "failed";

// Confirmed real value: "parsing" (lowercase, snake_case — NOT "PARSING"). The rest are inferred
// by the same naming convention from the backend README's agent list, but have not been observed
// directly yet — confirm each one the first time a workspace actually reaches it.
export type PipelineStage =
  | "parsing" // confirmed
  | "fact_verification" // inferred
  | "strategy" // inferred
  | "amendment" // inferred, not in README's agent list (no Agent 4 service exists yet — see note below)
  | "three_step_test" // inferred, same caveat
  | "compliance"; // inferred, same caveat

// --- POST /v1/files ---------------------------------------------------------
export interface CreateFileRequest {
  filename: string;
  content_type: "application/pdf" | "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  size_bytes: number;
}

export interface CreateFileResponse {
  file_id: string;
  status: "PENDING_UPLOAD" | string;
  upload: {
    url: string;
    method: "PUT" | string;
    headers: Record<string, string>;
    expires_at: string; // ISO timestamp — the real signed URL TTL was 15 minutes (900s)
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
export interface OaWorkspace {
  oa_workspace_id: string;
  application_case_id: string;
  workspace_status: WorkspaceStatus;
  workflow: {
    current_stage: PipelineStage;
    current_agent: string; // e.g. "agent_1"
    stage_status: StageStatus;
    // Pass this exact id back in POST .../decisions — it identifies *this* run, not the stage in general.
    current_run_id: string;
  };
  // Every attempt of every stage, oldest first. The one matching workflow.current_run_id is "now".
  stage_runs: StageRun[];
  gate_decisions: unknown[];
}

export interface StageRun {
  id: string;
  stage: PipelineStage;
  agent_id: string;
  attempt: number;
  status: StageStatus;
  run_status: "completed" | "running" | "failed" | string;
  // The agent's raw structured output — shape differs per stage/agent. For Agent 1 (parsing) this
  // holds files/model/usage plus claims, sections, description, examination, segmentation.
  agent_specific_output: Record<string, unknown>;
  // The confirmation checklist for THIS run — render dynamically, item_type union is provisional.
  user_confirmation: {
    required: boolean;
    confirmation_items: ConfirmationItem[];
  };
  // One-sentence human-readable rollup. Render verbatim — do not re-derive your own summary text.
  // Real example: "Split 4 file(s) into 8 document(s); found 10 original claim(s); read 77
  // description paragraph(s); 3 cited document(s) (D1, D2, D3), 14 common knowledge assertion(s),
  // 2 examination route(s) and 4 analysis unit(s)."
  display_summary: string;
  error: { message: string; code?: string } | null;
  requested_at: string;
  completed_at: string | null;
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
// Treat this union as provisional. A new item_type the frontend doesn't recognize should render as
// a generic "prompt + target_object_ids list" card rather than crash.

export interface ConfirmationItem {
  prompt: string; // render verbatim, do not rewrite
  item_type: ConfirmationItemType | string;
  target_object_ids: string[];
  // NOTE: in the real Agent 1 response, these target_object_ids (e.g. "DOC_OA01_NOTICE_BODY",
  // "CLAIMSET_ORIGINAL", "ROUTE_OA01_01") do NOT appear as literal keys anywhere inside
  // agent_specific_output — that payload's segmentation.documents / examination.routes entries
  // have no stable id field at all, just title/file_label/page ranges. Resolving an id to its full
  // content is still an open question — try GET /v1/oa-workspaces/{id}/objects next and confirm
  // whether IT assigns these ids, before building the full click-to-highlight interaction.
}

// --- Parsing-agent output shapes actually seen inside stage_runs[].agent_specific_output ---------
// These are NOT guesses — copied from a real completed Agent 1 run, case 202311664703.X.
export interface ParsingSegmentation {
  problems: SegmentationProblem[]; // empty in the one real run seen so far — shape of a non-empty
  // entry is unconfirmed; an earlier session reportedly saw {page, message, blocking, problem_type}
  // on a different case, but that was not re-verified against this repo version. Confirm for real
  // before building the Issue-display UI (see Step1 requirements doc section 5).
  documents: Array<{
    title: string;
    start_page: number;
    end_page: number;
    file_label: string;
    document_type: "office_action" | "evidence" | "claims" | "description" | "drawings" | string;
    reference_number: number | null;
    boundary_confidence: "high" | "medium" | "low" | string;
    document_identifier: string | null;
  }>;
  application: {
    jurisdiction: string;
    invention_title: string;
    publication_number: string;
    application_number_display: string;
    application_number_normalized: string;
  };
  office_action: {
    oa_round: number;
    examined_version: string;
    legal_basis_findings: Array<{
      legal_issue: "novelty" | "inventive_step" | string;
      claim_numbers: number[];
      verbatim_text: string;
      location: { file_label: string; page_start: number; page_end: number; quoted_text: string };
    }>;
    examined_text_statement: string;
  };
}

export interface SegmentationProblem {
  // Unconfirmed shape for a non-empty entry — see ParsingSegmentation.problems comment above.
  [key: string]: unknown;
}

// --- Confirmed from the backend repo's examination.schema.json / claims.schema.json / sections.schema.json ---
// (parsing-agent/src/main/resources/agent/*.schema.json). These are the model's exact output contracts for
// Agent 1's agent_specific_output — not guesses, but they have NOT yet been seen in a real HTTP response, so
// double check field names against the console the first time each one actually renders.

export interface ExaminationRoute {
  route_order: number;
  // The examiner's label for this route's base/main reference, e.g. "D1". Null if unconfirmed.
  // (examination.schema.json $defs.route.base_evidence_label — confirmed in the schema, not yet seen live.)
  base_evidence_label: string | null;
  route_summary: string;
  location: { file_label: string; page_start: number; page_end: number; quoted_text: string };
  claim_assessments: ClaimAssessment[];
}

export interface ParsingEvidence {
  examiner_label: string | null; // "D1", 对比文件1, ... as the OA writes it
  reference_number: number | null; // 1 for D1
  evidence_type: "patent" | "non_patent" | "unknown";
  common_knowledge_support: boolean;
  title: string | null;
  document_identifier: string | null;
  publication_date: string | null;
  authors_or_owner: string[];
  source_name: string | null;
  citation: { file_label: string; page_start: number; page_end: number; quoted_text: string };
}

export interface ParsingCommonKnowledgeAssertion {
  assertion_number: number;
  route_order: number;
  claim_numbers: number[];
  verbatim_text: string;
  supporting_evidence_labels: string[];
  location: { file_label: string; page_start: number; page_end: number; quoted_text: string };
}

// agent_specific_output.examination — confirmed fields: routes (above), problems (in ParsingSegmentation-style).
// evidence / common_knowledge_assertions / independent_claims are confirmed in examination.schema.json but their
// presence directly on agent_specific_output.examination (vs. nested elsewhere) is inferred from the schema
// structure — log the raw object once to double check before relying on this for the cited-references UI.
export interface ParsingExamination {
  evidence: ParsingEvidence[];
  common_knowledge_assertions: ParsingCommonKnowledgeAssertion[];
  routes: ExaminationRoute[];
}

// agent_specific_output.claims — the application's claims as filed (claims.schema.json). Confirmed to exist as
// a sibling of segmentation/examination on agent_specific_output (per the original Step1 requirements doc),
// but the exact key name ("claims" vs nested) has not been double-checked against a real response — verify
// in the console before shipping.
export interface ParsingClaim {
  claim_number: number;
  claim_type: "independent" | "dependent";
  subject_matter_type: string;
  depends_on_claim_numbers: number[];
  corresponds_to_claim_number: number | null;
  claim_text: string;
  file_label: string;
  page_start: number;
  page_end: number;
}

export interface ParsingClaims {
  claims: ParsingClaim[];
}

// agent_specific_output.sections — keyed by analysis_unit_id (e.g. "AU_OA01_ROUTE01_CLAIM01": round, 2-digit
// route order, 2-digit claim number — this exact ID format is confirmed from ObjectBuilder.java's
// buildAnalysisUnits(), NOT yet confirmed as the literal key used in agent_specific_output.sections itself).
// Each value is one analysis unit's 5 categories of office-action excerpts (sections.schema.json).
export interface SectionExcerpt {
  claim_numbers: number[];
  verbatim_text: string;
  page_start: number;
  page_end: number;
}

export interface AnalysisUnitSections {
  base_reference_factual_findings: SectionExcerpt[];
  differences_and_issues: SectionExcerpt[];
  other_prior_art: SectionExcerpt[];
  other_claims: SectionExcerpt[];
  other: SectionExcerpt[];
}

export type SectionsByUnit = Record<string, AnalysisUnitSections>;

export interface ClaimAssessment {
  claim_number: number;
  legal_issues: Array<"novelty" | "inventive_step" | string>;
  other_evidence_labels: string[];
  common_knowledge_assertion_numbers: number[];
  // true  -> examiner gave this claim its own distinguishing-feature + technical-problem reasoning;
  //          render as a full card.
  // false -> examiner just restates/reuses another claim's conclusion; render as a lightweight row.
  states_differences_and_problem: boolean;
  location: { file_label: string; page_start: number; page_end: number; quoted_text: string };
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
