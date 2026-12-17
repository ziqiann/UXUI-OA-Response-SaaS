// Real sign-in, rewritten 2026-12-17 — the backend now has Identity Platform wired up (README's
// "Signing in" section, confirmed verbatim): there's still no login endpoint on the gateway, auth is
// entirely client-side Firebase (see src/firebase.ts, src/contexts/AuthContext.tsx). This replaces
// the old placeholder that just did `navigate("/cases")` on any submit with no real check.
//
// Firebase error codes mapped to a generic "invalid email or password" rather than echoing which
// field was wrong (Identity Platform itself recommends this — doesn't tell an attacker whether an
// email is registered at all). auth/too-many-requests gets its own message since retrying harder
// won't help there. Anything else falls back to the raw error message rather than hiding it, since
// an unmapped code is more likely a real misconfiguration (wrong project, blocked origin) worth
// seeing, not something to paper over.
import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MailIcon, LockIcon } from "../components/Icons";
import { useAuth } from "../contexts/AuthContext";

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

function friendlyAuthError(err: unknown): string {
  const code = (err as { code?: string } | undefined)?.code ?? "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/invalid-email":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "Invalid email or password.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a bit and try again.";
    case "auth/user-disabled":
      return "This account has been disabled. Contact your administrator.";
    default:
      return err instanceof Error ? err.message : "Something went wrong. Please try again.";
  }
}

export function SignInPage() {
  const navigate = useNavigate();
  const { user, authLoading, signIn, resetPassword } = useAuth();
  const [focused, setFocused] = useState<"email" | "password" | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"sign-in" | "reset">("sign-in");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  // Already signed in (e.g. reloaded /sign-in with a persisted session) — RequireAuth will decide
  // whether /cases is actually reachable (tenant check), no need to duplicate that logic here.
  useEffect(() => {
    if (!authLoading && user) {
      navigate("/cases", { replace: true });
    }
  }, [authLoading, user, navigate]);

  function fieldStyle(name: "email" | "password"): CSSProperties {
    return focused === name
      ? { ...fieldWrapStyle, borderColor: "var(--blue)", boxShadow: "0 0 0 3px var(--blue-ring)" }
      : fieldWrapStyle;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === "reset") {
      setSubmitting(true);
      try {
        await resetPassword(email);
        setResetSent(true);
      } catch (err) {
        setError(friendlyAuthError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      await signIn(email, password);
      navigate("/cases");
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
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
        onSubmit={(e) => void handleSubmit(e)}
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

        <h1 style={{ fontSize: 24, margin: 0, fontWeight: 700 }}>{mode === "sign-in" ? "Sign in" : "Reset password"}</h1>
        <p style={{ color: "var(--muted)", fontSize: 14, marginTop: 6, marginBottom: 28 }}>
          {mode === "sign-in" ? "Patent OA response workspace" : "We'll email you a link to reset your password."}
        </p>

        {resetSent ? (
          <div
            style={{
              borderRadius: 10,
              border: "1px solid var(--rule)",
              background: "var(--surface)",
              padding: "14px 16px",
              fontSize: 13,
              color: "var(--ink2)",
              lineHeight: 1.6,
            }}
          >
            If an account exists for <strong>{email}</strong>, a reset link is on its way. Check your inbox.
          </div>
        ) : (
          <>
            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink2)", marginBottom: 6 }}>Email</label>
            <div style={fieldStyle("email")}>
              <MailIcon size={16} color="var(--faint)" />
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onFocus={() => setFocused("email")}
                onBlur={() => setFocused(null)}
                style={inputStyle}
              />
            </div>

            {mode === "sign-in" && (
              <>
                <label
                  style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink2)", marginTop: 18, marginBottom: 6 }}
                >
                  Password
                </label>
                <div style={fieldStyle("password")}>
                  <LockIcon size={16} color="var(--faint)" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onFocus={() => setFocused("password")}
                    onBlur={() => setFocused(null)}
                    style={inputStyle}
                  />
                </div>
              </>
            )}

            {error && (
              <p style={{ color: "var(--red, #c0392b)", fontSize: 13, marginTop: 14, marginBottom: 0 }}>{error}</p>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
              style={{ width: "100%", marginTop: 28, padding: "12px 0", fontSize: 14 }}
            >
              {submitting ? "Please wait…" : mode === "sign-in" ? "Sign in →" : "Send reset link"}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => {
            setError(null);
            setResetSent(false);
            setMode(mode === "sign-in" ? "reset" : "sign-in");
          }}
          style={{
            marginTop: 16,
            width: "100%",
            background: "none",
            border: "none",
            cursor: "pointer",
            fontSize: 13,
            color: "var(--blue)",
            padding: 0,
          }}
        >
          {mode === "sign-in" ? "Forgot your password?" : "Back to sign in"}
        </button>

        {mode === "sign-in" && (
          <Link
            to="/request-access"
            style={{ display: "block", marginTop: 10, textAlign: "center", fontSize: 13, color: "var(--faint)" }}
          >
            New here? Request access
          </Link>
        )}
      </form>
    </div>
  );
}
