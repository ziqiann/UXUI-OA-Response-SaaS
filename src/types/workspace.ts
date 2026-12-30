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

// Confirmed 2026-11-30 from a REAL GET /v1/oa-workspaces/{id} response (Daai's Network-tab screenshot,
// after Step6/Agent 6 had already been confirmed): workspace_status was "completed", not "waiting_for_user" —
// also confirmed from the backend source directly, workflow-service's WorkspaceStatus.java enum:
//   IN_PROGRESS ("an agent is working"), WAITING_FOR_USER ("an agent finished or failed; waiting for the
//   user"), COMPLETED ("Agent 6 was confirmed: the response and OA summary are final"), SUBMITTED ("the user
//   confirmed the response was officially submitted"). pollWorkspaceUntilWaiting (client.ts) previously only
//   ever stopped on "waiting_for_user" or a failed stage, so once a workspace reached "completed" it polled
//   forever — ProcessingPage looked permanently stuck even though the pipeline had actually finished. Fixed
//   alongside this type.
export type WorkspaceStatus = "in_progress" | "waiting_for_user" | "completed" | "submitted";

// Confirmed real values: "awaiting_confirmation" (after a stage completes and needs review),
// "running" and "failed" (seen during real Agent 1 testing — Gemini billing errors surfaced this
// way). "pending" is an educated guess for "queued, not started yet" — not seen for real yet.
export type StageStatus = "pending" | "running" | "awaiting_confirmation" | "failed";

// Confirmed verbatim from the backend README's "When a run fails" table (2026-12-30 pull). The
// README itself says to treat an unknown code as "internal" (new codes may be added later), hence
// workflow.failure.code above is typed as `FailureCode | string` rather than this union alone.
export type FailureCode =
  | "llm_auth_failed" // not retryable — our API key, needs replacing
  | "llm_quota_exhausted" // not retryable — provider account out of credit/quota
  | "llm_request_rejected" // not retryable — provider refused the request itself
  | "source_file_unavailable" // not retryable — an uploaded file couldn't be read
  | "llm_rate_limited" // retryable
  | "llm_unavailable" // retryable — provider timed out / down
  | "llm_output_unusable" // retryable — unusable answer (cut off, invalid JSON, off schema)
  | "agent_timeout" // retryable — ran over the stage's time limit
  | "output_rejected" // retryable — workflow-service refused the agent's output
  | "internal"; // retryable — catch-all, including pre-2026-12-30 unclassified failures

// Confirmed authoritatively 2026-11-25 by reading oa-stage-sdk's WorkflowStage.java directly: each enum
// value's @JsonValue code() is just name().toLowerCase() — PARSING/FACT_VERIFICATION/STRATEGY/MODIFICATION/
// DEBATE/INTEGRATION. "modification" had already been caught live after "amendment" (guessed from the
// agent's folder name, claim-amendment-agent) routed to a broken "/undefined" URL; reading the enum source
// directly here also catches that "debate"/"integration" (not "three_step_test"/"compliance") would have
// broken the exact same way for Step5/Step6, before they were ever tested live.
export type PipelineStage =
  | "parsing"
  | "fact_verification"
  | "strategy"
  | "modification"
  | "debate"
  | "integration";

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
    // Confirmed verbatim from the backend README's "When a run fails" section (2026-12-30 pull) — set
    // only while stage_status is "failed". error.message on the matching StageRun holds the same text
    // as failure.detail (technical, for support/logs) — user_message is what a user should actually
    // see, and it never names the model provider or a key. Branch UI on `code`, never on message text.
    failure?: {
      code: FailureCode | string; // unknown codes (future additions) should be treated as "internal"
      // Whether re-running the SAME stage unchanged may succeed. false means something outside the
      // run has to change first (a key, credits, a re-uploaded file) — offering Retry would just fail
      // the same way again. True means Retry is worth showing (rate limit, transient outage, etc).
      retryable: boolean;
      user_message: string; // render verbatim — never names the model provider or a key
      detail: string; // technical, may quote the provider — for logs/support, not for the end user
    } | null;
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

// --- Step 2 / Agent 2 (fact-verification-agent) — confirmed from the backend repo's
// fact-verification-agent/src/main/resources/agent/*.schema.json AND
// FactVerificationStageHandler.java line ~314-318, which assigns these exact top-level keys onto its
// agent_specific_output: features, candidates, examiner, disclosure, groups (same pattern as Agent 1's
// segmentation/examination/claims/sections). NOT yet seen in a real captured response — verify in the
// console (this page logs the raw object once, like Step1 does) before trusting any of it.
export type ProblemSeverity = "low" | "medium" | "high";

export interface Agent2Problem {
  problem_type: string;
  description: string;
  file_label: string | null;
  page: number | null;
  severity: ProblemSeverity;
}

export type FeatureType =
  | "technical_element"
  | "method_step"
  | "structural_relation"
  | "connection_relation"
  | "positional_relation"
  | "temporal_relation"
  | "data_flow_relation"
  | "condition"
  | "parameter"
  | "function"
  | "material"
  | "other";

