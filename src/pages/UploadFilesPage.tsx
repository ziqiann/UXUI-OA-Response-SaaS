// Step 0: upload OA + Application (+ optional cited references), then create the application case
// and OA workspace, then route to the Processing screen. Layout matches the artimuth Figma design:
// a 3-column spread (case info / required uploads / optional cited references) under the pipeline
// stepper, with "Upload Files" as a leading unnumbered step before the 6 numbered pipeline steps.
//
// NOTE on the "Case bibliographic info" panel (Docket No. / App. No. / 发明名称): there is no confirmed
// backend field to send these to yet — POST /v1/application-cases only takes base_application_file_ids
// (see CreateApplicationCaseRequest). Agent 1 re-derives the real application number and invention title
// from the uploaded files anyway (see Step1's "Prosecution stage" panel). So these three fields are kept
// as local, optional notes for the user's own reference only; they are NOT sent anywhere yet. If the
// Case Management screen ends up wanting a user-supplied docket number, wire it in there once that
// screen's real API contract is confirmed.
import { useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { StepStepper } from "../components/StepStepper";
import { createApplicationCase, createOaWorkspace, uploadFile } from "../api/client";
import { useToast } from "../components/Toast";
import { recordCaseHistory } from "../lib/caseHistory";

interface CitedReferenceRow {
  id: number;
  publicationNumber: string;
  file: File | null;
}

let nextRowId = 1;

export function UploadFilesPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  // Local-only case metadata — see file header note above.
  const [docketNo, setDocketNo] = useState("");
  const [appNo, setAppNo] = useState("");
  const [inventionTitle, setInventionTitle] = useState("");

  const [officeActionFile, setOfficeActionFile] = useState<File | null>(null);
  const [applicationFile, setApplicationFile] = useState<File | null>(null);
  const [citedRefs, setCitedRefs] = useState<CitedReferenceRow[]>([
    { id: nextRowId++, publicationNumber: "", file: null },
    { id: nextRowId++, publicationNumber: "", file: null },
  ]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function addReferenceRow() {
    setCitedRefs((rows) => [...rows, { id: nextRowId++, publicationNumber: "", file: null }]);
  }

  function removeReferenceRow(id: number) {
    setCitedRefs((rows) => rows.filter((r) => r.id !== id));
  }

  function updateReferenceRow(id: number, patch: Partial<CitedReferenceRow>) {
    setCitedRefs((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  async function handleConfirm() {
    if (!applicationFile || !officeActionFile) {
      setError("Application and First Office Action are both required.");
      showToast("Application and First Office Action are both required.", "error");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const applicationFileId = await uploadFile(applicationFile);
      const officeActionFileId = await uploadFile(officeActionFile);
      const evidenceFiles = citedRefs.map((r) => r.file).filter((f): f is File => f !== null);
      const evidenceFileIds = await Promise.all(evidenceFiles.map(uploadFile));

      const applicationCase = await createApplicationCase({
        base_application_file_ids: [applicationFileId],
      });
      const workspace = await createOaWorkspace(applicationCase.application_case_id, {
        office_action_file_id: officeActionFileId,
        patent_evidence_file_ids: evidenceFileIds,
      });

      // Initial entry so the Cases page's "Recent cases" list shows it immediately, even before Agent 1
      // has run (inventionTitle/appNo here are the attorney's own local notes — see the file header note
      // on why those two fields aren't sent to the backend; AppHeader overwrites this with the backend's
      // own confirmed invention_title/application_number_display the moment Agent 1 has produced them).
      recordCaseHistory({
        workspaceId: workspace.oa_workspace_id,
        applicationCaseId: applicationCase.application_case_id,
        inventionTitle: inventionTitle || "(untitled)",
        applicationNumber: appNo,
        currentStage: "upload",
        workspaceStatus: workspace.workspace_status,
      });

      navigate(`/workspaces/${workspace.oa_workspace_id}/processing`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      showToast(message, "error");
    } finally {
      setBusy(false);
    }
  }

  const labelStyle: CSSProperties = {
    fontSize: 11,
    color: "var(--faint)",
    textTransform: "uppercase",
    letterSpacing: 0.4,
    display: "block",
    marginBottom: 6,
  };
  const inputStyle: CSSProperties = {
    width: "100%",
    padding: "10px 12px",
    border: "1px solid var(--rule)",
    borderRadius: 6,
    fontSize: 14,
    marginBottom: 16,
  };
  const panelStyle: CSSProperties = {
    border: "1px solid var(--rule)",
    borderRadius: 10,
    padding: 20,
    background: "var(--white)",
  };

  return (
    <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto" }}>
      <StepStepper currentStep="upload" />

      <span
        style={{
          display: "inline-block",
          padding: "6px 14px",
          borderRadius: 999,
          background: "var(--rule2)",
          fontSize: 13,
          fontWeight: 600,
          marginTop: 8,
        }}
      >
        Setup · OA1
      </span>

      <h2 style={{ fontSize: 24, marginTop: 16, marginBottom: 4 }}>Upload Case Materials</h2>
      <p style={{ color: "var(--muted)", marginTop: 0 }}>
        Required: First Office Action + Application. Cited references are optional — upload as many as you have.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1.2fr", gap: 20, marginTop: 24, alignItems: "start" }}>
        {/* Case bibliographic info */}
        <section style={panelStyle}>
          <p style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 0 }}>
            Case bibliographic info
          </p>
          <label style={labelStyle}>Docket No.</label>
          <input style={inputStyle} placeholder="e.g. ATT-2024-0187" value={docketNo} onChange={(e) => setDocketNo(e.target.value)} />
          <label style={labelStyle}>App. No.</label>
          <input style={inputStyle} placeholder="e.g. 202311594345.8" value={appNo} onChange={(e) => setAppNo(e.target.value)} />
          <label style={labelStyle}>发明名称</label>
          <input
            style={{ ...inputStyle, marginBottom: 0 }}
            placeholder="发明名称"
            value={inventionTitle}
            onChange={(e) => setInventionTitle(e.target.value)}
          />
        </section>

        {/* Required uploads */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <UploadBox
            heading="First Office Action (OA1)"
            kicker="REQUIRED (PDF)"
            file={officeActionFile}
            onPick={setOfficeActionFile}
          />
          <UploadBox
            heading="Application (abstract, claims, description)"
            kicker="REQUIRED (PDF)"
            file={applicationFile}
            onPick={setApplicationFile}
          />
        </div>

        {/* Optional cited references — 2026-12-25: restyled per Daai's screenshot note to match the two
            required UploadBox panels at left (same bordered/padded card, same "KICKER" + "(PDF)" labeling
            pattern, same "Click to upload" wording) instead of the bare text-input-plus-small-button row
            this used to be. */}
        <section style={panelStyle}>
          <p style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 0 }}>
            Optional cited references, as many as this OA cites
          </p>
          {citedRefs.map((row) => (
            <div
              key={row.id}
              style={{
                border: "1px solid var(--rule)",
                borderRadius: 10,
                padding: 16,
                background: "var(--white)",
                marginBottom: 12,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                <p style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.4, margin: "0 0 8px" }}>
                  Cited reference · optional (PDF)
                </p>
                <button
                  onClick={() => removeReferenceRow(row.id)}
                  aria-label="Remove reference"
                  style={{ border: "none", background: "transparent", cursor: "pointer", fontSize: 16, color: "var(--faint)", lineHeight: 1 }}
                >
                  ✕
                </button>
              </div>
              <input
                style={{ ...inputStyle, marginBottom: 10 }}
                placeholder="公开号，如CN110974227A（PDF）"
                value={row.publicationNumber}
                onChange={(e) => updateReferenceRow(row.id, { publicationNumber: e.target.value })}
              />
              <input
                type="file"
                accept="application/pdf"
                id={`cited-ref-file-${row.id}`}
                style={{ display: "none" }}
                onChange={(e) => updateReferenceRow(row.id, { file: e.target.files?.[0] ?? null })}
              />
              <label
                htmlFor={`cited-ref-file-${row.id}`}
                style={{
                  display: "inline-block",
                  padding: "10px 16px",
                  border: "1px solid var(--rule)",
                  borderRadius: 6,
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  background: row.file ? "var(--blue-soft)" : "transparent",
                  color: row.file ? "var(--blue)" : "inherit",
                }}
              >
                {row.file ? "✓ " + truncate(row.file.name) : "Click to upload"}
              </label>
            </div>
          ))}
          <button
            onClick={addReferenceRow}
            style={{
              padding: "8px 14px",
              borderRadius: 999,
              border: "1px solid var(--rule)",
              background: "transparent",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: 600,
              marginTop: 4,
            }}
          >
            + Add reference
          </button>
        </section>
      </div>

      {error && <p style={{ color: "var(--red)", marginTop: 20 }}>{error}</p>}

      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 32 }}>
        <button type="button" className="btn btn-secondary" disabled>
          ← Previous Step
        </button>
        <button type="button" className="btn btn-primary" onClick={handleConfirm} disabled={busy}>
          {busy ? "Uploading…" : "Confirm & Continue →"}
        </button>
      </div>
    </div>
  );
}

