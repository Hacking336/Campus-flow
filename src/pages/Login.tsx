import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useApi } from "../lib/useApi";
import { ApiError } from "../lib/api";
import { Icon } from "../components/Icon";
import type { Role } from "../lib/types";

interface PublicConfig {
  allow_student_registration: boolean;
  school_year?: string;
  semester?: string;
}

const DEMO_ACCOUNTS: { label: string; identifier: string; password: string; role: Role }[] = [
  { label: "Student", identifier: "2024-00101", password: "Campus123", role: "student" },
  { label: "Registrar", identifier: "registrar", password: "registrar123", role: "registrar" },
  { label: "Property office", identifier: "custodian", password: "custodian123", role: "custodian" },
  { label: "Admin", identifier: "admin", password: "admin123", role: "admin" },
];

const FEATURES: { icon: string; title: string }[] = [
  { icon: "file", title: "Request & Track" },
  { icon: "bell", title: "Stay Notified" },
  { icon: "shield", title: "Secure & Private" },
  { icon: "qr", title: "Easy Pick-up" },
];

export function Login() {
  const { user, loading, login, register } = useAuth();
  const navigate = useNavigate();
  const { data: config } = useApi<PublicConfig>("/public/config");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [studentNo, setStudentNo] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!loading && user) {
    return <Navigate to={user.role === "student" ? "/" : "/staff"} replace />;
  }

  const goHome = (role: Role) => navigate(role === "student" ? "/" : "/staff", { replace: true });

  async function handleLogin(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const signedIn = await login(identifier.trim(), password);
      goHome(signedIn.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to sign in. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const created = await register(studentNo.trim(), newPassword);
      goHome(created.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to create your account. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function switchMode(next: "login" | "register") {
    setMode(next);
    setError(null);
    setIdentifier("");
    setPassword("");
    setStudentNo("");
    setNewPassword("");
    setConfirmPassword("");
  }

  const termBadge = `${config?.school_year ?? "2026–2027"} • ${config?.semester ?? "1st Semester"}`;

  return (
    <div className="login-page">
      <div className="login-shell">
        <aside className="login-left">
          <div className="login-campus-bg" aria-hidden="true">
            <svg viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice">
              <defs>
                <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#1a1030" />
                  <stop offset="100%" stopColor="#0a0b10" />
                </linearGradient>
              </defs>
              <rect width="640" height="360" fill="url(#sky)" />
              {/* campus silhouette */}
              <g fill="#0d0f1a">
                <rect x="0" y="230" width="640" height="130" />
                <rect x="60" y="150" width="90" height="90" />
                <polygon points="60,150 105,110 150,150" />
                <rect x="180" y="170" width="120" height="70" />
                <rect x="320" y="140" width="100" height="100" />
                <polygon points="320,140 370,100 420,140" />
                <rect x="450" y="180" width="130" height="60" />
              </g>
              {/* glowing windows */}
              <g fill="#7b42f6" opacity="0.85">
                <rect x="72" y="165" width="12" height="14" rx="1" />
                <rect x="96" y="165" width="12" height="14" rx="1" />
                <rect x="120" y="165" width="12" height="14" rx="1" />
                <rect x="72" y="195" width="12" height="14" rx="1" />
                <rect x="96" y="195" width="12" height="14" rx="1" />
                <rect x="195" y="185" width="14" height="16" rx="1" />
                <rect x="225" y="185" width="14" height="16" rx="1" />
                <rect x="255" y="185" width="14" height="16" rx="1" />
                <rect x="335" y="155" width="14" height="16" rx="1" />
                <rect x="365" y="155" width="14" height="16" rx="1" />
                <rect x="395" y="155" width="14" height="16" rx="1" />
                <rect x="335" y="190" width="14" height="16" rx="1" />
                <rect x="465" y="195" width="14" height="14" rx="1" />
                <rect x="495" y="195" width="14" height="14" rx="1" />
                <rect x="525" y="195" width="14" height="14" rx="1" />
                <rect x="555" y="195" width="14" height="14" rx="1" />
              </g>
            </svg>
          </div>

          <div className="login-brand">
            <span className="brand-mark brand-mark-lg">
              <span className="brand-bar" />
              <span className="brand-bar" />
              <span className="brand-bar" />
            </span>
            <div>
              <strong>
                Campus<span className="brand-flow">Flow</span>
              </strong>
              <small>Document &amp; uniform pick-up tracker</small>
            </div>
          </div>

          <span className="login-badge">
            <Icon name="graduation" size={12} />
            {termBadge}
          </span>

          <h1 className="login-hero">
            Welcome back to <span className="login-accent">CampusFlow</span>
          </h1>
          <p className="login-lede">
            Track your document requests and uniform pick-ups anytime, anywhere. Fast, simple, and secure.
          </p>

          <div className="login-features">
            {FEATURES.map((f) => (
              <div key={f.title} className="login-feature">
                <span className="login-feature-icon">
                  <Icon name={f.icon} size={18} />
                </span>
                <span className="login-feature-title">{f.title}</span>
              </div>
            ))}
          </div>

          <div className="login-banner">
            <span className="login-banner-icon">
              <Icon name="shield" size={18} />
            </span>
            <span>Official requests. Faster processing. Better campus experience.</span>
          </div>
        </aside>

        <main className="login-right">
          <div className="login-card">
            <div className="login-heading">
              <h2>{mode === "login" ? "Sign in to your account" : "Create your student account"}</h2>
              <p>
                {mode === "login"
                  ? "Use your student number or staff username"
                  : "Verify your student number to start tracking your records."}
              </p>
            </div>

            {mode === "login" ? (
              <form onSubmit={handleLogin} className="form-stack">
                <label className="field">
                  <span className="field-label">Student number or username</span>
                  <div className="input-with-icon">
                    <Icon name="user" size={17} />
                    <input
                      value={identifier}
                      onChange={(event) => setIdentifier(event.target.value)}
                      placeholder="2024-00101 or registrar"
                      autoComplete="username"
                      autoFocus
                      required
                    />
                  </div>
                </label>

                <label className="field">
                  <span className="field-label">Password</span>
                  <div className="input-with-icon">
                    <Icon name="lock" size={17} />
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="Enter your password"
                      autoComplete="current-password"
                      required
                    />
                    <button
                      type="button"
                      className="input-action"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      <Icon name={showPassword ? "eyeOff" : "eye"} size={17} />
                    </button>
                  </div>
                </label>

                {error ? (
                  <div className="alert alert-error" role="alert">
                    <Icon name="alert" size={17} />
                    <span>{error}</span>
                  </div>
                ) : null}

                <div className="login-options">
                  <label className="login-remember">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(event) => setRememberMe(event.target.checked)}
                    />
                    <span>Remember me</span>
                  </label>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => setError("Password reset isn't available in this prototype.")}
                  >
                    Forgot password?
                  </button>
                </div>

                <button type="submit" className="btn btn-primary btn-lg btn-block login-submit" disabled={submitting}>
                  {submitting ? "Signing in…" : "Sign in"}
                  {!submitting ? <Icon name="chevronRight" size={17} /> : null}
                </button>

                {config?.allow_student_registration ? (
                  <p className="switch-hint">
                    New student?{" "}
                    <button type="button" className="link-btn" onClick={() => switchMode("register")}>
                      Create an account
                    </button>
                  </p>
                ) : null}
              </form>
            ) : (
              <form onSubmit={handleRegister} className="form-stack">
                <label className="field">
                  <span className="field-label">Student number</span>
                  <div className="input-with-icon">
                    <Icon name="idCard" size={17} />
                    <input
                      value={studentNo}
                      onChange={(event) => setStudentNo(event.target.value)}
                      placeholder="e.g. 2024-00101"
                      autoComplete="username"
                      autoFocus
                      required
                    />
                  </div>
                  <span className="field-hint">It must match the enrolled students list of the Registrar.</span>
                </label>

                <label className="field">
                  <span className="field-label">Create a password</span>
                  <div className="input-with-icon">
                    <Icon name="lock" size={17} />
                    <input
                      type={showPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      placeholder="At least 6 characters"
                      autoComplete="new-password"
                      required
                    />
                    <button
                      type="button"
                      className="input-action"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      <Icon name={showPassword ? "eyeOff" : "eye"} size={17} />
                    </button>
                  </div>
                </label>

                <label className="field">
                  <span className="field-label">Confirm password</span>
                  <div className="input-with-icon">
                    <Icon name="lock" size={17} />
                    <input
                      type={showPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      placeholder="Re-type your password"
                      autoComplete="new-password"
                      required
                    />
                  </div>
                </label>

                {error ? (
                  <div className="alert alert-error" role="alert">
                    <Icon name="alert" size={17} />
                    <span>{error}</span>
                  </div>
                ) : null}

                <button type="submit" className="btn btn-primary btn-lg btn-block login-submit" disabled={submitting}>
                  {submitting ? "Creating account…" : "Create account"}
                </button>
                <p className="switch-hint">
                  Already have an account?{" "}
                  <button type="button" className="link-btn" onClick={() => switchMode("login")}>
                    Sign in
                  </button>
                </p>
              </form>
            )}

                        {mode === "login" ? (
            <>
              <div className="login-divider">
                <span>OR</span>
              </div>
              <div className="demo-box">
                <span className="demo-caption">
                  <Icon name="info" size={12} />
                  Demo accounts · click to fill
                </span>
                <div className="demo-grid">
                  {DEMO_ACCOUNTS.map((account) => (
                    <button
                      key={account.identifier}
                      type="button"
                      className="demo-account"
                      onClick={() => {
                        setIdentifier(account.identifier);
                        setPassword(account.password);
                        setError(null);
                      }}
                    >
                      <span className="demo-account-icon">
                        <Icon name="user" size={13} />
                      </span>
                      <span className="demo-account-copy">
                        <span>{account.label}</span>
                        <small>{account.identifier}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </>
            ) : null}
          </div>

          <div className="login-footer">
            <div className="login-footer-row">
              <span><Icon name="shield" size={12} /> Secure Login</span>
              <span className="login-footer-sep">|</span>
              <span><Icon name="lock" size={12} /> Protected Data</span>
              <span className="login-footer-sep">|</span>
              <span><Icon name="clock" size={12} /> Always Available</span>
            </div>
            <p className="login-footnote">CampusFlow · Capstone prototype · Data stays on this device.</p>
          </div>
        </main>
      </div>
    </div>
  );
}
