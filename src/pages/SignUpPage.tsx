// Added 2026-12-25 — Daai's updated decision: self-service sign-up instead of the mailto
// /request-access form, but the actual access gate doesn't change at all. A user who signs up here
// gets a real Identity Platform account with NO tenant assigned (see AuthContext.signUp's comment),
// so RequireAuth already routes them to PendingApprovalPage ("Awaiting access… we'll let you know
// once your access has been set up") until Daai reviews and adds them to a tenant herself via the
// backend's idp-user.sh — same manual approval step as before, just a nicer front door than email.
import { useState, type CSSProperties, type FormEvent } from "react";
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

function friendlySignUpError(err: unknown): string {
  const code = (err as { code?: string } | undefined)?.code ?? "";
  switch (code) {
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in instead.";
    case "auth/invalid-email":
      return "That doesn't look like a valid email address.";
    case "auth/weak-password":
      return "Password should be at least 6 characters.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a bit and try again.";
    default:
      return err instanceof Error ? err.message : "Something went wrong. Please try again.";
  }
}

export function SignUpPage() {
  const navigate = useNavigate();
  const { signUp } = useAuth();
  const [focused, setFocused] = useState<"email" | "password" | "confirm" | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function fieldStyle(name: "email" | "password" | "confirm"): CSSProperties {
    return focused === name
      ? { ...fieldWrapStyle, borderColor: "var(--blue)", boxShadow: "0 0 0 3px var(--blue-ring)" }
      : fieldWrapStyle;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }

    setSubmitting(true);
    try {
      await signUp(email, password);
      // RequireAuth will show "Awaiting access" on its own once it sees this user has no tenant yet —
      // no separate "pending" route to navigate to here.
      navigate("/cases");
    } catch (err) {
      setError(friendlySignUpError(err));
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

        <h1 style={{ fontSize: 24, margin: 0, fontWeight: 700 }}>Create account</h1>
        <p style={{ color: "var(--muted)", fontSize: 14, marginTop: 6, marginBottom: 28 }}>
          Your account will need to be approved before you can access any cases.
        </p>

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

        <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink2)", marginTop: 18, marginBottom: 6 }}>
          Password
        </label>
        <div style={fieldStyle("password")}>
          <LockIcon size={16} color="var(--faint)" />
          <input
            type="password"
            required
            autoComplete="new-password"
            placeholder="At least 6 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onFocus={() => setFocused("password")}
            onBlur={() => setFocused(null)}
            style={inputStyle}
          />
        </div>

        <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink2)", marginTop: 18, marginBottom: 6 }}>
          Confirm password
        </label>
        <div style={fieldStyle("confirm")}>
          <LockIcon size={16} color="var(--faint)" />
          <input
            type="password"
            required
            autoComplete="new-password"
            placeholder="Re-enter your password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            onFocus={() => setFocused("confirm")}
            onBlur={() => setFocused(null)}
            style={inputStyle}
          />
        </div>

        {error && <p style={{ color: "var(--red, #c0392b)", fontSize: 13, marginTop: 14, marginBottom: 0 }}>{error}</p>}

        <button
          type="submit"
          className="btn btn-primary"
          disabled={submitting}
          style={{ width: "100%", marginTop: 28, padding: "12px 0", fontSize: 14 }}
        >
          {submitting ? "Please wait…" : "Create account →"}
        </button>

        <Link
          to="/sign-in"
          style={{ display: "block", marginTop: 16, textAlign: "center", fontSize: 13, color: "var(--blue)" }}
        >
          Already have an account? Sign in
        </Link>
      </form>
    </div>
  );
}
