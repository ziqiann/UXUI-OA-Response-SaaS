// Step 6 result screen — "Compliance Check & Output" (Agent 6 / integration-agent), built from the real
// backend source (confirmed 2026-11-30 by reading IntegrationStageHandler.java (full) and
// ResponseBuilder.java's document()/otherClaims()/checklist()/summary()/finalClaims()/finalClaimSet()
// directly — not yet seen in a live response, so this page logs every raw objects array once on load,
// like every other step page; check the console first if anything here renders empty).
//
// Layout confirmed with Daai against her design mockup (2026-11-30, NOT a running screenshot — she
// clarified this when asked): a "Formal checks" card (the backend's 3-item compliance_checklist), a
// "Supplementary content" card with THREE individually-confirmable sections, and a "Generate & download"
// card. The per-section "Confirm this section" / overall "Done" gating below is a FRONTEND-ONLY UX layer —
// the real backend has one single gate per stage (TextCorrections.java's INTEGRATION Gate / approve()), not
// a notion of confirming 6.1/6.2/6.3 independently. Here, "Confirm this section" just flips local state that
// gates when the Statement/Done buttons unlock; the actual POST .../decisions call (built in handleDone)
// still happens exactly once, submitting the Document/OaSummary as edited.
//
// Field mapping from the mockup's 3 numbered sections to real Document fields (none of this is guessed —
// each maps to a field ResponseBuilder.java actually builds):
//   6.1 "Amendment statement"              -> doc.sections[] where section === "amendments"
//   6.2 "Inventiveness of remaining claims" -> doc.other_claims_reasoning (mode + its active summary text)
//   6.3 "Reply to the examiner's other objections" -> doc.part_e_response.rebuttal_statement
//       (pre-"confirmed" when !is_active, since ResponseBuilder always fills a fixed placeholder sentence
//       there rather than leaving it blank — nothing for the attorney to review in that case)
//
// Exports: ResponseExports.java originally only ever produced statement.pdf / claims-marked.pdf /
// claims-clean.pdf — there was NO .docx export anywhere in the backend, so this page used to label all three
// downloads "PDF" even though the mockup labeled them ".docx" (flagged to Daai in chat at the time, not
// guessed at). 2026-12-06, backend pulled to 01582c4: re-read ResponseExports.java/PdfStore.java/
// GcsPdfStore.java — GET .../exports/{file} now also serves statement.docx / claims-marked.docx /
// claims-clean.docx (same content as the matching .pdf; FILES lists all six, Content-Type comes from
// ResponseExports.Export.contentType(), the response entity no longer hardcodes application/pdf). Both
// formats are now offered, side by side, per file — no guessing which one Daai's mockup "really" meant.
// Likewise there's still no "package all three into one file" endpoint — this page shows each file's two
// downloads side by side rather than pretending to bundle them.
//
// 2026-12-03 — checked this page + IssueResolutionPanel against Daai's uploaded alignment doc, the
// Agent6/review-card and auto-correction sections:
//   - "原型审核卡应展示：受影响的权项／路径／段落、问题说明及依据、修改建议、当前处理状态" — ChecklistRow
//     below already shows all four for each compliance check, from confirmed fields: bullets/quotes carry
//     claim_number / argument_unit_id+step (location), basis_description/logic_closed_loop_description/
//     clarity_description (problem + basis), action_required/minor_fix_advice/optimization_suggestion
//     (suggested fix), and the Pass/Warning/Failed badge (status). No change needed.
//   - "内部审核意见与正式意见陈述分区展示...前端不按关键词删改正文" — "Formal checks" (compliance_checklist)
//     and "Supplementary content" (the actual statement sections) are already two separate cards; nothing
//     here filters or rewrites doc.sections based on the checklist. No change needed.
//   - The "一次修正、一次复核"/"正在修正"/"正在复核" auto-correction cycle (前端收尾对齐说明 §4 table 2): at
//     the time this comment was first written, no such mechanism existed in the backend I could read. It now
//     does — 2026-12-06, backend pulled to 01582c4, read CorrectionPass.java (new) + WorkflowServiceImpl.java
//     (changed) in full. Confirmed: confirming THIS gate with an Agent 6 Issue whose `handling ===
//     "correction_needed"` still open does NOT require the attorney to resolve it (unlike every other
//     blocking/requires_user_confirmation Issue) — the backend instead starts one automatic pass (Agent 4
//     fixes the claims, Agent 5 brings the arguments in line, Agent 6 rechecks once) and resolves or reopens
//     the Issue itself; no second pass starts. `autoCorrectedIds` below is exactly the set
//     WorkflowServiceImpl.java's correctionsNeeded()/requireNoUnresolvedIssues() exclude from its own check,
//     so IssueResolutionPanel never demands a manual answer for these (previously it did, which would have
//     silently disabled Confirm & Continue here for something the backend never required one for — a real
//     gap, now fixed).
//     2026-12-17 — the "Open fix step" button that used to sit next to a failing/warning check (navigating
//     to that earlier step read-only) was removed per Daai's explicit decision: there is no backend path to
//     actually re-edit an already-confirmed step (WorkflowServiceImpl.rerun() only re-runs the CURRENT
//     stage), so the button was a dead end dressed up as a fix action. Dropped from this test version rather
//     than built around, same as the rest of "revisit a confirmed step."
//
// Same pass, §5 "确认操作与完成状态不能混用": found and fixed a real bug — a SupplementarySection's
// "Confirmed" flag used to stay true forever once clicked, even if the attorney kept editing that section's
// text afterward, so the green "Confirmed" badge could describe content nobody had actually confirmed. Each
// setter (setAmendmentsText/setOtherClaimsSummaryText/setOtherClaimsMode/setPartEText) now calls unconfirm()
// on its own section first, so "Confirmed" only ever means "confirmed as it reads right now" — matching
// "编辑前的'已通过'标记不能继续代表编辑后的内容". Also added claim_set.status ("draft"|"user_confirmed", a
// confirmed real field) as a visible Pill on Step4's header, so a tracked/clean export downloaded before
// confirming is never mistaken for a finalized version.
//
// 2026-12-03, later same day — §6 "最终文件与OA摘要":
//   - "三份文件使用同一最终版本...文件格式及下载能力按后端实际提供的接口显示，不将PDF标成Word" — true
//     throughout (see the "Exports" paragraph above, updated 2026-12-06 once .docx actually existed); every
//     download re-fetches fresh from the backend on each click (fetchExport), nothing caches an old blob URL
//     across stage runs, and the second (.docx) button per file only appeared once ResponseExports.java
//     actually served it.
//   - "正式正文与内部信息分开...不要由前端另拼模板结论，也不要把审核提示...追加到提交正文" — statement.pdf is
//     fetched whole from the backend (ResponseExports.java), never assembled or edited client-side; nothing
//     here appends checklist/audit text into doc.sections. No change needed.
//   - "比较基准必须清楚...页面显示后端提供的版本标识和编号映射" — claim_set.version_label (confirmed field)
//     wasn't shown anywhere before; added next to the Draft/Confirmed pill on Step4's header and next to
//     "Final claims being submitted" below, so the draft claim set and this stage's final_for_response one
//     are never visually interchangeable — each carries the backend's own version identifier, not an
//     inferred one.
//   - "OA摘要保存重要业务信息...显示...重要修改、关键争辩立场...已采用与仅作储备分别表达" — the OA-summary
//     accordion below used to render only summary_text (free text), leaving OaSummaryBody's structured
//     fields (examiner_position_summaries, submitted_arguments, adopted_amendments, reserved_features)
//     completely unused. Now shown as a read-only recap above the editable summary_text: examiner positions
//     and submitted arguments render their own confirmed human-readable text fields; adopted_amendments and
//     reserved_features (no readable text fields of their own, just object ids) are shown as counts rather
//     than guessed per-claim labels — reserved_features is confirmed to always be 0 at this stage (a later
//     OA round's examiner response populates it, not this one), shown with that explained rather than hidden,
//     so "adopted" vs "reserved" reads as two genuinely different buckets rather than one that's just missing.
//   - NOT done: "在Case Management的History及Agent1的Prior Response Summary中显示" — CaseManagementPage.tsx
//     is still a placeholder (its own header comment: no "list my cases" endpoint confirmed yet), and Step1
//     has no "Prior Response Summary" section at all. Building either is a materially bigger task than this
//     pass — it needs its own backend-endpoint check (does a list/history endpoint exist now?) before any UI
//     gets built, per the project's "confirm from real source before building" rule. Flagged to Daai in chat
//     rather than guessed at here.
import { useEffect, useId, useState, type ReactNode } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { StepStepper } from "../components/StepStepper";
import { ReadOnlyBanner } from "../components/ReadOnlyBanner";
import { ConfirmContinueButton } from "../components/ConfirmContinueButton";
import { CheckCircleIcon, CancelIcon, WarningIcon, DownloadIcon, DescriptionIcon } from "../components/Icons";
import { Pill } from "../components/Pill";
import {
  IssueResolutionPanel,
  buildIssueResolutions,
  hasUnansweredRequiredIssues,
  type IssueResolutionState,
} from "../components/IssueResolutionPanel";
import {
  fetchExport,
  getCurrentStageRun,
  getStageRunByStage,
  getWorkspace,
  getWorkspaceObjects,
  latestLiveObject,
  latestLiveObjects,
  postDecision,
} from "../api/client";
import type {
  ClaimSetBody,
  ClearedIssue,
  ComplianceArticle26_4Check,
  ComplianceArticle33Check,
  ComplianceThreeStepLogicCheck,
  DocumentBody,
  IssueBody,
  OaSummaryBody,
  OaWorkspace,
} from "../types/workspace";
import { useReportUnsavedChanges } from "../contexts/UnsavedChangesContext";
import { useToast } from "../components/Toast";

