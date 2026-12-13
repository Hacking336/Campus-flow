import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import campusBg from "../assets/campus-neon.png";
import "../styles-landing.css";

const NAV_LINKS = [
  { href: "#home", label: "Home", active: true },
  { href: "#features", label: "Features" },
  { href: "#how-it-works", label: "How It Works" },
  { href: "#about", label: "About" },
];

const FEATURES: { icon: string; title: string; description: string }[] = [
  {
    icon: "file",
    title: "Request & Track",
    description: "Submit document requests and monitor their status in real-time.",
  },
  {
    icon: "bell",
    title: "Instant Notifications",
    description: "Get timely updates on your requests and pick-ups.",
  },
  {
    icon: "shield",
    title: "Secure & Private",
    description: "Your data is protected with our secure system.",
  },
  {
    icon: "qr",
    title: "QR Pick-up",
    description: "Show your QR pass and claim your documents easily.",
  },
];

const STEPS: { icon: string; title: string; description: string }[] = [
  { icon: "user", title: "Sign In", description: "Log in with your student number or staff username." },
  { icon: "file", title: "Submit a Request", description: "Request documents or check your pick-up status." },
  { icon: "check", title: "Get It Done", description: "Receive updates and claim your documents with ease." },
];

const HERO_TILES = [
  { icon: "file", title: "Request & Track", description: "Submit requests and track their real-time status." },
  { icon: "bell", title: "Stay Notified", description: "Get updates on your requests and pick-ups." },
  { icon: "shield", title: "Secure & Private", description: "Your account and records are protected." },
  { icon: "qr", title: "Easy Pick-up", description: "Show your QR pass and claim with ease." },
];

function BrandMark({ small = false }: { small?: boolean }) {
  return (
    <span className={small ? "brand-mark lp-brand-mark-sm" : "brand-mark"}>
      <span className="brand-bar" />
      <span className="brand-bar" />
      <span className="brand-bar" />
    </span>
  );
}

