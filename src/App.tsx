import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { SignInPage } from "./pages/SignInPage";
import { SignUpPage } from "./pages/SignUpPage";
import { RequestAccessPage } from "./pages/RequestAccessPage";
import { CaseManagementPage } from "./pages/CaseManagementPage";
import { UploadFilesPage } from "./pages/UploadFilesPage";
import { ProcessingPage } from "./pages/ProcessingPage";
import { Step1ConfirmInputsPage } from "./pages/Step1ConfirmInputsPage";
import { Step2FeatureMappingPage } from "./pages/Step2FeatureMappingPage";
import { Step3StrategyPage } from "./pages/Step3StrategyPage";
import { Step4AmendClaimsPage } from "./pages/Step4AmendClaimsPage";
import { Step5ArgumentPage } from "./pages/Step5ArgumentPage";
import { Step6ComplianceCheckPage } from "./pages/Step6ComplianceCheckPage";
import { AppLayout } from "./components/AppLayout";
import { ToastProvider } from "./components/Toast";
import { UnsavedChangesProvider } from "./contexts/UnsavedChangesContext";
import { AuthProvider } from "./contexts/AuthContext";
import { RequireAuth } from "./components/RequireAuth";

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <ToastProvider>
          <UnsavedChangesProvider>
            <Routes>
              <Route path="/" element={<Navigate to="/sign-in" replace />} />
              <Route path="/sign-in" element={<SignInPage />} />
              {/* Added 2026-12-25 — Daai's updated decision: real self-service sign-up (email +
                  password, creates a real Identity Platform account) replaces the mailto
                  /request-access form as the front door, but the approval step itself is unchanged —
                  see SignUpPage.tsx and AuthContext.signUp's comments. */}
              <Route path="/sign-up" element={<SignUpPage />} />
              {/* Kept, unlinked from Sign In — not deleted in case it's still wanted as a fallback, but
                  no longer the primary "new here" path per Daai's 2026-12-25 decision. */}
              <Route path="/request-access" element={<RequestAccessPage />} />
              {/* Added 2026-12-17 alongside real Firebase auth: everything past Sign In now requires a
                  signed-in, tenant-assigned user (see RequireAuth.tsx) — previously any route was
                  reachable by typing its URL directly since sign-in never really checked anything. */}
              <Route element={<RequireAuth />}>
                {/* Everything past Sign In shares the persistent header (back to Cases, case identity,
                    theme toggle) — added 2026-12-06, see AppLayout.tsx/AppHeader.tsx. */}
                <Route element={<AppLayout />}>
                  <Route path="/cases" element={<CaseManagementPage />} />
                  <Route path="/cases/new/upload" element={<UploadFilesPage />} />
                  <Route path="/workspaces/:workspaceId/processing" element={<ProcessingPage />} />
                  <Route path="/workspaces/:workspaceId/step1" element={<Step1ConfirmInputsPage />} />
                  <Route path="/workspaces/:workspaceId/step2" element={<Step2FeatureMappingPage />} />
                  <Route path="/workspaces/:workspaceId/step3" element={<Step3StrategyPage />} />
                  <Route path="/workspaces/:workspaceId/step4" element={<Step4AmendClaimsPage />} />
                  <Route path="/workspaces/:workspaceId/step5" element={<Step5ArgumentPage />} />
                  <Route path="/workspaces/:workspaceId/step6" element={<Step6ComplianceCheckPage />} />
                </Route>
              </Route>
            </Routes>
          </UnsavedChangesProvider>
        </ToastProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}