export interface ClaimFeature {
  feature_text: string;
  feature_type: FeatureType;
  semantic_summary: string;
  atomicity_note: string | null;
}

export interface FeaturesOutput {
  claims: Array<{ claim_number: number; features: ClaimFeature[] }>;
  problems: Agent2Problem[];
}

export interface DescriptionCandidate {
  paragraph_number: string; // e.g. "0036" or "p4.3"
  feature_text: string;
  feature_type: FeatureType;
  semantic_summary: string;
  related_claim_numbers: number[];
  selection_rationale: string;
}

export interface CandidatesOutput {
  candidates: DescriptionCandidate[];
  problems: Agent2Problem[];
}

export type ExaminerView = "disclosed" | "partially_disclosed" | "distinguishing_feature" | "common_knowledge" | "not_addressed";

// Confirmed from fact-verification-agent's examiner.schema.json (re-read 2026-11-25 after the big backend
// pull): evidence_labels is GONE. A finding now points at the round's real Evidence objects by id
// (evidence_ids, "EV_OA01_D2" etc.), separates documents cited only as teaching/motivation
// (teaching_evidence_ids), and surfaces anything the examiner cites that matched no evidence-list entry
// (unresolved_labels) instead of silently dropping it. common_knowledge_assertion_ids is also new (ids into
// the common_knowledge agent output, not resolved by this page yet).
export interface ExaminerFinding {
  feature_id: string; // joins to a claim feature's or candidate's derived feature_id (see api/client.ts)
  examiner_view: ExaminerView;
  evidence_ids: string[];
  teaching_evidence_ids: string[];
  unresolved_labels: string[];
  common_knowledge_assertion_ids: string[];
  position_summary: string;
  location: { file_label: string; page_start: number; page_end: number; quoted_text: string } | null;
}

// --- Evidence objects (Agent 1 / parsing-agent) — read via GET .../objects?object_type=evidence. Confirmed
// from ObjectBuilder.java's buildEvidence() (parsing-agent): one Evidence object per cited reference, id
// "EV_" + round + "_D" + reference_number for numbered references (or a "CK01_NN"/derived token for
// unnumbered ones — not yet exercised by this page). This is what examiner.findings[].evidence_ids /
// teaching_evidence_ids point into, replacing the old "D1"/"D2" plain-string evidence_labels.
export interface EvidenceBody {
  document_id: string | null; // null if the cited document was never uploaded (raises a cited_document_missing Issue)
  examiner_label: string | null; // "D1" etc. — what Step2 displays; null if the office action didn't number it
  examiner_label_as_written: string | null;
  evidence_type: string;
  common_knowledge_support: boolean;
  title: string | null;
  document_identifier: string | null;
  identifiers: { patent_publication_number: string | null; doi: string | null; other_identifier: string | null } | null;
  publication_date: string | null;
  authors_or_owner: string[];
  source_name: string | null;
  cited_by_examiner: boolean;
  citation_anchor_ids: string[];
  citation_source_anchor_ids: string[];
  identification_status: string; // "detected", confirmed; other values not yet seen
}

export interface ExaminerOutput {
  findings: ExaminerFinding[];
  problems: Agent2Problem[];
}

export type DisclosureCode = "disclosed" | "partially_disclosed" | "not_disclosed" | "unclear";

export interface DisclosureFinding {
  feature_id: string;
  code: DisclosureCode;
  summary: string;
  reasoning: string;
  confidence: "high" | "medium" | "low";
  passages: Array<{ page_start: number; page_end: number; quoted_text: string; paragraph_label: string | null }>;
}

export interface DisclosureOutput {
  findings: DisclosureFinding[];
  problems: Agent2Problem[];
}

export type FeatureGroupRelationship =
  | "single_feature"
  | "parallel"
  | "sequential"
  | "sequential_and_dependent"
  | "structurally_cooperative"
  | "functionally_cooperative"
  | "conditional"
  | "mixed";

export interface FeatureGroup {
  feature_ids: string[];
  group_name: string;
  grouping_rationale: string;
  internal_relationship: FeatureGroupRelationship;
}

export interface GroupsOutput {
  groups: FeatureGroup[];
  problems: Agent2Problem[];
}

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

// --- GET /v1/oa-workspaces/{id}/objects -------------------------------------
// Confirmed from oa-stage-sdk's ObjectType.java (object_type is @JsonValue-serialized to this enum's
// lowercase name) and workflow-service's OaObject.java record. Field NAMES are snake_case per the same
// convention already confirmed elsewhere in this API (display_summary, user_confirmation, ...), but the
// exact casing hasn't been seen in a live response yet — log it once, like every other new endpoint here.
export type OaObjectType =
  | "application_case"
  | "document"
  | "source_anchor"
  | "evidence"
  | "common_knowledge_assertion"
  | "claim_set"
  | "claim"
  | "claim_group"
  | "examination_route"
  | "analysis_unit"
  | "minimal_feature"
  | "distinguishing_feature_group"
  | "assessment"
  | "issue"
  | "user_decision"
  | "strategy_result"
  | "argument_unit"
  | "oa_summary"
  | "oa_identification";

