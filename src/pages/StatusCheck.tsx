import { useState } from "react";
import { api, ApiError } from "../lib/api";
import { formatDate } from "../lib/format";
import { Icon } from "../components/Icon";

interface ReadyItem {
  kind: "document" | "uniform";
  item: string;
  office: string;
  ready_since: string;
  pickup_until: string | null;
}

interface StatusResult {
  student_no: string;
  first_name: string;
  program: string | null;
  ready: ReadyItem[];
  pending: number;
  office_hours: string;
  pickup_note: string;
}

/**
 * The front-door check: a student types a student number and a last name and
 * sees only whether something is ready. No login, no personal records.
 */
export function StatusCheck() {
  const [studentNo, setStudentNo] = useState("");
  const [lastName, setLastName] = useState("");
  const [result, setResult] = useState<StatusResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function check(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setResult(null);
    setBusy(true);
    try {
      const payload = await api<StatusResult>("/public/status/check", {
        method: "POST",
        body: JSON.stringify({ student_no: studentNo, last_name: lastName }),
      });
      setResult(payload);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not check your records. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="kiosk-page">
      <div className="kiosk-card">
        <div className="brand">
          <span className="brand-mark">
            <span className="brand-bar" />
            <span className="brand-bar" />
            <span className="brand-bar" />
          </span>
          <span className="brand-text">
            <strong>CampusFlow</strong>
            <small>Pick-up check</small>
          </span>
        </div>

        <h1>Is my document or uniform ready?</h1>
        <p className="muted">
          Enter your student number and your last name. This page shows only whether an item is ready — never your
          grades, remarks or account details.
        </p>

        <form className="form-stack" onSubmit={check}>
          <label className="field">
            <span className="field-label">Student number</span>
            <input
              value={studentNo}
              onChange={(event) => setStudentNo(event.target.value)}
              placeholder="2024-00101"
              autoComplete="off"
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Last name</span>
            <input
              value={lastName}
              onChange={(event) => setLastName(event.target.value)}
              placeholder="Reyes"
              autoComplete="off"
              required
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Checking…" : "Check my records"}
          </button>
        </form>

        {error ? (
          <div className="alert alert-error" role="alert">
            <Icon name="alert" size={17} />
            <span>{error}</span>
          </div>
        ) : null}

        {result ? (
          <div className="kiosk-result">
            <h2>
              Hello, {result.first_name}.
              {result.ready.length > 0
                ? ` You have ${result.ready.length} item${result.ready.length === 1 ? "" : "s"} ready.`
                : " Nothing is ready yet."}
            </h2>
            {result.ready.length > 0 ? (
              <ul className="kiosk-ready">
                {result.ready.map((row, index) => (
                  <li key={`${row.kind}-${index}`}>
                    <span className={`insight-icon tone-${row.kind === "document" ? "emerald" : "violet"}`}>
                      <Icon name={row.kind === "document" ? "file" : "shirt"} size={16} />
                    </span>
                    <div>
                      <strong>{row.item}</strong>
                      <p className="muted small">
                        {row.office} · ready {formatDate(row.ready_since)}
                        {row.pickup_until ? ` · collect by ${formatDate(row.pickup_until)}` : ""}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
            {result.pending > 0 ? (
              <p className="muted">
                {result.pending} other item{result.pending === 1 ? " is" : "s are"} still being prepared.
              </p>
            ) : null}
            <p className="muted small">
              <Icon name="clock" size={14} /> {result.office_hours}
            </p>
            {result.pickup_note ? <p className="muted small">{result.pickup_note}</p> : null}
          </div>
        ) : null}

        <p className="muted small kiosk-foot">
          Staff sign in at <a href="/login">the staff login</a>.
        </p>
      </div>
    </div>
  );
}
