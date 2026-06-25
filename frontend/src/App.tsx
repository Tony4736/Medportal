import React, { useEffect } from "react";
import {
  BrowserRouter, Routes, Route, Navigate, Outlet, useLocation,
} from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "react-hot-toast";

import { useAuthStore } from "./context/authStore";
import { LoadingSpinner } from "./components/shared/LoadingSpinner";

// Lazy pages
const LoginPage      = React.lazy(() => import("./components/auth/LoginPage"));
const MfaPage        = React.lazy(() => import("./components/auth/MfaPage"));
const DashboardPage  = React.lazy(() => import("./components/dashboard/DashboardPage"));
const PatientsPage   = React.lazy(() => import("./components/patients/PatientsPage"));
const PatientDetail  = React.lazy(() => import("./components/patients/PatientDetail"));
const MessagesPage   = React.lazy(() => import("./components/dashboard/MessagesPage"));
const AuditPage      = React.lazy(() => import("./components/dashboard/AuditPage"));
const NotFound       = React.lazy(() => import("./components/shared/NotFound"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000 },
  },
});

// ── Protected route wrapper ───────────────────────────────────
function ProtectedRoute() {
  const { isAuthenticated, isLoading } = useAuthStore();
  const location = useLocation();

  if (isLoading) return <LoadingSpinner fullScreen />;
  if (!isAuthenticated) return <Navigate to="/login" state={{ from: location }} replace />;
  return <Outlet />;
}

// ── App shell ─────────────────────────────────────────────────
function AppShell() {
  const { loadMe, setLoading } = useAuthStore();

  useEffect(() => {
    loadMe().catch(() => setLoading(false));
  }, []);

  return (
    <React.Suspense fallback={<LoadingSpinner fullScreen />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/mfa"   element={<MfaPage />} />

        <Route element={<ProtectedRoute />}>
          <Route path="/"                    element={<DashboardPage />} />
          <Route path="/patients"            element={<PatientsPage />} />
          <Route path="/patients/:id"        element={<PatientDetail />} />
          <Route path="/messages"            element={<MessagesPage />} />
          <Route path="/audit"               element={<AuditPage />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
    </React.Suspense>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppShell />
        <Toaster
          position="top-right"
          toastOptions={{
            style: { background: "#1e2433", color: "#e2e8f0", border: "1px solid #2d3748" },
            success: { iconTheme: { primary: "#48bb78", secondary: "#1e2433" } },
            error:   { iconTheme: { primary: "#fc8181", secondary: "#1e2433" } },
          }}
        />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
