// Step 1, pre-parse: upload OA + Application (+ optional cited references), then create the
// application case and OA workspace, then kick off polling and route to /workspaces/:id/step1.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { createApplicationCase, createOaWorkspace, uploadFile } from "../api/client";

export function UploadFilesPage() {
  const navigate = useNavigate();
  const [applicationFile, setApplicationFile] = useState<File | null>(null);
  const [officeActionFile, setOfficeActionFile] = useState<File | null>(null);
  const [evidenceFiles, setEvidenceFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    if (!applicationFile || !officeActionFile) {
      setError("Application and First Office Action are both required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const applicationFileId = await uploadFile(applicationFile);
      const officeActionFileId = await uploadFile(officeActionFile);
      const evidenceFileIds = await Promise.all(evidenceFiles.map(uploadFile));

      const applicationCase = await createApplicationCase({
        base_application_file_ids: [applicationFileId],
      });
      const workspace = await createOaWorkspace(applicationCase.application_case_id, {
        office_action_file_id: officeActionFileId,
        patent_evidence_file_ids: evidenceFileIds,
      });

      navigate(`/workspaces/${workspace.oa_workspace_id}/processing`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto" }}>
      <h2 style={{ fontSize: 24 }}>Upload Case Materials</h2>
      <p style={{ color: "var(--muted)" }}>
        Required: First Office Action + Application. Cited references are optional — upload as many as you have.
      </p>

      <label style={{ display: "block", marginTop: 24 }}>
        First Office Action (OA1) — required PDF
        <input type="file" accept="application/pdf" onChange={(e) => setOfficeActionFile(e.target.files?.[0] ?? null)} />
      </label>

      <label style={{ display: "block", marginTop: 16 }}>
        Application (abstract, claims, description) — required PDF
        <input type="file" accept="application/pdf" onChange={(e) => setApplicationFile(e.target.files?.[0] ?? null)} />
      </label>

      <label style={{ display: "block", marginTop: 16 }}>
        Cited references — optional, multiple
        <input
          type="file"
          accept="application/pdf"
          multiple
          onChange={(e) => setEvidenceFiles(Array.from(e.target.files ?? []))}
        />
      </label>

      {error && <p style={{ color: "var(--red)" }}>{error}</p>}

      <button onClick={handleConfirm} disabled={busy} style={{ marginTop: 24, padding: "10px 20px" }}>
        {busy ? "Uploading…" : "Confirm & Continue →"}
      </button>
    </div>
  );
}