// ObjectStatus.java has no @JsonValue — confirmed to serialize as the plain (uppercase) enum name, unlike
// object_type. Not yet seen live.
export type OaObjectStatus = "PROPOSED" | "VALID" | "REJECTED" | "SUPERSEDED" | "RETIRED";

export interface OaObject<TBody = unknown> {
  row_id: string;
  application_case_id: string;
  oa_workspace_id: string;
  tenant_id: string;
  object_id: string;
  version: number;
  object_type: OaObjectType;
  scope: "APPLICATION" | "WORKSPACE";
  status: OaObjectStatus;
  operation: string;
  body: TBody;
  created_by: string;
  stage_run_id: string;
  user_decision_id: string | null;
  created_at: string;
}

// --- Agent 3 (strategy) — the built StrategyResult object, read via GET .../objects?object_type=strategy_result.
// NOT in agent_specific_output: StrategyStageHandler.java puts only the model's raw, unvalidated answer there
// (keys: model, prompt_version, vulnerability_weight, findings_digest, strategy, usage). The finalized,
// validated result (exactly one recommended strategy, dependent-claim list padded to every real dependent
// claim, description features restricted to verbatim text) is built by StrategyBuilder.java and emitted as an
// ObjectChange of type STRATEGY_RESULT — confirmed from direct source read, not yet seen in a live response.
// Re-confirmed 2026-11-25 against StrategyBuilder.java's actual Run.build()/strategies()/weakestRoute()
// (461 lines changed in the big pull): a route_score now carries its own claim_number (several target claims
// are possible, scored route by route per claim — see scoredByRoute()), and each strategy also carries
// claim_treatments, one per target claim (how THIS strategy treats that claim — unchanged, fold, add, or
// both). weakest_claim_number is new alongside weakest_route_id.
export interface StrategyRouteScore {
  claim_number: number; // the target claim this score is for (several when severalClaims())
  route_id: string;
  route_name: string;
  score: number | null; // null when the model didn't score this route (StrategyBuilder.weakestRoute)
  reason: string;
}

export type StrategyId = "STRATEGY_A" | "STRATEGY_B" | "STRATEGY_C";

export type StrategyClaimTreatment = "unchanged" | "fold_dependent_claims" | "add_description_features" | "fold_and_add" | "not_assessed";

export interface StrategyClaimTreatmentEntry {
  claim_number: number;
  claim_id: string;
  treatment: StrategyClaimTreatment;
  basis: string;
  expected_effect: string | null;
  remaining_risks: string | null;
  unchanged_reason: string | null;
}

export interface StrategyEntry {
  strategy_id: StrategyId;
  strategy_name: string; // e.g. "Argue as-is (仅争辩)" — StrategyBuilder.STRATEGY_NAMES, not translated client-side
  score: number; // 0-100; with several routes, the weakest route's score (rule 3.7)
  route_scores: StrategyRouteScore[]; // empty when there's exactly one target claim with one attacking route
  weakest_route_id?: string;
  weakest_claim_number?: number;
  claim_treatments: StrategyClaimTreatmentEntry[]; // one per target claim — new in the 2026-11-25 pull
  is_recommended: boolean;
  why_this_score: string;
  basis_feature_ids: string[];
}

// Re-confirmed 2026-11-25: dependentClaims()/descriptionFeatures() now say which target claim(s) each item
// folds/adds into, instead of this page having to infer it from claim groups (target_claim_number /
// target_claim_numbers — plural for description features, since one paragraph can support several claims).
export interface StrategyDependentClaimPlanItem {
  claim_no: number;
  claim_id: string;
  target_claim_number: number; // which target claim this would fold into
  additional_feature: string; // verbatim from the claim's own text
  is_checked: boolean; // recommended for folding into the target claim
  amend_reason: string;
}

export interface StrategyDescriptionFeaturePlanItem {
  feature_id: string | null; // null for a passage the model proposed that isn't one of Agent 2's candidates
  target_claim_numbers: number[]; // which target claim(s) this would be added to
  paragraph_number: string;
  source_anchor_id: string | null;
  feature_text: string; // verbatim from the specification
  is_checked: boolean;
  amend_reason: string;
  checked_against_references: boolean; // false => not one of Agent 2's checked candidates
}

// New in the 2026-11-25 pull: claimPlans() — the recommended strategy spelled out per target claim: what's
// folded/added into it specifically (not the combined per-strategy list above), how it answers every route
// attacking it, and whether the original application supports the combination (Article 33).
export interface StrategyRouteAnswer {
  route_id: string;
  analysis_unit_id: string;
  how_it_answers: string;
}

export interface StrategyCombinationSupport {
  code: "supported" | "needs_confirmation" | "not_applicable";
  explanation: string;
  paragraphs: string[];
}

