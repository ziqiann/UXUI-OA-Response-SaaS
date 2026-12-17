// Shown by RequireAuth for a signed-in user whose Identity Platform account has no tenant yet.
// Per Daai's explicit decision (2026-12-17): registration is "申请, 她本人审核通过才有权限" — a
// prospective user applies, she reviews, and only then gets added to a tenant (via the backend's
// idp-user.sh, run by her, not backend auto-add). Until that happens, GET /v1/me returns
// tenant_id: null and every real route 403s (confirmed from the README's "Signing in" section) —
// this page is what a user in that state sees instead of a blank/403ing app.
import { LockIcon } from "../components/Icons";
import { useAuth } from "../contexts/AuthContext";

export function PendingApprovalPage() {
  const { user, signOut, profileError } = useAuth();

  return (
    <div
      style={{
        display: "grid",
        placeItems: "center",
        minHeight: "100vh",
        background: "var(--surface)",
        padding: 24,
      }}
    >
      <div
        style={{
          width: 420,
          padding: 40,
          borderRadius: 20,
          background: "var(--card)",
          border: "1px solid var(--rule)",
          boxShadow: "0 20px 50px -20px rgba(15, 23, 42, 0.25)",
          textAlign: "center",
        }}
      >
        <span
          className="ui-icon-badge ui-icon-badge-blue"
          style={{
            width: 44,
            height: 44,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: 16,
          }}
        >
          <LockIcon size={20} />
        </span>
        <h1 style={{ fontSize: 22, margin: 0, fontWeight: 700 }}>Awaiting access</h1>
        <p style={{ color: "var(--muted)", fontSize: 14, marginTop: 10, lineHeight: 1.6 }}>
          {profileError
            ? "We couldn't confirm your access right now. Please try again shortly."
            : "Your account is signed in, but you haven't been granted access to a workspace yet. We'll let you know once your access has been set up."}
        </p>
        {user?.email && (
          <p style={{ color: "var(--faint)", fontSize: 13, marginTop: 8, fontFamily: "var(--mono)" }}>{user.email}</p>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          style={{ marginTop: 24, width: "100%", padding: "10px 0" }}
          onClick={() => void signOut()}
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
