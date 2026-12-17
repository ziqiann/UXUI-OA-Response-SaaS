// Route guard added 2026-12-17 alongside real Firebase auth — everything under AppLayout now
// actually requires a signed-in, tenant-assigned user (previously ANY route was reachable by typing
// its URL directly, since SignInPage's "sign in" never really authenticated anyone).
import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { PendingApprovalPage } from "../pages/PendingApprovalPage";

export function RequireAuth() {
  const { user, authLoading, profile, profileLoading } = useAuth();

  if (authLoading || (user && profileLoading && !profile)) {
    return (
      <div style={{ display: "grid", placeItems: "center", minHeight: "100vh", color: "var(--muted)", fontSize: 14 }}>
        Loading…
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/sign-in" replace />;
  }

  // README: a user with no tenant can sign in, but GET /v1/me shows tenant_id: null and every other
  // route 403s — gate here rather than letting each page's own fetch 403 independently.
  if (!profile?.tenant_id) {
    return <PendingApprovalPage />;
  }

  return <Outlet />;
}
