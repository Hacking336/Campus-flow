import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import { ToastProvider } from "./context/ToastContext";
import { AppShell } from "./components/AppShell";
import { Login } from "./pages/Login";
import { Landing } from "./pages/Landing";
import { StudentHome } from "./pages/StudentHome";
import { StudentRecords } from "./pages/StudentRecords";
import { DocumentRequestPage } from "./pages/DocumentRequest";
import { Profile } from "./pages/Profile";
import { StaffOverview } from "./pages/staff/Overview";
import { StaffStudents } from "./pages/staff/Students";
import { StudentDetail } from "./pages/staff/StudentDetail";
import { StaffDocuments } from "./pages/staff/Documents";
import { StaffUniforms } from "./pages/staff/Uniforms";
import { StaffInventory } from "./pages/staff/Inventory";
import { StaffAccounts } from "./pages/staff/Accounts";
import { StaffSettings } from "./pages/staff/Settings";
import { StaffAuditLog as AuditLog } from "./pages/staff/AuditLog";
import { StaffReports } from "./pages/staff/Reports";
import { StaffDatabase } from "./pages/staff/Database";
import { StatusCheck } from "./pages/StatusCheck";
import { NotificationsPage } from "./pages/Notifications";
import { Icon } from "./components/Icon";

function Splash() {
  return (
    <div className="splash">
      <span className="brand-mark brand-mark-lg">
        <span className="brand-bar" />
        <span className="brand-bar" />
        <span className="brand-bar" />
      </span>
      <span className="splash-spinner" />
      <p>Loading CampusFlow…</p>
    </div>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

// The landing page greets visitors at "/". Signed-in people go straight to
// their dashboard, so the marketing page is never shown behind a session.
function LandingGate() {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  if (user) return <Navigate to={user.role === "student" ? "/home" : "/staff"} replace />;
  return <Landing />;
}

function RequireStudent({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user && user.role !== "student") return <Navigate to="/staff" replace />;
  return <>{children}</>;
}

function RequireStaff({ children, roles }: { children: ReactNode; roles?: string[] }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === "student") return <Navigate to="/home" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/staff" replace />;
  return <>{children}</>;
}

function NotFound() {
  const { user } = useAuth();
  return (
    <div className="not-found">
      <span className="not-found-icon">
        <Icon name="search" size={26} />
      </span>
      <h2>Page not found</h2>
      <p>The page you are looking for does not exist or was moved.</p>
      <a className="btn btn-primary" href={user?.role === "student" || !user ? "/home" : "/staff"}>
        Go back home
      </a>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter
      basename={import.meta.env.BASE_URL.replace(/\/$/, "")}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/" element={<LandingGate />} />
              <Route path="/login" element={<Login />} />
              {/* The front-door check: no login, no app shell. */}
              <Route path="/status" element={<StatusCheck />} />
              <Route
                element={
                  <RequireAuth>
                    <AppShell />
                  </RequireAuth>
                }
              >
                <Route
                  path="home"
                  element={
                    <RequireStudent>
                      <StudentHome />
                    </RequireStudent>
                  }
                />
                <Route
                  path="records"
                  element={
                    <RequireStudent>
                      <StudentRecords />
                    </RequireStudent>
                  }
                />
                <Route
                  path="document-request"
                  element={
                    <RequireStudent>
                      <DocumentRequestPage />
                    </RequireStudent>
                  }
                />
                <Route path="notifications" element={<NotificationsPage />} />
                <Route path="profile" element={<Profile />} />

                <Route
                  path="staff"
                  element={
                    <RequireStaff>
                      <StaffOverview />
                    </RequireStaff>
                  }
                />
                <Route
                  path="staff/students"
                  element={
                    <RequireStaff>
                      <StaffStudents />
                    </RequireStaff>
                  }
                />
                <Route
                  path="staff/students/:studentNo"
                  element={
                    <RequireStaff>
                      <StudentDetail />
                    </RequireStaff>
                  }
                />
                <Route
                  path="staff/documents"
                  element={
                    <RequireStaff roles={["registrar", "admin"]}>
                      <StaffDocuments />
                    </RequireStaff>
                  }
                />
                <Route
                  path="staff/uniforms"
                  element={
                    <RequireStaff roles={["custodian", "admin"]}>
                      <StaffUniforms />
                    </RequireStaff>
                  }
                />
                <Route
                  path="staff/inventory"
                  element={
                    <RequireStaff roles={["custodian", "admin"]}>
                      <StaffInventory />
                    </RequireStaff>
                  }
                />
                <Route
                  path="staff/accounts"
                  element={
                    <RequireStaff roles={["admin"]}>
                      <StaffAccounts />
                    </RequireStaff>
                  }
                />
                <Route
                  path="staff/settings"
                  element={
                    <RequireStaff roles={["admin"]}>
                      <StaffSettings />
                    </RequireStaff>
                  }
                />
                <Route
                  path="staff/audit-log"
                  element={
                    <RequireStaff roles={["registrar", "custodian", "admin"]}>
                      <AuditLog />
                    </RequireStaff>
                  }
                />
                <Route
                  path="staff/reports"
                  element={
                    <RequireStaff>
                      <StaffReports />
                    </RequireStaff>
                  }
                />
                <Route
                  path="staff/database"
                  element={
                    <RequireStaff roles={["admin"]}>
                      <StaffDatabase />
                    </RequireStaff>
                  }
                />
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