export interface StrategyClaimPlan {
  claim_number: number;
  claim_id: string;
  treatment: StrategyClaimTreatment;
  folded_dependent_claims: number[];
  added_description_features: Array<{ paragraph_number: string; feature_id: string | null; checked_against_references: boolean }>;
  amendment_summary: string;
  routes: StrategyRouteAnswer[];
  combination_support: StrategyCombinationSupport;
}

// New in the 2026-11-25 pull: claims that must change to match an amended target claim (e.g. an apparatus
// claim mirroring an amended method claim) — correspondingAmendments().
export interface StrategyCorrespondingAmendment {
  claim_number: number;
  claim_id: string | null;
  corresponds_to_claim_number: number;
  change: string;
  from_agent: boolean; // false => added client-side by StrategyBuilder because the model left it out
}

export interface StrategyAmendmentPlan {
  source_type: "dependent_claims_and_description" | "dependent_claims" | "description" | "none";
  selected_dependent_claims: StrategyDependentClaimPlanItem[];
  selected_description_features: StrategyDescriptionFeaturePlanItem[];
  claim_plans: StrategyClaimPlan[]; // new 2026-11-25
  corresponding_amendments: StrategyCorrespondingAmendment[]; // new 2026-11-25
  open_issues: string[]; // new 2026-11-25 — what the attorney still has to confirm before amending
}

export interface StrategyResultBody {
  strategy_result_id: string;
  application_case_id: string;
  oa_workspace_id: string;
  analysis_unit_ids: string[];
  target_claim_id: string; // kept for back-compat — the first of target_claim_ids
  target_claim_ids: string[]; // new 2026-11-25 — every target claim this round covers
  claim_set_id: string | null;
  scoring: { vulnerability_weight: number; combinability_weight: number };
  strategies: StrategyEntry[]; // always exactly 3: STRATEGY_A, STRATEGY_B, STRATEGY_C, in that order
  recommended_strategy_id: StrategyId;
  selected_strategy_id: StrategyId; // the attorney's choice at the gate; = recommended until changed
  recommended_amendment_plan: StrategyAmendmentPlan;
  specification_available: boolean;
  status: string;
  created_by: string;
  created_from_run_id: string;
  created_at: string;
  updated_at: string;
}

// --- Agent 4 (claim-amendment-agent / MODIFICATION) — confirmed 2026-11-25 by reading
// ClaimAmendmentStageHandler.java and AmendmentBuilder.java directly (NOT yet seen in a live response).
//
// agent_specific_output keys (ClaimAmendmentStageHandler.output()): prompt_version, selected_strategy_id,
// join (map of claim_id -> the model's per-claim "join" call output), correspond (map of claim_id -> the
// model's per-claim "correspond" call output), usage, plus the same is_amended/marked_claims_html/
// clean_claims_text/renumbering_mapping that also live on the confirmed ClaimSet object below (these are
// what Agents 5 and 6 read from agent_specific_output directly, per the handler's own comment).
//
// The finalized result the gate shows is built by AmendmentBuilder.java and emitted as THREE kinds of
// ObjectChange: one CLAIM_SET, one CLAIM per surviving claim, one MINIMAL_FEATURE per carried-over/added
// feature on each claim (not modeled here yet — Step4 doesn't need per-feature detail to render the gate).
export interface ClaimAmendmentAddedItem {
  source_id: string; // the strategy's additions[] source_id (a dependent claim or description paragraph)
  source_type: "dependent_claim" | "description";
  claim_number?: number; // present for source_type "dependent_claim"
  paragraph_number?: string; // present for source_type "description"
  text: string; // the source's own words, verbatim
  inserted_text?: string; // the words it actually became in the claim, only when they differ from `text`
}

export type ClaimAmendmentChange = "unchanged" | "amended" | "amended_to_correspond" | "renumbered";

export interface ClaimAmendment {
  change: ClaimAmendmentChange;
  original_claim_number: number; // this claim's number before renumbering
  amended_to_match_claim_id?: string; // set when change is amended_to_correspond
  plan_summary?: string; // the confirmed Agent 3 plan's own words, for target claims only
  added: ClaimAmendmentAddedItem[];
}

export interface ClaimLineage {
  primary_source_claim_id: string;
  incorporated_claim_ids: string[]; // folded dependent claims' source_ids
  amendment_basis_anchor_ids: string[]; // source_anchor_ids for added description features
}

// ObjectType.CLAIM — one per surviving claim (a folded claim has no Claim object of its own; see
// ClaimSetMappingEntry.outcome === "folded" on the claim set below).
export interface ClaimBody {
  claim_id: string;
  claim_set_id: string;
  claim_number: number; // renumbered
  claim_type: string | null;
  subject_matter_type: string | null;
  depends_on_claim_ids: string[];
  corresponding_claim_id: string | null;
  claim_text: string; // "{number}.{body}" — includes the printed claim number, unlike Agent 1's claim_text
  lineage: ClaimLineage;
  source_anchor_id: string | null;
  status: string;
  amendment: ClaimAmendment;
  manual_corrections?: Array<{ field_path: string; original_value: string | null; corrected_value: string | null; corrected_by: string; corrected_at: string }>;
  created_by: string;
  created_from_run_id: string;
}