type CheckStatus = "passed" | "warning" | "failed";

// Reuse the app's existing dark-mode-aware --green/--amber/--red tokens (tokens.css) instead of the
// hardcoded hex this page used before, so these colors adapt with the rest of the app under
// prefers-color-scheme: dark instead of staying fixed to light-mode values.
const STATUS_COLOR: Record<CheckStatus, string> = { passed: "var(--green)", warning: "var(--amber)", failed: "var(--red)" };
const STATUS_BG: Record<CheckStatus, string> = { passed: "var(--green-soft)", warning: "var(--amber-soft)", failed: "var(--red-soft)" };
const STATUS_ICON: Record<CheckStatus, typeof CheckCircleIcon> = { passed: CheckCircleIcon, warning: WarningIcon, failed: CancelIcon };
const STATUS_LABEL: Record<CheckStatus, string> = { passed: "Pass", warning: "Warning", failed: "Failed" };

export function Step6ComplianceCheckPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const readonly = searchParams.get("readonly") === "1";
  const isDone = searchParams.get("done") === "1";
  const { showToast } = useToast();

  // Ids for each textarea's aria-labelledby — see ScrollableTextarea's comment.
  const amendmentsTitleId = useId();
  const otherClaimsTitleId = useId();
  const partETitleId = useId();
  const oaSummaryTitleId = useId();

  const [workspace, setWorkspace] = useState<OaWorkspace | null>(null);
  const [originalDoc, setOriginalDoc] = useState<DocumentBody | null>(null);
  const [doc, setDoc] = useState<DocumentBody | null>(null);
  const [originalSummary, setOriginalSummary] = useState<OaSummaryBody | null>(null);
  const [summary, setSummary] = useState<OaSummaryBody | null>(null);
  const [claimSet, setClaimSet] = useState<ClaimSetBody | null>(null);
  const [issues, setIssues] = useState<IssueBody[]>([]);
  const [issueResolutions, setIssueResolutions] = useState<Record<string, IssueResolutionState>>({});
  const [busy, setBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportingFile, setExportingFile] = useState<string | null>(null);

  // Local-only "has the attorney clicked Confirm this section" flags for 6.1/6.2/6.3 — see file header.
  const [confirmedSections, setConfirmedSections] = useState<Record<"amendments" | "other_claims" | "part_e", boolean>>({
    amendments: false,
    other_claims: false,
    part_e: false,
  });
  const [statementGenerated, setStatementGenerated] = useState(false);

  useEffect(() => {
    if (!workspaceId) return;
    getWorkspace(workspaceId).then((ws) => {
      const run = getCurrentStageRun(ws);
      console.log(
        "[Step6] raw agent_specific_output (model's unvalidated audit/logic/others/parte/summary calls, not what's shown below):",
        run?.agent_specific_output
      );
      setWorkspace(ws);
    });
  }, [workspaceId]);

  // "integration" is WorkflowStage.INTEGRATION's real serialized stage name — confirmed 2026-11-25 by
  // reading WorkflowStage.java directly (NOT "compliance", which was only a guess from the UI label).
  const stageRun = workspace
    ? readonly
      ? getStageRunByStage(workspace, "integration")
      : getCurrentStageRun(workspace)
    : undefined;

  useEffect(() => {
    if (!workspaceId || !stageRun) return;
    Promise.all([
      getWorkspaceObjects<DocumentBody>(workspaceId, { objectType: "document" }),
      getWorkspaceObjects<OaSummaryBody>(workspaceId, { objectType: "oa_summary" }),
      getWorkspaceObjects<ClaimSetBody>(workspaceId, { objectType: "claim_set" }),
      getWorkspaceObjects<IssueBody>(workspaceId, { objectType: "issue" }),
    ]).then(([docObjs, summaryObjs, claimSetObjs, issueObjs]) => {
      console.log("[Step6] raw document objects:", docObjs);
      console.log("[Step6] raw oa_summary objects:", summaryObjs);
      console.log("[Step6] raw issue objects:", issueObjs);
      // document_type filter: ObjectType.DOCUMENT is shared with the archived response_pdf records
      // (ResponseExports.java) — only response_statement is this gate's editable object.
      // latestLiveObject (see its comment in client.ts): a plain .find() here could pick up an older,
      // already-superseded version of this exact object if a correction created a new version under the
      // SAME stage_run_id — that's the real cause of a past "Pass" vs. real-Issue contradiction Daai saw.
      const mineDoc = latestLiveObject(docObjs, (o) => o.stage_run_id === stageRun.id && o.body.document_type === "response_statement");
      setOriginalDoc(mineDoc?.body ?? null);
      setDoc(mineDoc?.body ?? null);
      // Part E pre-confirms itself when there's nothing for the attorney to review (see file header).
      if (mineDoc?.body && !mineDoc.body.part_e_response.is_active) {
        setConfirmedSections((prev) => ({ ...prev, part_e: true }));
      }
      if (mineDoc?.body && mineDoc.body.other_claims_reasoning.claims_table.length === 0) {
        setConfirmedSections((prev) => ({ ...prev, other_claims: true }));
      }
      const mineSummary = latestLiveObject(summaryObjs, (o) => o.stage_run_id === stageRun.id);
      setOriginalSummary(mineSummary?.body ?? null);
      setSummary(mineSummary?.body ?? null);
      // The FINAL claim set (claim_set_type "final_for_response") this run produced — not Step4's draft.
      const mineClaimSet = latestLiveObject(claimSetObjs, (o) => o.stage_run_id === stageRun.id && o.body.claim_set_type === "final_for_response");
      setClaimSet(mineClaimSet?.body ?? null);
      // Dedup to each Issue's current live version too — otherwise a resolved/corrected issue's old row can
      // still show up alongside (or instead of) the one that reflects what's actually unresolved right now.
      setIssues(latestLiveObjects(issueObjs, (o) => o.stage_run_id === stageRun.id).map((o) => o.body));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, stageRun?.id]);

  // 2026-12-06: computed from state directly (not the narrowed isDocEdited/isSummaryEdited consts further
  // down, which are declared after the !doc/!summary guard below and so aren't safe to reference before a
  // hook call — hooks must run unconditionally, every render, in the same order).
  useReportUnsavedChanges(JSON.stringify(doc) !== JSON.stringify(originalDoc) || JSON.stringify(summary) !== JSON.stringify(originalSummary));

  if (!workspace) return <p style={{ padding: 32 }}>Loading…</p>;
  if (!stageRun) {
    return <p style={{ padding: 32, color: "var(--red)" }}>No stage run matches workflow.current_run_id — check the console.</p>;
  }
  if (!doc || !summary) {
    return (
      <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto" }}>
        <StepStepper currentStep="compliance-check" workspaceId={workspaceId} />
        {readonly && <ReadOnlyBanner workspace={workspace} />}
        <p style={{ color: "var(--faint)", marginTop: 20 }}>
          Loading the response statement and OA summary… (or none found for this run — check the console for the
          raw objects arrays).
        </p>
      </div>
    );
  }

  // Issues this run's confirm will correct automatically (CorrectionPass.needsCorrection(), mirrored on the
  // frontend) — `issues` above is already filtered to this exact stage run (o.stage_run_id === stageRun.id),
  // which is the same created_from_run_id scoping WorkflowServiceImpl.java's correctionsNeeded() uses, so no
  // further scoping is needed here.
  const autoCorrectedIds = new Set(
    issues.filter((i) => i.handling === "correction_needed" && i.status === "open").map((i) => i.issue_id)
  );
  // Confirmed 2026-12-06 from ResponseBuilder.clearedIssues() — Agent 5 warnings this review's own text says
  // are resolved; informational only (WorkflowServiceImpl.java auto-resolves them on confirm, nothing here
  // needs to ask the attorney about them).
  const clearedIssues = (stageRun.agent_specific_output?.cleared_issues as ClearedIssue[] | undefined) ?? [];
  const appliedCorrections = doc.final_assembly.applied_corrections;

  const checklist = doc.compliance_checklist;
  // 2026-12-06 — a failed article_33_check always produces exactly one Issue of issue_type
  // "amendment_beyond_scope" (ResponseBuilder.auditIssues(), confirmed), whose top-level `handling` is
  // "correction_needed" whenever any of its findings is (that Issue's own code takes correction_needed over
  // confirmation_needed over suggestion). CorrectionPass.java confirms "amendment_beyond_scope" is one of
  // the two CLAIM_ISSUES types Agent 4 auto-corrects, and its file header says confirming Agent 6 with such
  // an Issue still open starts the correction pass (Agent 4 rewords the claims, Agent 5 realigns the
  // arguments, Agent 6 rechecks once) INSTEAD of requiring the attorney to fix anything by hand first.
  //
  // 2026-12-06 (same day, second pass at this) — Daai actually ran this: the pass ran, Agent 6's recheck
  // still found the same problem, and the page kept showing the "will be corrected automatically" note and
  // leaving Done unblocked, as if clicking it again would start a second pass. It would not have: the real
  // backend NEVER starts a second correction pass (CorrectionPass.java's own doc comment: "That recheck is
  // the end of it... no second pass starts"; WorkflowServiceImpl.correctionsNeeded() explicitly refuses to
  // start one when the current run is itself already part of a correction chain). The gap: StageRun carries
  // no field here that says "this run is a correction/recheck run" (confirmed — see StageRun's own fields,
  // no task_scope), so this page can't ask the backend directly. What IS readable: when the recheck still
  // finds the issue, WorkflowServiceImpl.closeCorrection() reopens that SAME Issue object (not a new one)
  // and appends this exact, stable literal to its description: " (Still found after the correction pass's
  // recheck: not resolved.)" — that string is the one signal this page has that this specific Issue already
  // went through its one correction attempt and is not eligible for another. Matched as a literal substring,
  // not re-derived or guessed at.
  const CORRECTION_EXHAUSTED_MARKER = "Still found after the correction pass's recheck: not resolved.";
  const article33Issue = issues.find((i) => i.issue_type === "amendment_beyond_scope");
  const article33AlreadyAttempted = !!article33Issue?.description.includes(CORRECTION_EXHAUSTED_MARKER);
  const article33AutoCorrects = !!article33Issue && autoCorrectedIds.has(article33Issue.issue_id) && !article33AlreadyAttempted;

  const checks: Array<{
    key: string;
    title: string;
    subtitle: string;
    check: ComplianceArticle33Check | ComplianceThreeStepLogicCheck | ComplianceArticle26_4Check;
    quotes?: Array<{ claim_number: number; passage: string; source: string }>;
    bullets?: string[];
    action: string | null;
    autoCorrectNote?: string;
    manualFixNote?: string;
  }> = [
    {
      key: "article_33",
      title: "Added matter (Art. 33)",
      subtitle: "Amended claims vs. original disclosure",
      check: checklist.article_33_check,
      quotes: checklist.article_33_check.literal_passages,
      bullets: [...checklist.article_33_check.unsupported_features, ...checklist.article_33_check.unclear_features],
      action: checklist.article_33_check.action_required,
      autoCorrectNote:
        checklist.article_33_check.status === "failed" && article33AutoCorrects
          ? "This will be corrected automatically — clicking Done below starts one automatic pass (Agent 4 rewords the claims, Agent 5 realigns the arguments, Agent 6 rechecks once) instead of requiring a manual fix first."
          : undefined,
      // 2026-12-17 — Daai explicitly decided to drop "revisit an already-confirmed step" from the test
      // version rather than pursue a backend fix (there's genuinely no way to re-trigger Agent 3/4 from
      // here — confirmed from WorkflowServiceImpl.rerun()'s requireStageStatus restriction). This note
      // used to tell the attorney to "open Step 4 and revise the wording", but that destination is
      // read-only (see ReadOnlyBanner) and can't actually take an edit — the old "Open fix step" button
      // that went with this text was a dead end and has been removed along with it. This case is rare in
      // practice; flag it to the team for now instead of implying an in-app path that doesn't exist.
      manualFixNote:
        checklist.article_33_check.status === "failed" && article33AlreadyAttempted
          ? "The automatic correction pass already ran once for this and Agent 6's recheck still found the same problem — the backend won't start a second pass, and there's currently no way to revise an already-confirmed step from here. Flag this round to the team."
          : undefined,
    },
    {
      key: "article_26_4",
      title: "Antecedent basis clarity (Art. 26.4)",
      subtitle: "Term references and claim dependencies",
      check: checklist.article_26_4_check,
      bullets: checklist.article_26_4_check.defects.map((d) => `权利要求${d.claim_number}: ${d.problem}`),
      action: checklist.article_26_4_check.minor_fix_advice,
    },
    {
      key: "three_step_logic",
      title: "Argument-chain consistency",
      subtitle: "Distinguishing features → technical problems → rebuttals",
      check: checklist.three_step_logic_check,
      bullets: checklist.three_step_logic_check.flaw_location.map((f) => `${f.argument_unit_id} (step ${f.step}): ${f.problem}`),
      action: checklist.three_step_logic_check.optimization_suggestion,
    },
  ];
  const passingCount = checks.filter((c) => c.check.status === "passed").length;
  // A "failed" status can currently only come from article_33_check (ResponseBuilder.checklist(), confirmed
  // 2026-12-06: article_26_4_check and three_step_logic_check only ever reach "passed"/"warning", never
  // "failed" — their statuses are literally built with `defects.isEmpty() ? "passed" : "warning"` and
  // `warning || flaws.size() > 0 ? "warning" : "passed"`).
  const anyFailed = checks.some((c) => c.check.status === "failed");
  // 2026-12-06 — Daai hit a real "Added matter" FAILED check that should have been auto-correctable (see
  // article33Issue/article33AutoCorrects above). Blocking Done unconditionally on `anyFailed` (as this used
  // to) never let the attorney reach the confirm action that triggers the backend's own correction pass —
  // this mirrors the same autoCorrectedIds carve-out IssueResolutionPanel/hasUnansweredRequiredIssues
  // already give other correction_needed Issues; it was just missing here for the checklist's own status.
  const blockingFailure = anyFailed && !(checklist.article_33_check.status === "failed" && article33AutoCorrects);

  const allSectionsConfirmed = confirmedSections.amendments && confirmedSections.other_claims && confirmedSections.part_e;
  const statementBlockedReason = anyFailed
    ? "A compliance check above is failing — resolve it before the statement can be generated."
    : !allSectionsConfirmed
      ? `Confirm ${3 - Object.values(confirmedSections).filter(Boolean).length} more section(s) above.`
      : null;

  const isDocEdited = JSON.stringify(doc) !== JSON.stringify(originalDoc);
  const isSummaryEdited = JSON.stringify(summary) !== JSON.stringify(originalSummary);

  // Per the alignment doc's "编辑前的'已通过'标记不能继续代表编辑后的内容" — previously a section's
  // "Confirmed" state (confirmedSections) stayed true forever once clicked, even if the attorney kept
  // editing its text afterward, so the green "Confirmed" badge could sit next to content nobody actually
  // confirmed. Each setter below now also clears that section's confirmed flag on its own edit, so
  // "Confirmed" only ever describes the text as it reads right now, and re-confirming is genuinely required
  // (not just suggested by the "re-confirm after editing" caption) before Done unlocks again.
  function unconfirm(key: "amendments" | "other_claims" | "part_e") {
    setConfirmedSections((prev) => (prev[key] ? { ...prev, [key]: false } : prev));
  }

  function amendmentsText(): string {
    return doc!.sections.find((s) => s.section === "amendments")?.text ?? "";
  }
  function setAmendmentsText(text: string) {
    unconfirm("amendments");
    setDoc((prev) => {
      if (!prev) return prev;
      const sections = prev.sections.map((s) => (s.section === "amendments" ? { ...s, text } : s));
      return { ...prev, sections };
    });
  }
  function setOtherClaimsSummaryText(value: string) {
    unconfirm("other_claims");
    setDoc((prev) => {
      if (!prev) return prev;
      const key = prev.other_claims_reasoning.mode === "standard_summary" ? "standard_summary_text" : "selected_detailed_text";
      return { ...prev, other_claims_reasoning: { ...prev.other_claims_reasoning, [key]: value } };
    });
  }
  function setOtherClaimsMode(mode: "standard_summary" | "selected_detailed") {
    unconfirm("other_claims");
    setDoc((prev) => (prev ? { ...prev, other_claims_reasoning: { ...prev.other_claims_reasoning, mode } } : prev));
  }
  function setPartEText(rebuttal_statement: string) {
    unconfirm("part_e");
    setDoc((prev) => (prev ? { ...prev, part_e_response: { ...prev.part_e_response, rebuttal_statement } } : prev));
  }

  function confirmSection(key: "amendments" | "other_claims" | "part_e") {
    setConfirmedSections((prev) => ({ ...prev, [key]: true }));
  }

  async function handleGenerateStatement() {
    setStatementGenerated(true);
  }

  async function handleExport(
    file: "statement.pdf" | "claims-marked.pdf" | "claims-clean.pdf" | "statement.docx" | "claims-marked.docx" | "claims-clean.docx"
  ) {
    if (!workspaceId) return;
    setExportError(null);
    setExportingFile(file);
    try {
      const blob = await fetchExport(workspaceId, file);
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setExportError(message);
      showToast(message, "error");
    } finally {
      setExportingFile(null);
    }
  }

  async function handleDone() {
    // doc/summary are guaranteed non-null by the render-time guard above, but TS can't see across that from
    // inside this closure — narrow again here rather than asserting.
    if (!workspaceId || !stageRun || !doc || !summary) return;
    setBusy(true);
    setConfirmError(null);
    try {
      const changes: unknown[] = [];
      if (isDocEdited) {
        changes.push({ operation: "update", object_type: "document", object_id: doc.document_id, object: doc });
      }
      if (isSummaryEdited) {
        changes.push({
          operation: "update",
          object_type: "oa_summary",
          object_id: summary.oa_summary_id,
          object: summary,
        });
      }
      await postDecision(workspaceId, {
        stage_run_id: stageRun.id,
        decision: "approve",
        // No decision_details: approve() auto-fills statement_edit/modify for this gate when changes is
        // non-empty and decision_details is omitted (see WorkflowServiceImpl.java's approve()).
        ...(changes.length > 0 ? { changes } : {}),
        issue_resolutions: buildIssueResolutions(issues, issueResolutions, autoCorrectedIds),
      });
      // NOT independently confirmed: what workspace_status/current_stage look like after the LAST stage's
      // approve() — every earlier step's Confirm & Continue always led to another stage, so ProcessingPage
      // (which just waits for workspace_status === "waiting_for_user") is reused here too. If the pipeline
      // is actually done at this point this may need its own "Submitted" screen instead — revisit once this
      // is tested live.
      window.location.href = `/workspaces/${workspaceId}/processing`;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setConfirmError(message);
      showToast(message, "error");
    } finally {
      setBusy(false);
    }
  }

  const doneBlockedReason = blockingFailure
    ? "A compliance check above is failing — fix it before this round can be submitted."
    : !allSectionsConfirmed
      ? "Confirm all 3 supplementary sections above before finishing."
      : hasUnansweredRequiredIssues(issues, issueResolutions, autoCorrectedIds)
        ? "Resolve all the issues flagged above (pick Resolved / Accept risk / Dismiss and explain why) before continuing."
        : null;

  return (
    <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
      <StepStepper currentStep="compliance-check" workspaceId={workspaceId} />
      {/* done=1 (set only by ProcessingPage when workspace_status is actually completed/submitted — see its
          2026-12-06 comment) means the round is genuinely finished, not just "attorney clicked back to look
          at a completed step" — a different situation from ReadOnlyBanner's "viewing a previous step", so it
          gets its own banner instead of being folded into that one's wording. */}
      {isDone ? (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "10px 16px",
            background: "var(--green-soft)",
            border: "1px solid var(--green)",
            borderRadius: 8,
            fontSize: 13,
          }}
        >
          <span>✓ This OA round is complete — nothing further to confirm here.</span>
          <button
            type="button"
            onClick={() => navigate("/cases")}
            style={{ fontWeight: 600, whiteSpace: "nowrap", marginLeft: 16, background: "none", border: "none", padding: 0, color: "var(--green)", cursor: "pointer", font: "inherit" }}
          >
            Back to Cases →
          </button>
        </div>
      ) : (
        readonly && <ReadOnlyBanner workspace={workspace} />
      )}
      <div>
        <h2 style={{ fontSize: 24, marginBottom: 4 }}>Compliance Check &amp; Output</h2>
        <p style={{ color: "var(--muted)", marginTop: 0 }}>
          Every check runs against the amended claims and the assembled argument. The three filing documents
          unlock once nothing is flagged.
        </p>
      </div>

      <IssueResolutionPanel
        issues={issues}
        resolutions={issueResolutions}
        onChange={(issueId, patch) =>
          setIssueResolutions((prev) => ({ ...prev, [issueId]: { ...(prev[issueId] ?? { status: null, summary: "" }), ...patch } }))
        }
        readonly={readonly}
        autoCorrectedIds={autoCorrectedIds}
      />

      <section className="ui-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div className="ui-card__header" style={{ marginBottom: 0 }}>
            <span className="ui-icon-badge ui-icon-badge-blue">
              <CheckCircleIcon size={16} />
            </span>
            <div>
              <h3 style={{ fontSize: 14, margin: 0 }}>Formal checks</h3>
              <span style={{ fontSize: 11.5, color: "var(--faint)" }}>Article 33 / 26.4 / argument-chain</span>
            </div>
          </div>
          <Pill tone={passingCount === checks.length ? "green" : "amber"} dot>
            {passingCount} / {checks.length} passing
          </Pill>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {checks.map(({ key, ...c }) => (
            <ChecklistRow key={key} {...c} />
          ))}
        </div>
      </section>

      <section className="ui-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
          <div className="ui-card__header" style={{ marginBottom: 0 }}>
            <span className="ui-icon-badge ui-icon-badge-purple">
              <DescriptionIcon size={16} />
            </span>
            <h3 style={{ fontSize: 14, margin: 0 }}>Supplementary content</h3>
          </div>
          <Pill tone={allSectionsConfirmed ? "green" : "muted"} dot>
            {Object.values(confirmedSections).filter(Boolean).length} / 3 confirmed
          </Pill>
        </div>
        <p style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 14px" }}>
          Generated from the confirmed claims and arguments. Edit any of the three sections below, then confirm
          each one.
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <SupplementarySection
            number="6.1"
            title="Amendment statement"
            titleId={amendmentsTitleId}
            description="Each amendment to the claim set and the paragraph it is based on."
            confirmed={confirmedSections.amendments}
            readonly={readonly}
            onConfirm={() => confirmSection("amendments")}
          >
            <ScrollableTextarea value={amendmentsText()} onChange={setAmendmentsText} readonly={readonly} labelledBy={amendmentsTitleId} />
          </SupplementarySection>

          <SupplementarySection
            number="6.2"
            title="Inventiveness of the remaining claims"
            titleId={otherClaimsTitleId}
            description="One short passage per other claim, or a standard summary covering all of them."
            confirmed={confirmedSections.other_claims}
            readonly={readonly}
            onConfirm={() => confirmSection("other_claims")}
          >
            {doc.other_claims_reasoning.claims_table.length === 0 ? (
              <p style={{ fontSize: 12.5, color: "var(--faint)", margin: 0 }}>No other claims to argue in this round.</p>
            ) : (
              <>
                {/* Segmented control (buttons.css) in place of two independently-recolored buttons — see
                    that file's header comment. aria-pressed still carries the forms guide's non-color cue. */}
                <div className="segmented" style={{ marginBottom: 10 }}>
                  {(["standard_summary", "selected_detailed"] as const).map((mode) => {
                    const selected = doc.other_claims_reasoning.mode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        className="segmented__option"
                        onClick={() => !readonly && setOtherClaimsMode(mode)}
                        disabled={readonly}
                        aria-pressed={selected}
                      >
                        {mode === "standard_summary" ? "Standard summary" : "Selected claims, detailed"}
                      </button>
                    );
                  })}
                </div>
                <ScrollableTextarea
                  value={
                    doc.other_claims_reasoning.mode === "standard_summary"
                      ? doc.other_claims_reasoning.standard_summary_text
                      : doc.other_claims_reasoning.selected_detailed_text
                  }
                  onChange={setOtherClaimsSummaryText}
                  readonly={readonly}
                  labelledBy={otherClaimsTitleId}
                />
              </>
            )}
          </SupplementarySection>

          <SupplementarySection
            number="6.3"
            title="Reply to the examiner's other objections"
            titleId={partETitleId}
            description="Point-by-point reply to anything the OA raised outside novelty/inventiveness (clarity, support, specification defects)."
            confirmed={confirmedSections.part_e}
            readonly={readonly || !doc.part_e_response.is_active}
            onConfirm={() => confirmSection("part_e")}
          >
            {!doc.part_e_response.is_active ? (
              <p style={{ fontSize: 12.5, color: "var(--ink2)", margin: 0, fontStyle: "italic" }}>
                {doc.part_e_response.rebuttal_statement}
              </p>
            ) : (
              <ScrollableTextarea value={doc.part_e_response.rebuttal_statement} onChange={setPartEText} readonly={readonly} labelledBy={partETitleId} />
            )}
          </SupplementarySection>
        </div>
      </section>

      <section className="ui-card">
        <div className="ui-card__header">
          <span className="ui-icon-badge ui-icon-badge-green">
            <DownloadIcon size={15} />
          </span>
          <h3 style={{ fontSize: 14, margin: 0 }}>Generate &amp; download</h3>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <FileRow
            badge="PDF · DOCX"
            title="意见陈述书 (Statement of Opinion)"
            description="The formal arguments above, composed into one filing-ready text."
          >
            {statementGenerated ? (
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => handleExport("statement.pdf")} disabled={exportingFile !== null}>
                  {exportingFile !== "statement.pdf" && <DownloadIcon size={15} />}
                  {exportingFile === "statement.pdf" ? "Rendering…" : "PDF"}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => handleExport("statement.docx")} disabled={exportingFile !== null}>
                  {exportingFile !== "statement.docx" && <DownloadIcon size={15} />}
                  {exportingFile === "statement.docx" ? "Rendering…" : "Word"}
                </button>
              </div>
            ) : (
              <ConfirmContinueButton onClick={handleGenerateStatement} busy={false} blockedReason={statementBlockedReason} label="Generate" />
            )}
          </FileRow>
          <p style={{ fontSize: 11.5, color: "var(--faint)", margin: "-4px 0 2px" }}>
            The two files below come from Step 4 and are ready immediately:
          </p>
          <FileRow
            badge="PDF · DOCX"
            title="修改对照页 (Claims Comparison Page, redline)"
            description="Additions underlined, deletions struck through."
          >
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={() => handleExport("claims-marked.pdf")} disabled={exportingFile !== null}>
                {exportingFile !== "claims-marked.pdf" && <DownloadIcon size={15} />}
                {exportingFile === "claims-marked.pdf" ? "Rendering…" : "PDF"}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => handleExport("claims-marked.docx")} disabled={exportingFile !== null}>
                {exportingFile !== "claims-marked.docx" && <DownloadIcon size={15} />}
                {exportingFile === "claims-marked.docx" ? "Rendering…" : "Word"}
              </button>
            </div>
          </FileRow>
          <FileRow
            badge="PDF · DOCX"
            title="修改替换页 (Claims Replacement Page, clean)"
            description="Clean final claims text, ready to file."
          >
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={() => handleExport("claims-clean.pdf")} disabled={exportingFile !== null}>
                {exportingFile !== "claims-clean.pdf" && <DownloadIcon size={15} />}
                {exportingFile === "claims-clean.pdf" ? "Rendering…" : "PDF"}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => handleExport("claims-clean.docx")} disabled={exportingFile !== null}>
                {exportingFile !== "claims-clean.docx" && <DownloadIcon size={15} />}
                {exportingFile === "claims-clean.docx" ? "Rendering…" : "Word"}
              </button>
            </div>
          </FileRow>
        </div>
        {exportError && <p style={{ color: "var(--red)", fontSize: 13, marginTop: 10 }}>{exportError}</p>}
      </section>

      {/* Only non-empty on the recheck run after a correction pass (ResponseBuilder.java/
          WorkflowServiceImpl.java, confirmed 2026-12-06) — an audit trail of what the pass actually changed,
          separate from the editable sections above so it reads as "what happened automatically", not as
          something to re-edit here. */}
      {(appliedCorrections.length > 0 || clearedIssues.length > 0) && (
        <details className="ui-details">
          <summary>
            <span className="ui-details__title-text" style={{ flex: 1 }}>
              Automatic correction pass — what changed
            </span>
            <span className="ui-details__chevron" aria-hidden="true" />
          </summary>
          <div className="ui-details__body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {appliedCorrections.map((c, i) => (
              <div key={i} style={{ fontSize: 12.5 }}>
                <strong>{c.section}</strong> (issue {c.issue_id}): replaced "{c.replaced}" with "{c.with}"
              </div>
            ))}
            {clearedIssues.map((c) => (
              <div key={c.issue_id} style={{ fontSize: 12.5, color: "var(--ink2)" }}>
                Cleared {c.issue_id} ({c.argument_unit_id}): {c.review}
              </div>
            ))}
          </div>
        </details>
      )}

      {claimSet && (
        <details className="ui-details">
          <summary>
            <span className="ui-details__title-text" style={{ flex: 1 }}>
              Final claims being submitted
              {/* version_label (confirmed field) — this is specifically the "final_for_response" claim set,
                  not Step4's draft one, so the label makes that distinction visible per §6's "比较基准必须
                  清楚" rather than leaving two differently-scoped claim sets looking interchangeable. */}
              <span style={{ fontFamily: "var(--mono)", fontWeight: 400, fontSize: 11.5, color: "var(--faint)", marginLeft: 8 }}>
                {claimSet.version_label}
              </span>
            </span>
            <span className="ui-details__chevron" aria-hidden="true" />
          </summary>
          <div className="ui-details__body">
            <pre style={{ fontSize: 13, lineHeight: 2, whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0 }}>
              {claimSet.clean_claims_text}
            </pre>
          </div>
        </details>
      )}

      <details className="ui-details">
        <summary>
          <span id={oaSummaryTitleId} className="ui-details__title-text" style={{ flex: 1 }}>
            OA summary (carried forward to the next round)
          </span>
          <span className="ui-details__chevron" aria-hidden="true" />
        </summary>
        <div className="ui-details__body">
          {/* Structured recap, per the alignment doc's §6 "OA摘要保存重要业务信息...显示...重要修改、关键
              争辩立场...已采用与仅作储备分别表达" — previously this accordion showed only summary_text (free
              text), leaving all of OaSummaryBody's own structured fields unused. These four groups are read
              straight from confirmed fields (none of this is invented): examiner_position_summaries already
              carries a human-written `summary` string per route; submitted_arguments flattens its own
              feature/problem text (no claim-number lookup needed, since Step6 doesn't load claim objects);
              adopted_amendments and reserved_features have no readable text fields of their own (just object
              ids), so those two are shown as counts rather than guessed-at per-claim labels. reserved_features
              is confirmed to always be empty at this stage (ResponseBuilder.summary() leaves it for a LATER
              round's examiner response to populate) — shown as "0" with that explained, not hidden, so
              "adopted" and "reserved" visibly read as two different buckets even before the second one is
              ever populated. */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 12 }}>
            {summary.examiner_position_summaries.length > 0 && (
              <div>
                <span style={{ fontSize: 10.5, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.3 }}>
                  Key examiner positions ({summary.examiner_position_summaries.length})
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
                  {summary.examiner_position_summaries.map((p, i) => (
                    <div key={p.route_id + i} style={{ fontSize: 12, color: "var(--ink2)", background: "var(--surface)", borderRadius: 6, padding: "6px 10px" }}>
                      <span style={{ fontFamily: "var(--mono)", fontWeight: 700, color: "var(--blue)" }}>{p.route_id}</span> — {p.summary}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {summary.submitted_arguments.length > 0 && (
              <div>
                <span style={{ fontSize: 10.5, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.3 }}>
                  Submitted arguments ({summary.submitted_arguments.length})
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
                  {summary.submitted_arguments.map((a, i) => (
                    <div key={a.argument_unit_id + i} style={{ fontSize: 12, color: "var(--ink2)", background: "var(--surface)", borderRadius: 6, padding: "6px 10px" }}>
                      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 3 }}>
                        <span style={{ fontFamily: "var(--mono)", fontWeight: 700, color: "var(--blue)" }}>{a.route_id}</span>
                        <Pill tone={a.examiner_problem === "rebut_examiner_issue" ? "blue" : "amber"}>
                          {a.examiner_problem === "rebut_examiner_issue" ? "Rebutted" : "Adopted the examiner's issue"}
                        </Pill>
                      </div>
                      {a.distinguishing_features.length > 0 && <div>Features: {a.distinguishing_features.join("; ")}</div>}
                      {a.technical_problems.length > 0 && <div>Problems solved: {a.technical_problems.join("; ")}</div>}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, color: "var(--ink2)" }}>
                <strong>{summary.adopted_amendments.length}</strong> adopted amendment(s) carried into the final claim set
              </span>
              <span style={{ fontSize: 12, color: "var(--faint)" }} title="Populated once a later OA round's examiner response comes back — always empty at this stage.">
                <strong>{summary.reserved_features.length}</strong> feature(s) reserved for a later round
              </span>
            </div>
          </div>
          <label style={{ fontSize: 10.5, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.3 }}>
            Summary text (editable)
          </label>
          <ScrollableTextarea
            value={summary.summary_text}
            onChange={(t) => setSummary((prev) => (prev ? { ...prev, summary_text: t } : prev))}
            readonly={readonly}
            labelledBy={oaSummaryTitleId}
          />
        </div>
      </details>

      {confirmError && <p style={{ color: "var(--red)", fontSize: 13 }}>{confirmError}</p>}

      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
        <button type="button" className="btn btn-secondary" onClick={() => navigate(`/workspaces/${workspaceId}/step5?readonly=1`)}>
          ← Previous Step
        </button>
        {!readonly && <ConfirmContinueButton onClick={handleDone} busy={busy} blockedReason={doneBlockedReason} label="Done" busyLabel="Submitting…" />}
      </div>
    </div>
  );
}

function ChecklistRow({
  title,
  subtitle,
  check,
  quotes,
  bullets,
  action,
  autoCorrectNote,
  manualFixNote,
}: {
  title: string;
  subtitle: string;
  check: ComplianceArticle33Check | ComplianceThreeStepLogicCheck | ComplianceArticle26_4Check;
  quotes?: Array<{ claim_number: number; passage: string; source: string }>;
  bullets?: string[];
  action: string | null;
  autoCorrectNote?: string;
  manualFixNote?: string;
}) {
  const status = check.status as CheckStatus;
  const Icon = STATUS_ICON[status];
  const detail =
    "basis_description" in check
      ? check.basis_description
      : "logic_closed_loop_description" in check
        ? check.logic_closed_loop_description
        : check.clarity_description;

  // Native <details>/<summary> accordion (modern-web-guidance's `accordion` guide) in place of the previous
  // button+useState toggle: the browser owns the open/closed state (so Cmd/Ctrl-F find-in-page can jump
  // straight to a collapsed defect even though it's hidden, which content-visibility supports and
  // display:none would not), and no onClick/aria-expanded bookkeeping is needed. defaultOpen is uncontrolled
  // — the attorney can still collapse a failing check or reopen a passed one same as before.
  return (
    <details
      className="ui-details"
      open={status !== "passed"}
      style={{ ["--acc-border" as string]: STATUS_COLOR[status], ["--acc-bg" as string]: STATUS_BG[status] }}
    >
      <summary>
        <Icon size={18} color={STATUS_COLOR[status]} />
        <div className="ui-details__title">
          <div className="ui-details__title-text">{title}</div>
          <div className="ui-details__subtitle">{subtitle}</div>
        </div>
        <span className="ui-details__badge" style={{ color: STATUS_COLOR[status] }}>
          {STATUS_LABEL[status]}
        </span>
        <span className="ui-details__chevron" aria-hidden="true" />
      </summary>
      <div className="ui-details__body">
        <p style={{ fontSize: 12.5, color: "var(--ink2)", margin: 0 }}>{detail}</p>
        {bullets && bullets.length > 0 && (
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "var(--ink2)" }}>
            {bullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        )}
        {quotes && quotes.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {quotes.map((q, i) => (
              <div key={i} style={{ background: "var(--card)", border: "1px solid var(--rule2)", borderRadius: 6, padding: "8px 10px", fontSize: 12, color: "var(--ink2)" }}>
                原说明书第{q.source}段：“{q.passage}”
              </div>
            ))}
          </div>
        )}
        {action && <p style={{ fontSize: 12.5, color: STATUS_COLOR[status], margin: 0, fontWeight: 600 }}>{action}</p>}
        {autoCorrectNote && (
          <p style={{ fontSize: 12, color: "var(--blue)", background: "var(--blue-soft)", borderRadius: 6, padding: "8px 10px", margin: 0 }}>
            ⟳ {autoCorrectNote}
          </p>
        )}
        {manualFixNote && (
          <p style={{ fontSize: 12, color: STATUS_COLOR[status], background: STATUS_BG[status], borderRadius: 6, padding: "8px 10px", margin: 0 }}>
            ⚠ {manualFixNote}
          </p>
        )}
      </div>
    </details>
  );
}

function SupplementarySection({
  number,
  title,
  titleId,
  description,
  confirmed,
  readonly,
  onConfirm,
  children,
}: {
  number: string;
  title: string;
  titleId: string;
  description: string;
  confirmed: boolean;
  readonly: boolean;
  onConfirm: () => void;
  children: ReactNode;
}) {
  return (
    <div style={{ border: "1px solid var(--rule)", borderRadius: 8, padding: 14 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 2 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: "var(--faint)" }}>{number}</span>
        {/* id referenced by this section's textarea's aria-labelledby (forms guide: prefer an existing
            visible label over aria-label) instead of adding a redundant hidden <label>. */}
        <span id={titleId} style={{ fontSize: 13, fontWeight: 700 }}>{title}</span>
      </div>
      <p style={{ fontSize: 11.5, color: "var(--muted)", margin: "0 0 10px" }}>{description}</p>
      {children}
      {!readonly && (
        <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 10 }}>
          <button
            type="button"
            className={confirmed ? "btn btn-sm" : "btn btn-secondary btn-sm"}
            onClick={onConfirm}
            disabled={confirmed}
            style={confirmed ? { background: "var(--green-soft)", borderColor: "var(--green)", color: "var(--green)" } : undefined}
          >
            {confirmed && <CheckCircleIcon size={13} />} {confirmed ? "Confirmed" : "Confirm this section"}
          </button>
          <span style={{ fontSize: 11, color: "var(--faint)" }}>
            Editable in place — editing this section clears its confirmation; re-confirm before Done.
          </span>
        </div>
      )}
    </div>
  );
}

