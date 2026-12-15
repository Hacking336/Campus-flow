import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useApi } from "../lib/useApi";
import { ApiError } from "../lib/api";
import { Icon } from "../components/Icon";
import campusBg from "../assets/campus-neon.png";
import type { Role } from "../lib/types";

interface PublicConfig {
  school_year?: string;
  semester?: string;
}

const FEATURES: { icon: string; title: string; description: string }[] = [
  { icon: "file", title: "Request & Track", description: "Submit requests and track their real-time status." },
  { icon: "bell", title: "Stay Notified", description: "Get updates on your requests and pick-ups." },
  { icon: "shield", title: "Secure & Private", description: "Your account and records are protected." },
  { icon: "qr", title: "Easy Pick-up", description: "Show your QR pass and claim with ease." },
];

export function Login() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const { data: config } = useApi<PublicConfig>("/public/config");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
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
    setSubmitting(true);
    try {
      const signedIn = await login(identifier.trim(), password, rememberMe);
      goHome(signedIn.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to sign in. Please try again.");
    } finally {
      setSubmitting(false);
    }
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
              onClick={() => navigate("/")}
            >
              <Icon name="arrowLeft" size={16} />
              <span>Back to home</span>
            </button>

            <div className="login-heading">
              <h2>Sign in to your account</h2>
              <p>Use your student number or staff username</p>
            </div>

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
                </div>

                <button type="submit" className="btn btn-primary btn-lg btn-block login-submit" disabled={submitting}>
                  {submitting ? "Signing in…" : "Sign in"}
                  {!submitting ? <Icon name="chevronRight" size={17} /> : null}
                </button>

            </form>

            <div className="login-help-box">
              <span className="login-help-icon">
                <Icon name="info" size={14} />
              </span>
              <div className="login-help-copy">
                <strong>Need an account?</strong>
                <span>Accounts are created by the Registrar or the admin office. Ask them for your sign-in details.</span>
              </div>
            </div>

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
          <p className="login-footnote">CampusFlow · Capstone prototype · Records are stored in the campus database.</p>
        </footer>
      </div>
    </div>
  );
}
