// Placeholder — there is no real login endpoint in the backend yet (api-gateway only permits
// /v1/auth/** in SecurityConfig, nothing is implemented behind it; the only way to get a token
// today is the backend's scripts/mint-dev-jwt.sh). This form still just navigates to /cases on
// submit, same as before — only the visual style changed (2026-12-06, Daai asked for a more
// "UI style" look, referencing a rounded-card/gradient-backdrop mockup). No "Sign in with Google"
// or similar third-party button is added here: that would imply a real OAuth flow that doesn't
// exist, which is exactly the kind of invented-feature this project avoids. Wire this up for real
// once an actual auth endpoint exists.
import { useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { MailIcon, LockIcon } from "../components/Icons";

const fieldWrapStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  border: "1px solid var(--rule)",
  borderRadius: 10,
  padding: "0 14px",
  background: "var(--surface)",
  transition: "border-color 120ms ease, box-shadow 120ms ease",
};

const inputStyle: CSSProperties = {
  flex: 1,
  border: "none",
  outline: "none",
  background: "transparent",
  padding: "12px 0",
  fontSize: 14,
  color: "var(--ink)",
  fontFamily: "inherit",
};

export function SignInPage() {
  const navigate = useNavigate();
  const [focused, setFocused] = useState<"email" | "password" | null>(null);

  function fieldStyle(name: "email" | "password"): CSSProperties {
    return focused === name
      ? { ...fieldWrapStyle, borderColor: "var(--blue)", boxShadow: "0 0 0 3px var(--blue-ring)" }
      : fieldWrapStyle;
  }

  return (
    <div
      style={{
        position: "relative",
        display: "grid",
        placeItems: "center",
        minHeight: "100vh",
        overflow: "hidden",
        background: "var(--surface)",
      }}
    >
      {/* Soft decorative backdrop, purely visual (no interactive content), behind the card. */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          width: 640,
          height: 640,
          borderRadius: "50%",
          background: "radial-gradient(circle, var(--blue-soft) 0%, transparent 70%)",
          filter: "blur(4px)",
        }}
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          navigate("/cases");
        }}
        style={{
          position: "relative",
          width: 420,
          padding: 40,
          borderRadius: 20,
          background: "var(--card)",
          border: "1px solid var(--rule)",
          boxShadow: "0 20px 50px -20px rgba(15, 23, 42, 0.25)",
        }}
      >
        <span
          className="ui-icon-badge ui-icon-badge-blue"
          style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 16 }}
        >
          <LockIcon size={20} />
        </span>

        <h1 style={{ fontSize: 24, margin: 0, fontWeight: 700 }}>Sign in</h1>
        <p style={{ color: "var(--muted)", fontSize: 14, marginTop: 6, marginBottom: 28 }}>Patent OA response workspace</p>

        <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink2)", marginBottom: 6 }}>Email</label>
        <div style={fieldStyle("email")}>
          <MailIcon size={16} color="var(--faint)" />
          <input
            type="email"
            placeholder="you@example.com"
            onFocus={() => setFocused("email")}
            onBlur={() => setFocused(null)}
            style={inputStyle}
          />
        </div>

        <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink2)", marginTop: 18, marginBottom: 6 }}>
          Password
        </label>
        <div style={fieldStyle("password")}>
          <LockIcon size={16} color="var(--faint)" />
          <input
            type="password"
            placeholder="••••••••"
            onFocus={() => setFocused("password")}
            onBlur={() => setFocused(null)}
            style={inputStyle}
          />
        </div>

        <button type="submit" className="btn btn-primary" style={{ width: "100%", marginTop: 28, padding: "12px 0", fontSize: 14 }}>
          Sign in →
        </button>
      </form>
    </div>
  );
}