export interface ClaimSetMappingEntry {
  original_claim_id: string;
  original_claim_number: number;
  original_claim_text: string;
  outcome: ClaimAmendmentChange | "folded";
  new_claim_id: string | null;
  new_claim_number: number | null;
  folded_into_claim_id?: string;
  folded_into_claim_number?: number;
}

// Added 2026-12-17 — confirmed verbatim from the backend README's "Claims in the views" section
// (/mnt/user-data/uploads/OA-Response-SaaS/README.md, staged from Daai's Mac and read in full): one
// entry per claim, in marked_claims_html's own order. Concatenating marked_html in order reconstructs
// marked_claims_html; joining clean_text with blank lines in claim_ids order reconstructs
// clean_claims_text — the parts make up the whole exactly. This is what finally unblocks the
// hover-sync highlighting Daai asked for much earlier in the engagement (there was previously no
// per-claim marker inside either blob to line the two panes up by).
// Caveat (README, same section): a claim set made BEFORE 2026-12-11 has no claim_views at all (and
// marked_claims_html's <p>s have no data-claim-id etc. either) — Step4AmendClaimsPage falls back to
// the old plain-blob rendering (no hover sync) whenever claim_views is absent/empty, rather than
// assuming every claim set has this structure.
export interface ClaimViewEntry {
  claim_id: string | null; // null for a deleted (folded-away) claim
  claim_number: number | null;
  original_claim_id: string;
  original_claim_number: number;
  outcome: ClaimAmendmentChange | "folded";
  folded_into_claim_id?: string;
  clean_text: string | null; // null if deleted
  marked_html: string; // this claim's own "<p>…</p>" of marked_claims_html
}

// ObjectType.CLAIM_SET, claim_set_type "agent_draft" — read via GET .../objects?object_type=claim_set.
// Gate (confirmed from TextCorrections.java's MODIFICATION Gate + the README): the attorney may edit a
// CLAIM's claim_text only — kept alongside the original in manual_corrections — sent as an UPDATE ObjectChange
// per edited claim (full object, only claim_text differing). Everything else (what's folded/added) is
// changed by going back to Agent 3's gate and rerunning Agent 4. decision_details is auto-filled by the
// backend for this gate when omitted (claim_text_edit / modify), so Step4 doesn't need to build it itself.
export interface ClaimSetBody {
  claim_set_id: string;
  application_case_id: string;
  oa_workspace_id: string;
  claim_set_type: "agent_draft" | string;
  version_label: string;
  version_description: string;
  derived_from_claim_set_id: string | null;
  source_document_id: string | null;
  status: "draft" | "user_confirmed" | string;
  revision: number;
  claim_ids: string[]; // surviving claims, in claim order
  strategy_result_id: string | null;
  selected_strategy_id: StrategyId;
  is_amended: boolean;
  claim_mapping: ClaimSetMappingEntry[]; // every ORIGINAL claim, folded or not
  clean_claims_text: string; // 修改替换页 — the full clean claim set, plain text
  marked_claims_html: string; // 修改对照页 — red strikethrough deletions, blue underline additions
  // Added 2026-12-17 (see ClaimViewEntry's own comment) — absent/empty for a claim set made before
  // 2026-12-11; present and non-empty for one made/regenerated after.
  claim_views?: ClaimViewEntry[];
  renumbering_mapping: Record<string, string>; // "original_claim_8" -> "folded_into_claim_1" / "claim_3 (amended)"
  created_by: string;
  created_from_run_id: string;
  created_at: string;
  updated_at: string;
}

// --- Agent 5 (argument-agent / DEBATE) — confirmed 2026-11-25 by reading ArgumentStageHandler.java and
// ArgumentBuilder.java directly (NOT yet seen in a live response).
//
// agent_specific_output keys (ArgumentStageHandler.argue()): prompt_version, units (map of
// argument_unit_id -> {facts, diff, features, problems, rebuttals} — the model's raw, unvalidated per-call
// answers), usage. The finalized result the gate shows is the confirmed ArgumentUnit object below (one per
// amended target claim x route, id "ARG_{round}_ROUTE{..}_CLAIM{..}"), plus one DistinguishingFeatureGroup
// object per distinguishing feature (not modeled here — Step5 doesn't need it; everything it displays is
// already embedded in the ArgumentUnit's stage_results).
//
// Gate (confirmed from workflow-service's TextCorrections.java DEBATE Gate + the README): the attorney may
// edit argument TEXT only — claim1_d1_diff_statement, feature_text, basis_note,
// overall_rebuttal_or_adopt_statement, actual_technical_problem, technical_effect, argument_text,
// unified_feature_argument_statement — sent as an UPDATE ObjectChange per edited unit (full object, only
// those text fields differing). Adding or removing a distinguishing feature requires rerunning Agent 5 with
// feedback, not editable at this gate. decision_details is auto-filled by the backend for this gate
// (argument_edit / modify) when omitted, same as Step4.
export interface ArgumentDistinguishingFeature {
  feature_id: number; // this unit's own 1-based numbering, NOT a minimal_feature_id
  source_category: "examiner_retained" | "system_newly_formed";
  source_color: "green" | "blue"; // ArgumentBuilder.COLORS — examiner_retained=green, system_newly_formed=blue
  feature_text: string; // editable
  basis_note: string; // editable
  minimal_feature_ids: string[];
  distinguishing_feature_group_id: string;
}

