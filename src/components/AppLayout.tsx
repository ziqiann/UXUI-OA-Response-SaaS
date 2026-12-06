// Wraps every route except Sign In with the persistent header (see AppHeader.tsx's own comment for why).
// useParams() inside AppHeader still sees :workspaceId here even though THIS route has no such segment of
// its own — react-router merges params from every matched route in the branch, layout routes included, so
// a child route like /workspaces/:workspaceId/step4 still contributes workspaceId to this ancestor.
import { Outlet } from "react-router-dom";
import { AppHeader } from "./AppHeader";

export function AppLayout() {
  return (
    <>
      <AppHeader />
      <Outlet />
    </>
  );
}
