import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { SignInPage } from "./pages/SignInPage";
import { CaseManagementPage } from "./pages/CaseManagementPage";
import { UploadFilesPage } from "./pages/UploadFilesPage";
import { ProcessingPage } from "./pages/ProcessingPage";
import { Step1ConfirmInputsPage } from "./pages/Step1ConfirmInputsPage";
import { StepStub } from "./pages/StepStub";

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
        <Route
          path="/workspaces/:workspaceId/step2"
          element={<StepStub step="feature-mapping" title="Feature-Level Mapping" />}
        />
        <Route
          path="/workspaces/:workspaceId/step3"
          element={<StepStub step="response-strategy" title="Response Strategy" />}
        />
        <Route
          path="/workspaces/:workspaceId/step4"
          element={<StepStub step="amend-claims" title="Amended Claims" />}
        />
        <Route
          path="/workspaces/:workspaceId/step5"
          element={<StepStub step="three-step-test" title="Three-Step Inventive-Step Argument" />}
        />
        <Route
          path="/workspaces/:workspaceId/step6"
          element={<StepStub step="compliance-check" title="Compliance Check & Output" />}
        />
      </Routes>
    </BrowserRouter>
  );
}