export interface ArgumentTechnicalProblem {
  feature_id: number;
  source_color: "green" | "blue";
  actual_technical_problem: string; // editable
  technical_effect: string; // editable
  description_paragraphs: string[]; // paragraph references, e.g. "0036"
}

export type ArgumentDeployedWeapon =
  | "no_teaching_undisclosed"
  | "no_teaching_different_function"
  | "combination_hindrance"
  | "rebut_common_knowledge"
  | "synergistic_effect"
  | "improvement_motivation"
  | "different_fields"
  | "apply_means";

export interface ArgumentEvidenceRebuttal {
  evidence_id: string;
  is_explicitly_cited_in_oa: boolean;
  deployed_weapons: ArgumentDeployedWeapon[];
  argument_text: string; // editable
}

export interface ArgumentRebuttalPanel {
  feature_id: number;
  source_color: "green" | "blue";
  evidence_rebuttals: ArgumentEvidenceRebuttal[];
  unified_feature_argument_statement: string; // editable
}

export interface ArgumentStageResults {
  agent_5_0: { claim1_d1_diff_statement: string }; // editable
  agent_5_1: {
    distinguishing_features: ArgumentDistinguishingFeature[];
    audit_result: { is_passed: boolean; audit_alerts: string[] };
  };
  agent_5_2: {
    overall_evaluation_mode: "rebut_examiner_issue" | "adopt_examiner_issue";
    overall_rebuttal_or_adopt_statement: string; // editable
    technical_problems_table: ArgumentTechnicalProblem[];
  };
  agent_5_3: { rebuttals: ArgumentRebuttalPanel[]; deployed_weapons: ArgumentDeployedWeapon[] };
  agent_5_4: null; // Agent 6's job (statement assembly) — always null at this stage
}

// ObjectType.ARGUMENT_UNIT — one per amended target claim x examining route it's attacked by.
export interface ArgumentUnitBody {
  argument_unit_id: string;
  application_case_id: string;
  oa_workspace_id: string;
  route_id: string;
  source_analysis_unit_ids: string[];
  target_claim_set_id: string;
  target_claim_id: string;
  target_claim_number: number;
  original_target_claim_id: string;
  base_evidence_id: string;
  other_evidence_ids: string[];
  legal_issue_plan: Array<{ legal_issue: string; argument_role: string; order: number }>;
  distinguishing_feature_group_assignments: Array<{ distinguishing_feature_group_id: string; argument_role: string; display_order: number }>;
  corresponding_claim_ids: string[];
  dependent_claim_ids: string[];
  stage_results: ArgumentStageResults;
  status: string;
  user_decision_ids: string[];
  created_by: string;
  created_from_run_id: string;
  created_at: string;
  updated_at: string;
}

// --- Issue objects (any agent) — read via GET .../objects?object_type=issue. Confirmed from
// StrategyBuilder.java's issue() and WorkflowServiceImpl.applyResult() (result.issueList() is added as
// ObjectType.ISSUE changes alongside the stage's own object, so issues live here, not on the StageRun).
export interface IssueBody {
  issue_id: string;
  application_case_id: string;
  oa_workspace_id: string;
  issue_category: string;
  issue_type: "findings_incomplete" | "findings_contradictory" | "specification_needed" | "other" | string;
  title: string;
  description: string;
  target_object_ids: string[];
  related_object_ids: string[];
  source_anchor_ids: string[];
  severity: "low" | "medium" | "high";
  blocking: boolean;
  confidence: string;
  recommendation: string;
  requires_user_confirmation: boolean;
  status: "open" | "resolved" | "accepted_risk" | "dismissed" | "in_correction" | string;
  // Confirmed 2026-12-06 from CorrectionPass.java (workflow-service) + ResponseBuilder.java's handling()
  // (integration-agent): a pre-existing field, not newly added by the backend, but never read by this
  // frontend before now. "correction_needed" on an Agent 6 (Integration) review Issue means confirming that
  // gate does NOT require the attorney to pick Resolved/Accept risk/Dismiss here — the backend instead starts
  // an automatic correction pass (Agent 4 → Agent 5 → Agent 6 recheck, once) and resolves or reopens the
  // Issue itself. "confirmation_needed" (and other values) still need the attorney's own resolution as before.
  handling?: "correction_needed" | "confirmation_needed" | string;
  resolution: unknown;
  carry_forward: boolean;
  created_by: string;
  created_from_run_id: string;
  created_at: string;
  updated_at: string;
}