// Fixed max-height + its own scrollbar, so a long generated passage doesn't blow out the whole card — Daai's
// 2026-11-30 feedback: long text sections should scroll in place instead of taking over the page.
function ScrollableTextarea({
  value,
  onChange,
  readonly,
  labelledBy,
}: {
  value: string;
  onChange: (v: string) => void;
  readonly: boolean;
  // forms guide: "DO always associate <label> with its input" — points at an existing visible heading
  // (SupplementarySection's title, or the <summary> below) rather than a new, visually-duplicated <label>.
  labelledBy: string;
}) {
  return (
    <textarea
      aria-labelledby={labelledBy}
      value={value}
      onChange={(e) => !readonly && onChange(e.target.value)}
      disabled={readonly}
      style={{
        width: "100%",
        boxSizing: "border-box",
        maxHeight: 220,
        minHeight: 90,
        overflowY: "auto",
        border: "1px solid var(--rule)",
        borderRadius: 6,
        padding: "9px 11px",
        fontFamily: "inherit",
        fontSize: 13,
        lineHeight: 1.75,
        resize: "vertical",
      }}
    />
  );
}

function FileRow({
  badge,
  title,
  description,
  children,
}: {
  badge: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, border: "1px solid var(--rule)", borderRadius: 8, padding: "12px 14px" }}>
      {/* Document icon + the format badge, replacing the old plain-text-only "PDF" box — reads as a file
          at a glance instead of needing the label to be read first. */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 36,
          height: 36,
          borderRadius: 8,
          background: "var(--blue-soft)",
          color: "var(--blue)",
          flexShrink: 0,
        }}
      >
        <DescriptionIcon size={18} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>{title}</span>
          <span style={{ fontSize: 10, fontWeight: 700, color: "var(--muted)", border: "1px solid var(--rule)", borderRadius: 4, padding: "1px 5px" }}>
            {badge}
          </span>
        </div>
        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{description}</div>
      </div>
      {children}
    </div>
  );
}
