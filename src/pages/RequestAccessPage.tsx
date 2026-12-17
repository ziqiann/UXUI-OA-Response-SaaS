// "Request access" intake page, added 2026-12-17 per Daai's explicit decision on user registration:
// "用户提出申请，然后...验证通过才有权限使用" — a prospective user applies, she reviews, and only then
// grants access (by running the backend's idp-user.sh herself, per the README's "Signing in" section —
// she does NOT want the backend auto-adding people). She chose the semi-automatic flow ("申请表 + 你
// 手动通知后端加人") and, when asked how submissions should reach her, chose a plain mailto: link —
// no third-party form service, no backend endpoint (there isn't one for this). Submitting just opens
// the visitor's own email client with a prefilled message to her; nothing is sent anywhere by this app
// itself, and nothing is stored (there's no "applications" list here — the email IS the record).
import { useState, type CSSProperties, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { MailIcon } from "../components/Icons";

// Daai's own address — she chose this destination herself (AskUserQuestion, 2026-12-17) for her own
// access-request form. Used only as a mailto: target, never sent to any third-party service.
const ACCESS_REQUEST_EMAIL = "wuzichin@gmail.com";

const fieldWrapStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  border: "1px solid var(--rule)",
  borderRadius: 10,
  padding: "0 14px",
  background: "var(--surface)",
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

const textareaStyle: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  border: "1px solid var(--rule)",
  borderRadius: 10,
  padding: "10px 14px",
  background: "var(--surface)",
  fontSize: 14,
  color: "var(--ink)",
  fontFamily: "inherit",
  resize: "vertical",
};

function buildMailto(name: string, email: string, organization: string, note: string): string {
  const subject = `ClaimShield access request — ${name || "(no name given)"}`;
  const bodyLines = [
    `Name: ${name}`,
    `Email: ${email}`,
    `Organization: ${organization || "(none provided)"}`,
    "",
    "Note:",
    note || "(none)",
  ];
  const params = new URLSearchParams({ subject, body: bodyLines.join("\n") });
  // URLSearchParams encodes spaces as "+" (form-encoding), which most mail clients don't decode back —
  // mailto needs %20 for a literal space, so swap it back after encoding.
  return `mailto:${ACCESS_REQUEST_EMAIL}?${params.toString().replace(/\+/g, "%20")}`;
}

export function RequestAccessPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [organization, setOrganization] = useState("");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    window.location.href = buildMailto(name, email, organization, note);
    setSent(true);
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
        padding: 24,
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
        onSubmit={handleSubmit}
        style={{
          position: "relative",
          width: 440,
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
          <MailIcon size={20} />
        </span>

        <h1 style={{ fontSize: 24, margin: 0, fontWeight: 700 }}>Request access</h1>
        <p style={{ color: "var(--muted)", fontSize: 14, marginTop: 6, marginBottom: 28 }}>
          Tell us a bit about yourself and we'll follow up once your account is set up.
        </p>

        {sent ? (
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
            Your email app should have opened with your request pre-filled — just hit send there. If nothing
            opened, please email us directly instead and include your name, email, and organization.
          </div>
        ) : (
          <>
            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink2)", marginBottom: 6 }}>Name</label>
            <div style={fieldWrapStyle}>
              <input
                type="text"
                required
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={inputStyle}
              />
            </div>

            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink2)", marginTop: 16, marginBottom: 6 }}>
              Email
            </label>
            <div style={fieldWrapStyle}>
              <input
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={inputStyle}
              />
            </div>

            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink2)", marginTop: 16, marginBottom: 6 }}>
              Organization <span style={{ fontWeight: 400, color: "var(--faint)" }}>(optional)</span>
            </label>
            <div style={fieldWrapStyle}>
              <input
                type="text"
                placeholder="Firm or company name"
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                style={inputStyle}
              />
            </div>

            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink2)", marginTop: 16, marginBottom: 6 }}>
              What would you like to use ClaimShield for? <span style={{ fontWeight: 400, color: "var(--faint)" }}>(optional)</span>
            </label>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} style={textareaStyle} />

            <button type="submit" className="btn btn-primary" style={{ width: "100%", marginTop: 24, padding: "12px 0", fontSize: 14 }}>
              Send request →
            </button>
          </>
        )}

        <Link
          to="/sign-in"
          style={{
            display: "block",
            marginTop: 16,
            textAlign: "center",
            fontSize: 13,
            color: "var(--blue)",
          }}
        >
          Already have an account? Sign in
        </Link>
      </form>
    </div>
  );
}