// --- Agent 6 (integration-agent / INTEGRATION) — confirmed 2026-11-30 by reading
// IntegrationStageHandler.java (full) and ResponseBuilder.java (document()/otherClaims()/checklist()/
// summary()/finalClaims()/finalClaimSet(), all read directly — NOT yet seen in a live response).
//
// agent_specific_output keys (IntegrationStageHandler): prompt_version, audit, logic, others, parte,
// summary, compliance_checklist, other_claims_reasoning, part_e_response, final_assembly,
// statement_of_opinion_complete_text, usage — the model's raw per-call answers plus the same already-
// assembled objects below, duplicated there for convenience. The confirmed result the gate shows is the
// DOCUMENT and OA_SUMMARY objects (one each per round), plus a final CLAIM_SET (claim_set_type
// "final_for_response") and its CLAIMs — reuse ClaimSetBody/ClaimBody above, their shape is unchanged
// (ResponseBuilder.finalClaimSet() is a deep copy of the Step4 draft set with ids/claim_set_type swapped).
//
// Gate (confirmed from workflow-service's TextCorrections.java INTEGRATION Gate + the README): the
// attorney may edit TEXT only — text (a section's body), mode, standard_summary_text,
// selected_detailed_text, claim_opinion_text, additional_features_and_effects, rebuttal_statement,
// summary_text — sent as one UPDATE ObjectChange for the Document (if any of its fields changed) and/or
// one for the OaSummary (if summary_text changed), full object each. decision_details is auto-filled by
// the backend for this gate when omitted, same as Step4/Step5.

export interface DocumentSection {
  section:
    | "opening"
    | "amendments"
    | "independent_claims"
    | "other_claims" // StatementText.OTHER_CLAIMS — only present when claims_table is non-empty
    | "part_e" // StatementText.PART_E — only present when part_e_response.is_active
    | "conclusion"
    | "closing"
    | string;
  heading: string; // "" for opening/closing (no numbered heading)
  text: string; // editable at this gate
}

export interface OtherClaimsReasoningRow {
  claim_number: number;
  original_claim_no: number;
  claim_id: string; // the FINAL claim set's id for this claim
  additional_features_and_effects: string; // editable
  claim_opinion_text: string; // editable
  is_selected: boolean;
}

// doc.other_claims_reasoning — built by ResponseBuilder.otherClaims(). mode defaults to
// "selected_detailed" only when at least one row is_selected AND selected_detailed_text is non-empty,
// else "standard_summary".
export interface OtherClaimsReasoning {
  claims_table: OtherClaimsReasoningRow[];
  standard_summary_text: string; // editable
  selected_detailed_text: string; // editable
  mode: "standard_summary" | "selected_detailed";
}

// doc.part_e_response — is_active mirrors ResponseCase.partEActive() (true only when the OA raised an
// issue this pipeline doesn't otherwise model, e.g. divisional-application or formality objections).
// When inactive, examiner_allegation_summary is null and rebuttal_statement is a fixed placeholder
// sentence ("无需回应：本次通知书中无其它意见") rather than empty — render it, don't hide it.
export interface PartEResponse {
  is_active: boolean;
  examiner_allegation_summary: string | null;
  rebuttal_statement: string; // editable
}

export type SectionReadyStatus = "READY" | "MISSING" | "SKIPPED_NONE" | "SKIPPED_OA1";

// doc.final_assembly — sections_ready_status's 5 keys are fixed (ResponseBuilder.document()), not dynamic
// per section actually present.
export interface FinalAssembly {
  sections_ready_status: {
    section_1_amendment_desc: SectionReadyStatus;
    section_2_claim1_inventiveness: SectionReadyStatus;
    section_3_other_claims: SectionReadyStatus;
    section_4_part_e_response: SectionReadyStatus;
    section_5_conclusion: SectionReadyStatus;
  };
  conclusion_text: string; // same text as the "conclusion" DocumentSection, duplicated here
  // Confirmed 2026-12-06 from ResponseBuilder.java (assembly.putArray("applied_corrections")): only
  // populated on the recheck run after a correction pass (empty array otherwise) — each entry is one piece
  // of text the pass actually replaced while fixing an Agent 6 Issue.
  applied_corrections: Array<{ section: string; issue_id: string; replaced: string; with: string }>;
}

// Agent 6's agent_specific_output.cleared_issues — confirmed 2026-12-06 from ResponseBuilder.clearedIssues()
// (integration-agent). An Agent 5 (argument-agent) warning this review's own text explicitly said is
// resolved; WorkflowServiceImpl.java's clearReviewed() auto-resolves that Issue (status -> "resolved",
// resolution_type "cleared_by_review") the moment this INTEGRATION run is confirmed, so these never need the
// attorney's own resolution either. Not a DocumentBody field — read off the stage run's own
// agent_specific_output (Record<string, unknown>), not off doc/summary.
export interface ClearedIssue {
  issue_id: string;
  argument_unit_id: string;
  review: string; // Agent 6's own words for why this warning no longer applies
}

