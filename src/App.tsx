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

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/sign-in" replace />} />
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/cases" element={<CaseManagementPage />} />
        <Route path="/cases/new/upload" element={<UploadFilesPage />} />
        <Route path="/workspaces/:workspaceId/processing" element={<ProcessingPage />} />
        <Route path="/workspaces/:workspaceId/step1" element={<Step1ConfirmInputsPage />} />
        <Route path="/workspaces/:workspaceId/step2" element={<Step2FeatureMappingPage />} />
        <Route path="/workspaces/:workspaceId/step3" element={<Step3StrategyPage />} />
        <Route path="/workspaces/:workspaceId/step4" element={<Step4AmendClaimsPage />} />
        <Route path="/workspaces/:workspaceId/step5" element={<Step5ArgumentPage />} />
        <Route path="/workspaces/:workspaceId/step6" element={<Step6ComplianceCheckPage />} />
      </Routes>
    </BrowserRouter>
  );
}
