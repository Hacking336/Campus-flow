import { useEffect, useState } from "react";
import { useApi } from "../../lib/useApi";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { api, ApiError } from "../../lib/api";
import type { QueueReport, ReleaseSheetRow } from "../../lib/types";
import { dateLabel, formatDate, todayInput } from "../../lib/format";
import { EmptyState, Field, PageError, Spinner, StatCard } from "../../components/ui";
import { Icon } from "../../components/Icon";
import { printReleaseSheet } from "../../lib/print";
import { isMissingRouteError, loadFallbackReport, loadFallbackSheet } from "../../lib/reportFallback";

function days(value: number | null | undefined) {
  return value === null || value === undefined ? "—" : `${value}d`;
}

export function StaffReports() {
  const { notify } = useToast();
  const { user } = useAuth();
  const { data: apiData, error, loading, reload } = useApi<QueueReport>("/reports/queue");
  const [sheetDate, setSheetDate] = useState(todayInput());
  const [sheetMode, setSheetMode] = useState<"claimed" | "ready">("claimed");
  const [printing, setPrinting] = useState(false);
  const [fallback, setFallback] = useState<QueueReport | null>(null);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  // A server from before the report routes answers "API route not found". The
  // page then counts the records itself, so Reports still opens.
  useEffect(() => {
    if (!error || !user || !isMissingRouteError(error)) return undefined;
    let cancelled = false;
    loadFallbackReport(user.role)
      .then((report) => {
        if (!cancelled) setFallback(report);
      })
      .catch(() => {
        if (!cancelled) setFallbackFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [error, user]);

  const data = apiData ?? fallback;

  if (!data) {
    if (loading || (error && !fallbackFailed)) {
      return <Spinner label={error ? "Counting your records" : "Loading the queue report"} />;
    }
    return <PageError message={error ?? "Could not load the report."} onRetry={reload} />;
  }

  const canDocs = data.scope !== "uniforms";
  const canUniforms = data.scope !== "documents";
  const readyTotal = data.documents.totals.ready + data.uniforms.totals.ready;

  async function printSheet() {
    setPrinting(true);
    try {
      let payload: { rows: ReleaseSheetRow[] };
      try {
        payload = await api<{ rows: ReleaseSheetRow[] }>(
          `/reports/release-sheet?mode=${sheetMode}&date=${encodeURIComponent(sheetDate)}`
        );
      } catch (err) {
        if (!isMissingRouteError(err)) throw err;
        payload = { rows: await loadFallbackSheet(user?.role ?? "admin", sheetMode, sheetDate) };
      }
      const opened = printReleaseSheet({
        title: sheetMode === "claimed" ? "Daily release sheet" : "Ready items sheet",
        subtitle: `${formatDate(sheetDate)} · ${payload.rows.length} record${payload.rows.length === 1 ? "" : "s"}`,
        columns:
          sheetMode === "claimed"
            ? ["Receipt", "Student", "Student no.", "Item", "Office", "Released by"]
            : ["Student", "Student no.", "Item", "Office", "Ready since", "Pick up by"],
        rows: payload.rows.map((row) =>
          sheetMode === "claimed"
            ? [row.reference ?? "", row.full_name, row.student_no, row.item, row.office, row.released_by ?? ""]
            : [
                row.full_name,
                row.student_no,
                row.item,
                row.office,
                formatDate(row.at),
                row.pickup_until ? formatDate(row.pickup_until) : "—",
              ]
        ),
      });
      if (!opened) notify("Allow pop-ups for this site to print the sheet.", "error");
      else notify(`${payload.rows.length} record${payload.rows.length === 1 ? "" : "s"} sent to print.`);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not load the release sheet.", "error");
    } finally {
      setPrinting(false);
    }
  }

  return (
    <div className="page-stack">
      <section className="stat-grid">
        <StatCard label="Ready now" value={readyTotal} icon="clock" tone="amber" hint="waiting at both desks" />
        <StatCard
          label="Claimed"
          value={data.documents.totals.claimed + data.uniforms.totals.claimed}
          icon="check"
          tone="emerald"
          hint="all time"
        />
        <StatCard
          label="Waiting too long"
          value={data.overdue}
          icon="alert"
          tone="rose"
          hint={`held more than ${data.window_days} days`}
        />
        <StatCard
          label="Hold window"
          value={`${data.window_days}d`}
          icon="calendar"
          tone="violet"
          hint="set in Settings"
        />
      </section>

      {!apiData ? (
        <p className="muted small">
          This server does not have the report route yet. The page counted your records itself for these numbers.
        </p>
      ) : null}

      {canDocs ? (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Registrar queue</h2>
              <p>Average days to prepare a document, and days from ready to claimed.</p>
            </div>
            <span className="mini-icon">
              <Icon name="file" size={16} />
            </span>
          </div>
          {data.documents.rows.length === 0 ? (
            <EmptyState icon="file" title="No document records" message="Nothing to measure yet." />
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Total</th>
                    <th>Pending</th>
                    <th>Ready</th>
                    <th>Claimed</th>
                    <th>To ready</th>
                    <th>To claimed</th>
                  </tr>
                </thead>
                <tbody>
                  {data.documents.rows.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <strong>{row.key}</strong>
                      </td>
                      <td>{row.total}</td>
                      <td>{row.pending}</td>
                      <td>{row.ready}</td>
                      <td>{row.claimed}</td>
                      <td>{days(row.avg_days_to_ready)}</td>
                      <td>{days(row.avg_days_to_claim)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {canUniforms ? (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Property queue</h2>
              <p>Average days per uniform type, from order to ready and ready to claimed.</p>
            </div>
            <span className="mini-icon">
              <Icon name="shirt" size={16} />
            </span>
          </div>
          {data.uniforms.rows.length === 0 ? (
            <EmptyState icon="shirt" title="No uniform orders" message="Nothing to measure yet." />
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Uniform</th>
                    <th>Total</th>
                    <th>Pending</th>
                    <th>Ready</th>
                    <th>Claimed</th>
                    <th>To ready</th>
                    <th>To claimed</th>
                  </tr>
                </thead>
                <tbody>
                  {data.uniforms.rows.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <strong>{row.key}</strong>
                      </td>
                      <td>{row.total}</td>
                      <td>{row.pending}</td>
                      <td>{row.ready}</td>
                      <td>{row.claimed}</td>
                      <td>{days(row.avg_days_to_ready)}</td>
                      <td>{days(row.avg_days_to_claim)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Oldest ready items</h2>
            <p>Follow these up first. Overdue means past the hold window.</p>
          </div>
          <span className="mini-icon">
            <Icon name="alert" size={16} />
          </span>
        </div>
        {data.oldest.length === 0 ? (
          <EmptyState icon="check" title="Nothing waiting" message="Every ready item has been collected." />
        ) : (
          <ul className="insight-list">
            {data.oldest.map((row) => (
              <li key={`${row.kind}-${row.id}`} className="insight-row">
                <span className={`insight-icon tone-${row.overdue ? "rose" : row.kind === "document" ? "emerald" : "violet"}`}>
                  <Icon name={row.kind === "document" ? "file" : "shirt"} size={16} />
                </span>
                <div className="insight-copy">
                  <strong>{row.item}</strong>
                  <p>
                    {row.full_name} · {row.student_no} · {row.office}
                  </p>
                  <small style={{ color: "#6b7280" }}>
                    Ready {dateLabel(row.ready_since)} · waiting {row.days_waiting} day
                    {row.days_waiting === 1 ? "" : "s"}
                    {row.pickup_until ? ` · hold until ${formatDate(row.pickup_until)}` : ""}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Daily release sheet</h2>
            <p>Print every release, or every item that became ready, for one day.</p>
          </div>
          <span className="mini-icon">
            <Icon name="download" size={16} />
          </span>
        </div>
        <div className="form-row">
          <Field label="Day" htmlFor="sheet-date">
            <input id="sheet-date" type="date" value={sheetDate} onChange={(event) => setSheetDate(event.target.value)} />
          </Field>
          <Field label="Sheet" htmlFor="sheet-mode">
            <select
              id="sheet-mode"
              value={sheetMode}
              onChange={(event) => setSheetMode(event.target.value as "claimed" | "ready")}
            >
              <option value="claimed">Items claimed that day</option>
              <option value="ready">Items that became ready that day</option>
            </select>
          </Field>
        </div>
        <div className="button-row" style={{ marginTop: "0.75rem" }}>
          <button type="button" className="btn btn-primary" onClick={printSheet} disabled={printing}>
            <Icon name="download" size={16} />
            {printing ? "Preparing…" : "Print sheet"}
          </button>
        </div>
        <p className="muted small">The sheet has signature lines for the person who prepared it and the person who received the items.</p>
      </section>
    </div>
  );
}