// --- Compliance checklist (doc.compliance_checklist) — confirmed field-by-field from
// ResponseBuilder.checklist() (lines ~420-515). None of this is user-editable at the gate.
export interface ComplianceArticle33Check {
  severity: "CRITICAL";
  status: "failed" | "warning" | "passed";
  basis_description: string;
  unsupported_features: string[]; // e.g. "权利要求3：<passage>" — failed if non-empty
  unclear_features: string[]; // warning if non-empty (and no unsupported ones)
  literal_passages: Array<{ claim_number: number; passage: string; source: string }>;
  action_required: string | null; // set only when status === "failed"
}

export interface ComplianceThreeStepLogicCheck {
  severity: "HIGH";
  status: "warning" | "passed";
  flaw_location: Array<{
    argument_unit_id: string;
    step: string; // e.g. "5.1", "5.2"
    feature_id: number | null;
    location: string;
    problem: string;
    suggested_text: string;
  }>;
  logic_closed_loop_description: string;
  optimization_suggestion: string | null; // set only when flaw_location is non-empty
}

export interface ComplianceArticle26_4Check {
  severity: "LOW";
  status: "warning" | "passed";
  defects: Array<{ claim_number: number; location: string; problem: string; suggestion: string }>;
  clarity_description: string;
  minor_fix_advice: string | null; // set only when defects is non-empty
}

export interface ComplianceChecklist {
  article_33_check: ComplianceArticle33Check;
  three_step_logic_check: ComplianceThreeStepLogicCheck;
  article_26_4_check: ComplianceArticle26_4Check;
}

// ObjectType.DOCUMENT, document_type "response_statement" — the 意见陈述书 (written statement). Read via
// GET .../objects?object_type=document, filtered to this stage run — NOT every Document object (the PDF
// archive, response_pdf, also lives under ObjectType.DOCUMENT per ResponseExports.java; filter by
// document_type if more than one comes back).
export interface DocumentBody {
  document_id: string; // "DOC_OA{round}_RESPONSE"
  application_case_id: string;
  oa_workspace_id: string;
  document_type: "response_statement" | string;
  title: string; // "意见陈述书"
  oa_round: number;
  claim_set_id: string; // the FINAL claim set's id, not Step4's draft
  argument_unit_ids: string[];
  other_claims_reasoning: OtherClaimsReasoning;
  part_e_response: PartEResponse;
  sections: DocumentSection[];
  final_assembly: FinalAssembly;
  compliance_checklist: ComplianceChecklist;
  statement_of_opinion_text: string; // the full assembled statement, built from sections — render, don't edit directly
  status: "draft" | string;
  created_by: string;
  created_from_run_id: string;
  created_at: string;
  updated_at: string;
}

export interface OaSummaryExaminerPosition {
  route_id: string;
  base_evidence_id: string;
  combined_evidence_ids: string[];
  common_knowledge_assertion_ids: string[];
  target_claim_ids: string[];
  legal_issues: string[];
  summary: string;
}

export interface OaSummaryAdoptedAmendment {
  target_claim_id: string; // the FINAL claim set's id
  primary_source_claim_id: string;
  incorporated_claim_ids: string[];
  amendment_basis_anchor_ids: string[];
}

export interface OaSummarySubmittedArgument {
  argument_unit_id: string;
  route_id: string;
  target_claim_id: string; // the FINAL claim set's id
  distinguishing_features: string[]; // feature_text only, flattened
  technical_problems: string[]; // actual_technical_problem only, flattened
  examiner_problem: string; // agent_5_2's overall_evaluation_mode
  deployed_weapons: ArgumentDeployedWeapon[];
}

// ObjectType.OA_SUMMARY — read via GET .../objects?object_type=oa_summary, filtered to this stage run.
// The round's carry-forward record for the NEXT OA round (not itself re-editable beyond summary_text).
export interface OaSummaryBody {
  oa_summary_id: string; // "OA_SUMMARY_{round}"
  application_case_id: string;
  oa_workspace_id: string;
  oa_round: number;
  summary_status: "draft" | string;
  input_claim_set_id: string | null;
  output_claim_set_id: string; // the FINAL claim set's id
  submitted_document_ids: string[];
  examiner_position_summaries: OaSummaryExaminerPosition[];
  adopted_amendments: OaSummaryAdoptedAmendment[];
  submitted_arguments: OaSummarySubmittedArgument[];
  // Always empty arrays at this stage (ResponseBuilder.summary() initializes them empty; a later round's
  // examiner response may populate them — not this agent's job).
  admissions_made: unknown[];
  disputed_findings: unknown[];
  reserved_features: unknown[];
  unresolved_issue_ids: string[];
  binding_user_decision_ids: string[];
  carry_forward_context: {
    must_preserve_positions: unknown[];
    must_avoid_contradictions: unknown[];
    next_oa_priority_items: unknown[];
  };
  subsequent_examiner_outcome: unknown | null; // always null at this stage
  summary_text: string; // editable — the only field this gate lets the attorney change
  created_by: string;
  created_from_run_id: string;
  created_at: string;
  updated_at: string;
}
