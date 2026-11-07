// Placeholder — there is no real login endpoint in the backend yet (api-gateway only permits
// /v1/auth/** in SecurityConfig, nothing is implemented behind it; the only way to get a token
// today is the backend's scripts/mint-dev-jwt.sh). Build the UI now from the Claude Design
// prompt, but wire it up once a real auth endpoint exists — for now this just navigates to /cases.
import { useNavigate } from "react-router-dom";

export function SignInPage() {
  const navigate = useNavigate();
  return (
    <div style={{ display: "grid", placeItems: "center", minHeight: "100vh" }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          navigate("/cases");
        }}
        style={{ width: 420, padding: 32, border: "1px solid var(--rule)", borderRadius: 12, background: "#fff" }}
      >
        <h1 style={{ fontSize: 24, margin: 0 }}>Sign in</h1>
        <p style={{ color: "var(--muted)", fontSize: 14 }}>Patent OA response workspace</p>
        <label style={{ display: "block", marginTop: 24, fontSize: 14 }}>
          Email
          <input type="email" style={{ display: "block", width: "100%", marginTop: 6, padding: 8 }} />
        </label>
        <label style={{ display: "block", marginTop: 16, fontSize: 14 }}>
          Password
          <input type="password" style={{ display: "block", width: "100%", marginTop: 6, padding: 8 }} />
        </label>
        <button type="submit" style={{ width: "100%", marginTop: 24, padding: 10 }}>
          Sign in →
        </button>
      </form>
    </div>
  );
}
