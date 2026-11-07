// Placeholder list page. Real data source: GET /v1/application-cases/{id} per case — there is no
// "list all my cases" endpoint confirmed in the gateway routes yet (only create + get-by-id).
// Flag this to backend before building the real version: the Figma design assumes a list view.
import { useNavigate } from "react-router-dom";

export function CaseManagementPage() {
  const navigate = useNavigate();
  return (
    <div style={{ padding: 32, maxWidth: 1400, margin: "0 auto" }}>
      <h1 style={{ fontSize: 24 }}>Cases</h1>
      <p style={{ color: "var(--muted)" }}>Pick a case and continue its response. History opens in a side panel.</p>
      <button onClick={() => navigate("/cases/new/upload")} style={{ marginTop: 16, padding: "8px 16px" }}>
        + New Case
      </button>
      {/* TODO: render the real case list once GET /v1/application-cases (list) exists */}
    </div>
  );
}
