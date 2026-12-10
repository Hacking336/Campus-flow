import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useApi } from "../lib/useApi";
import { ApiError } from "../lib/api";
import { Icon } from "../components/Icon";
import campusBg from "../assets/campus-neon.png";
import type { Role } from "../lib/types";

interface PublicConfig {
  allow_student_registration: boolean;
  school_year?: string;
  semester?: string;
}

const DEMO_ACCOUNTS: { label: string; identifier: string; password: string; role: Role }[] = [
  { label: "Student", identifier: "2024-00101", password: "Campus123", role: "student" },
  { label: "Registrar", identifier: "registrar", password: "registrar123", role: "registrar" },
  { label: "Property Office", identifier: "custodian", password: "custodian123", role: "custodian" },
  { label: "Admin", identifier: "admin", password: "admin123", role: "admin" },
];

const FEATURES: { icon: string; title: string; description: string }[] = [
  { icon: "file", title: "Request & Track", description: "Submit requests and track their real-time status." },
  { icon: "bell", title: "Stay Notified", description: "Get updates on your requests and pick-ups." },
  { icon: "shield", title: "Secure & Private", description: "Your account and records are protected." },
  { icon: "qr", title: "Easy Pick-up", description: "Show your QR pass and claim with ease." },
];

export function Login() {
  const { user, loading, login, register, resetPassword } = useAuth();
  const navigate = useNavigate();
  const { data: config } = useApi<PublicConfig>("/public/config");
  const [mode, setMode] = useState<"login" | "register" | "reset">("login");
  const [notice, setNotice] = useState<string | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [studentNo, setStudentNo] = useState("");
  const [fullName, setFullName] = useState("");
  const [program, setProgram] = useState("");
  const [yearLevel, setYearLevel] = useState("");
  const [section, setSection] = useState("");
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!loading && user) {
    return <Navigate to={user.role === "student" ? "/home" : "/staff"} replace />;
  }

  const goHome = (role: Role) => navigate(role === "student" ? "/home" : "/staff", { replace: true });

  async function handleLogin(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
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
      const created = await register({
        student_no: studentNo.trim(),
        password: newPassword,
        full_name: fullName.trim(),
        program: program.trim() || undefined,
        year_level: yearLevel.trim() || undefined,
        section: section.trim() || undefined,
        email: email.trim() || undefined,
      });
      goHome(created.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to create your account. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReset(event: React.FormEvent) {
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
      await resetPassword({
        student_no: studentNo.trim(),
        full_name: fullName.trim(),
        password: newPassword,
      });
      setIdentifier(studentNo.trim());
      setStudentNo("");
      setFullName("");
      setNewPassword("");
      setConfirmPassword("");
      setPassword("");
      setMode("login");
      setNotice(`Password updated for ${studentNo.trim()}. Sign in with your new password.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to reset your password. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function switchMode(next: "login" | "register" | "reset") {
    setMode(next);
    setError(null);
    setNotice(null);
    setIdentifier("");
    setPassword("");
    setStudentNo("");
    setFullName("");
    setProgram("");
    setYearLevel("");
    setSection("");
    setEmail("");
    setNewPassword("");
    setConfirmPassword("");
  }

  const termBadge = `${config?.school_year ?? "2026–2027"} • ${config?.semester ?? "1st Semester"}`;

  return (
    <div className="login-page">
      <div className="login-shell">
        <aside className="login-left" style={{ backgroundImage: `linear-gradient(rgba(8,7,13,0.78), rgba(8,7,13,0.92)), url(${campusBg})`, backgroundSize: "cover", backgroundPosition: "10% center" }}>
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
                <div className="login-feature-text">
                  <span className="login-feature-title">{f.title}</span>
                  <span className="login-feature-desc">{f.description}</span>
                </div>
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
            <button
              type="button"
              className="login-back"
              onClick={() => (mode === "login" ? navigate("/") : switchMode("login"))}
            >
              <Icon name="arrowLeft" size={16} />
              <span>{mode === "login" ? "Back to home" : "Back to sign in"}</span>
            </button>

            <div className="login-heading">
              <h2>
                {mode === "login"
                  ? "Sign in to your account"
                  : mode === "register"
                    ? "Create your student account"
                    : "Reset your password"}
              </h2>
              <p>
                {mode === "login"
                  ? "Use your student number or staff username"
                  : mode === "register"
                    ? "Verify your student number to start tracking your records."
                    : "Confirm your student number and name, then choose a new password."}
              </p>
            </div>

            {notice && mode === "login" ? (
              <div className="alert alert-success" role="status">
                <Icon name="check" size={17} />
                <span>{notice}</span>
              </div>
            ) : null}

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
                  <button type="button" className="link-btn" onClick={() => switchMode("reset")}>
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
            ) : mode === "register" ? (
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
                  <span className="field-label">Full name</span>
                  <div className="input-with-icon">
                    <Icon name="user" size={17} />
                    <input
                      value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                      placeholder="First name, middle name, last name"
                      autoComplete="name"
                      required
                    />
                  </div>
                  <span className="field-hint">It must match the name on your enrollment record.</span>
                </label>

                <div className="form-row">
                  <label className="field">
                    <span className="field-label">Program</span>
                    <input
                      value={program}
                      onChange={(event) => setProgram(event.target.value)}
                      placeholder="e.g. BSIT"
                      maxLength={80}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Year level</span>
                    <input
                      value={yearLevel}
                      onChange={(event) => setYearLevel(event.target.value)}
                      placeholder="e.g. 1st Year"
                      maxLength={20}
                    />
                  </label>
                </div>

                <div className="form-row">
                  <label className="field">
                    <span className="field-label">Section</span>
                    <input
                      value={section}
                      onChange={(event) => setSection(event.target.value)}
                      placeholder="e.g. A"
                      maxLength={20}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Email (optional)</span>
                    <input
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="name@school.edu"
                      autoComplete="email"
                      maxLength={120}
                    />
                  </label>
                </div>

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
            ) : (
              <form onSubmit={handleReset} className="form-stack">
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
                </label>

                <label className="field">
                  <span className="field-label">Full name</span>
                  <div className="input-with-icon">
                    <Icon name="user" size={17} />
                    <input
                      value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                      placeholder="First name, middle name, last name"
                      autoComplete="name"
                      required
                    />
                  </div>
                  <span className="field-hint">It must match the name on your enrollment record.</span>
                </label>

                <label className="field">
                  <span className="field-label">New password</span>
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
                  <span className="field-label">Confirm new password</span>
                  <div className="input-with-icon">
                    <Icon name="lock" size={17} />
                    <input
                      type={showPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      placeholder="Re-type your new password"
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
                  {submitting ? "Saving…" : "Set new password"}
                  {!submitting ? <Icon name="chevronRight" size={17} /> : null}
                </button>

                <p className="switch-hint">
                  Remembered it?{" "}
                  <button type="button" className="link-btn" onClick={() => switchMode("login")}>
                    Sign in
                  </button>
                </p>
                <p className="switch-hint">Staff accounts ask the admin office to reset the password.</p>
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
                  DEMO ACCOUNTS • CLICK TO FILL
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

        </main>

        <footer className="login-footer">
          <div className="login-footer-row">
            <span><Icon name="shield" size={12} /> Secure Login</span>
            <span className="login-footer-sep">|</span>
            <span><Icon name="lock" size={12} /> Protected Data</span>
            <span className="login-footer-sep">|</span>
            <span><Icon name="clock" size={12} /> Always Available</span>
          </div>
          <p className="login-footnote">CampusFlow · Capstone prototype · Data stays on this device.</p>
        </footer>
      </div>
    </div>
  );
}
