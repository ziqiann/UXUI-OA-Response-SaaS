import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { SignInPage } from "./pages/SignInPage";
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

export function App() {
  return (
    // basename = import.meta.env.BASE_URL: Vite sets this from the --base build flag (see vite.config.ts /
    // the patentify.net deploy, which builds with `--base=/app/` since the app is served from that
    // subfolder there, not the domain root like the Vercel deploy). Without this, react-router matches
    // routes against the full path (e.g. "/app/cases"), which never matches a route defined as "/cases",
    // so every page under /app/ rendered blank — this tells it to strip the "/app/" prefix first.
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <ToastProvider>
        <UnsavedChangesProvider>
          <Routes>
            <Route path="/" element={<Navigate to="/sign-in" replace />} />
            <Route path="/sign-in" element={<SignInPage />} />
            {/* Everything past Sign In shares the persistent header (back to Cases, case identity, theme
                toggle) — added 2026-12-06, see AppLayout.tsx/AppHeader.tsx. */}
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
          </Routes>
        </UnsavedChangesProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