export function Landing() {
  return (
    <div className="lp">
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <a className="lp-brand" href="#home" aria-label="CampusFlow home">
            <BrandMark />
            <strong>
              Campus<span className="brand-flow">Flow</span>
            </strong>
          </a>
          <nav className="lp-nav-links" aria-label="Landing sections">
            {NAV_LINKS.map((link) => (
              <a key={link.href} href={link.href} className={link.active ? "is-active" : undefined}>
                {link.label}
              </a>
            ))}
          </nav>
          <div className="lp-nav-cta">
            <Link className="lp-btn lp-btn-primary lp-btn-sm" to="/login">
              Sign In
              <Icon name="chevronRight" size={15} />
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="lp-hero" id="home">
          <div className="lp-hero-copy">
            <span className="lp-badge">
              <span className="lp-dot" />
              Smarter Campus. Smoother Process.
            </span>
            <h1>
              Welcome to
              <br />
              Campus<span className="lp-grad">Flow</span>
            </h1>
            <p className="lp-lede">
              Track your document requests and uniform pick-ups anytime, anywhere. Fast, simple, and secure.
            </p>
            <div className="lp-actions">
              <Link className="lp-btn lp-btn-primary" to="/login">
                Get Started
                <Icon name="chevronRight" size={17} />
              </Link>
              <a className="lp-btn lp-btn-ghost" href="#how-it-works">
                <span className="lp-play">
                  <Icon name="play" size={12} />
                </span>
                Watch Demo
              </a>
            </div>
          </div>

          <div className="lp-preview-wrap">
            <div className="lp-preview" aria-hidden="true">
              <div className="lp-preview-head">
                <BrandMark small />
                <div>
                  <strong>
                    Campus<span className="brand-flow">Flow</span>
                  </strong>
                  <small>Document &amp; uniform pick-up tracker</small>
                </div>
              </div>
              <span className="lp-preview-badge">
                <Icon name="graduation" size={11} />
                2026–2027 • 1st Semester
              </span>
              <h3>
                Welcome back to
                <br />
                <span className="lp-grad">CampusFlow</span>
              </h3>
              <p className="lp-preview-lede">
                Track your document requests and uniform pick-ups anytime, anywhere. Fast, simple, and secure.
              </p>
              <div className="lp-preview-grid">
                {HERO_TILES.map((tile) => (
                  <div key={tile.title} className="lp-preview-tile">
                    <span className="lp-preview-tile-icon">
                      <Icon name={tile.icon} size={13} />
                    </span>
                    <div>
                      <strong>{tile.title}</strong>
                      <small>{tile.description}</small>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <span className="lp-float" aria-hidden="true">
              <Icon name="file" size={22} />
            </span>
            <span className="lp-glow lp-glow-a" aria-hidden="true" />
            <span className="lp-glow lp-glow-b" aria-hidden="true" />
          </div>
        </section>

        <section className="lp-section" id="features">
          <div className="lp-section-head">
            <span className="lp-eyebrow">Powerful Features</span>
            <h2>Designed for a Better Campus Experience</h2>
          </div>
          <div className="lp-features">
            {FEATURES.map((feature) => (
              <article key={feature.title} className="lp-feature">
                <span className="lp-feature-icon">
                  <Icon name={feature.icon} size={20} />
                </span>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-section lp-how" id="how-it-works">
          <div className="lp-section-head">
            <span className="lp-eyebrow">How It Works</span>
            <h2>Simple Steps. Big Convenience.</h2>
          </div>
          <ol className="lp-steps">
            {STEPS.map((step, index) => (
              <li key={step.title} className="lp-step">
                <span className="lp-step-no">{index + 1}</span>
                <span className="lp-step-icon">
                  <Icon name={step.icon} size={26} />
                </span>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="lp-cta" id="about" style={{ backgroundImage: `linear-gradient(90deg, rgba(8,7,13,0.10) 0%, rgba(16,10,34,0.72) 46%, rgba(30,16,64,0.95) 100%), url(${campusBg})` }}>
          <div className="lp-cta-copy">
            <h2>Ready to Get Started?</h2>
            <p>Experience a faster, easier way to manage your campus requests.</p>
            <Link className="lp-btn lp-btn-primary" to="/login">
              Sign In Now
              <Icon name="chevronRight" size={17} />
            </Link>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <div className="lp-footer-brand">
            <BrandMark />
            <div>
              <strong>
                Campus<span className="brand-flow">Flow</span>
              </strong>
              <small>A smarter campus, together.</small>
            </div>
          </div>
          <span className="lp-footer-sep" aria-hidden="true" />
          <nav className="lp-footer-links" aria-label="Footer">
            {NAV_LINKS.map((link) => (
              <a key={link.href} href={link.href}>
                {link.label}
              </a>
            ))}
            <a href={`${import.meta.env.BASE_URL}CampusFlow-Documentation.md`} download="CampusFlow-Documentation.md">
              Documentation
            </a>
          </nav>
          <div className="lp-socials" aria-hidden="true">
            <span className="lp-social">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
                <path d="M13.5 21v-7.3h2.5l.4-2.9h-2.9V9c0-.8.2-1.4 1.4-1.4H16.6V5.1c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2h-2.5v2.9h2.5V21h3Z" />
              </svg>
            </span>
            <span className="lp-social">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                <path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2C2 8.8 2 12 2 12s0 3.2.4 4.8a2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8c.4-1.6.4-4.8.4-4.8s0-3.2-.4-4.8ZM10 15.1V8.9l5.3 3.1-5.3 3.1Z" />
              </svg>
            </span>
            <span className="lp-social">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7">
                <rect x="2.5" y="4.5" width="19" height="15" rx="2.5" />
                <path d="m3.5 6.5 8.5 6.5 8.5-6.5" />
              </svg>
            </span>
          </div>
        </div>
        <p className="lp-copy">© 2026 CampusFlow. All rights reserved.</p>
      </footer>
    </div>
  );
}