function truncate(name: string, max = 18): string {
  return name.length > max ? name.slice(0, max - 1) + "…" : name;
}

function UploadBox({
  heading,
  kicker,
  file,
  onPick,
}: {
  heading: string;
  kicker: string;
  file: File | null;
  onPick: (file: File | null) => void;
}) {
  const inputId = `upload-${heading.replace(/\W+/g, "-")}`;
  return (
    <div
      style={{
        border: "1px solid var(--rule)",
        borderRadius: 10,
        padding: 20,
        background: "var(--white)",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 16,
      }}
    >
      <div>
        <p style={{ fontSize: 11, color: "var(--faint)", textTransform: "uppercase", letterSpacing: 0.4, margin: "0 0 6px" }}>
          {kicker}
        </p>
        <p style={{ fontWeight: 600, fontSize: 15, margin: 0 }}>{heading}</p>
        {file && <p style={{ fontSize: 12, color: "var(--blue)", marginTop: 6 }}>✓ {file.name}</p>}
      </div>
      <input
        type="file"
        accept="application/pdf"
        id={inputId}
        style={{ display: "none" }}
        onChange={(e) => onPick(e.target.files?.[0] ?? null)}
      />
      <label
        htmlFor={inputId}
        style={{
          padding: "10px 16px",
          border: "1px solid var(--rule)",
          borderRadius: 6,
          fontWeight: 600,
          fontSize: 13,
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
      >
        Click to upload
      </label>
    </div>
  );
}
