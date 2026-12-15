import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, type BrowserRouterProps } from 'react-router-dom';
import { ApiError, setUnauthenticatedHandler } from './api/client';
import { keys } from './api/keys';
import { RequireAuth } from './auth/RequireAuth';
import { AppShell } from './AppShell';
import { AiJobDetailPage, AiJobsPage } from './pages/AiJobPages';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import { FlagDetailPage, FlagsPage } from './pages/FlagPages';
import { AuditPage, DashboardPage } from './pages/InsightPages';
import { MembersPage } from './pages/MembersPage';
import { ReviewPage, ReviewQueuePage, ReviewRedirect } from './pages/ReviewPages';
import { RequirementDetailPage } from './pages/RequirementDetailPage';
import { RequirementCreatePage, RequirementEditPage } from './pages/RequirementFormPage';
import { RequirementsPage } from './pages/RequirementsPage';
import { NotFound, ProjectShell } from './pages/ProjectShell';
import { TestCaseDetailPage } from './pages/TestCaseDetailPage';
import { TestCaseCreatePage, TestCaseEditPage } from './pages/TestCaseFormPage';
import { TestCasesPage } from './pages/TestCasesPage';
import { ProjectsPage } from './pages/ProjectsPage';

export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2, refetchOnWindowFocus: false },
    },
  });

function SessionWatcher() {
  const qc = useQueryClient();
  useEffect(() => {
    // A 401 anywhere refetches /auth/me, which fails and sends RequireAuth to the login page.
    setUnauthenticatedHandler(() => void qc.invalidateQueries({ queryKey: keys.me }));
    return () => setUnauthenticatedHandler(null);
  }, [qc]);
  return null;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/:projectId" element={<ProjectShell />}>
            <Route index element={<Navigate to="requirements" replace />} />
            <Route path="requirements" element={<RequirementsPage />} />
            <Route path="requirements/new" element={<RequirementCreatePage />} />
            <Route path="requirements/:requirementId" element={<RequirementDetailPage />} />
            <Route path="requirements/:requirementId/edit" element={<RequirementEditPage />} />
            <Route path="test-cases" element={<TestCasesPage />} />
            <Route path="test-cases/new" element={<TestCaseCreatePage />} />
            <Route path="test-cases/:testCaseId" element={<TestCaseDetailPage />} />
            <Route path="test-cases/:testCaseId/edit" element={<TestCaseEditPage />} />
            <Route path="test-cases/:testCaseId/review" element={<ReviewRedirect />} />
            <Route path="test-cases/:testCaseId/versions/:versionId/review" element={<ReviewPage />} />
            <Route path="reviews" element={<ReviewQueuePage />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="flags" element={<FlagsPage />} />
            <Route path="flags/:flagId" element={<FlagDetailPage />} />
            <Route path="audit" element={<AuditPage />} />
            <Route path="ai-jobs" element={<AiJobsPage />} />
            <Route path="ai-jobs/:jobId" element={<AiJobDetailPage />} />
            <Route path="members" element={<MembersPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route path="/" element={<Navigate to="/projects" replace />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  );
}

export function App({ router }: { router?: BrowserRouterProps }) {
  const [client] = useState(createQueryClient);
  return (
    <QueryClientProvider client={client}>
      <BrowserRouter {...router}>
        <SessionWatcher />
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
