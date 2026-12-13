import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useApi } from "../../lib/useApi";
import { api } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import type { UniformOrder } from "../../lib/types";
import { dateLabel, formatDate, timeLabel, uniformLabel } from "../../lib/format";
import { EmptyState, PageError, Spinner, StatusBadge, StatusTrack } from "../../components/ui";
import { Icon } from "../../components/Icon";
import { CancelRecordModal, UniformItemsModal, UniformModal, UniformOrderModal } from "../../components/RecordModals";
import { QrScanModal, type QrFound } from "../../components/QrScanModal";
import { csvStamp, downloadCsv } from "../../lib/csv";
import { printClaimSlip } from "../../lib/print";
import { ImportRecordsModal } from "../../components/ImportRecordsModal";

const STATUS_FILTERS = ["all", "ordered", "ready", "claimed", "cancelled"] as const;
const CANCELLABLE = ["ordered", "ready"];
const CATEGORY_FILTERS = ["all", "PE", "General", "Nursing"] as const;

export function StaffUniforms() {
  const { user } = useAuth();
  const { notify } = useToast();
  const [params, setParams] = useSearchParams();
  const focusId = Number(params.get("focus")) || null;
  const [status, setStatus] = useState<string>(params.get("status") ?? "all");
  const [category, setCategory] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [limit, setLimit] = useState(200);
  const [editing, setEditing] = useState<UniformOrder | null>(null);
  const [cancelling, setCancelling] = useState<UniformOrder | null>(null);
  const [managing, setManaging] = useState<UniformOrder | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setLimit(200);
    setSelectedIds(new Set());
  }, [debounced, status, category]);

  const search = new URLSearchParams();
  if (debounced) search.set("q", debounced);
  if (status !== "all") search.set("status", status);
  if (category !== "all") search.set("category", category);
  search.set("limit", String(limit));
  const path = `/uniforms?${search.toString()}`;
  const { data, error, loading, reload } = useApi<{ uniforms: UniformOrder[]; total?: number }>(path);

  // A staff notification links here with ?focus=<id>: open that order at once.
  // The order may not be in the current page, so fall back to loading it by id.
  const focusedRef = useRef<number | null>(null);
  useEffect(() => {
    if (!focusId || focusedRef.current === focusId) return;
    const target = data?.uniforms.find((uniform) => uniform.id === focusId);
    if (target) {
      focusedRef.current = focusId;
      setEditing(target);
      const next = new URLSearchParams(params);
      next.delete("focus");
      setParams(next, { replace: true });
      return;
    }
    if (!data) return;
    let cancelled = false;
    focusedRef.current = focusId;
    api<{ uniform: UniformOrder }>(`/uniforms/${focusId}`)
      .then((payload) => {
        if (cancelled) return;
        setEditing(payload.uniform);
      })
      .catch(() => {
        if (cancelled) return;
        notify("That uniform order could not be found.", "error");
      })
      .finally(() => {
        const next = new URLSearchParams(params);
        next.delete("focus");
        setParams(next, { replace: true });
      });
    return () => {
      cancelled = true;
    };
  }, [focusId, data, params, setParams, notify]);

  const canManage = user?.role === "admin" || user?.role === "custodian";
  const uniforms = data?.uniforms ?? [];

  const toggleSelected = (id: number) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = uniforms.length > 0 && uniforms.every((uniform) => selectedIds.has(uniform.id));
  const toggleAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(uniforms.map((uniform) => uniform.id)));
  };

  // Claiming in bulk still moves stock piece by piece, so a short size fails
  // only its own order and the rest of the batch continues.
  const handleBulk = async (nextStatus: "ready" | "claimed") => {
    const chosen = uniforms.filter((uniform) => selectedIds.has(uniform.id));
    if (chosen.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    let done = 0;
    const failed: string[] = [];
    for (const uniform of chosen) {
      if (uniform.status === nextStatus) continue;
      const allowed = nextStatus === "ready" ? ["ordered"] : ["ready"];
      if (!allowed.includes(uniform.status)) {
        failed.push(`${uniform.student_no} (${uniform.status})`);
        continue;
      }
      try {
        await api(`/uniforms/${uniform.id}`, { method: "PATCH", body: JSON.stringify({ status: nextStatus }) });
        done += 1;
      } catch (error) {
        failed.push(`${uniform.student_no}: ${(error as Error).message}`);
      }
    }
    setBulkBusy(false);
    setSelectedIds(new Set());
    reload();
    if (failed.length === 0) {
      notify(`${done} order${done === 1 ? "" : "s"} marked ${nextStatus}.`, "success");
    } else {
      notify(`${done} updated. Not updated: ${failed.slice(0, 3).join("; ")}${failed.length > 3 ? "…" : ""}`, "error");
    }
  };

  const handleExport = () => {
    const rows: (string | number | null)[][] = [
      ["Student number", "Student", "Program", "Category", "Item", "Size", "Quantity", "Status", "Tailoring", "Ordered", "Time", "Remarks", "Updated by", "Last update"],
    ];
    for (const uniform of uniforms) {
      rows.push([
        uniform.student_no,
        uniform.full_name ?? "",
        uniform.program ?? "",
        uniform.category,
        uniform.item ?? "",
        uniform.size ?? "",
        uniform.quantity ?? 1,
        uniform.status,
        uniform.tailoring_status ?? "",
        uniform.date_ordered,
        uniform.time_ordered ?? "",
        uniform.remarks ?? "",
        uniform.updated_by ?? uniform.encoded_by,
        uniform.updated_at,
      ]);
    }
    downloadCsv(`campusflow-uniforms-${csvStamp()}.csv`, rows);
    notify(`${uniforms.length} order${uniforms.length === 1 ? "" : "s"} exported.`, "success");
  };

  const handleSlip = async (uniform: UniformOrder) => {
    try {
      const payload = await api<{
        receipt: {
          receipt_number: string;
          released_to: string;
          released_by: string;
          released_at: string;
          item_description: string;
          office: string;
          pickup_until: string | null;
          representative: { name: string; id_number: string | null } | null;
        };
      }>(`/receipts/uniform/${uniform.id}`);
      const opened = printClaimSlip({
        receiptNumber: payload.receipt.receipt_number,
        releasedTo: payload.receipt.released_to,
        releasedBy: payload.receipt.released_by,
        releasedAt: payload.receipt.released_at,
        item: payload.receipt.item_description,
        office: payload.receipt.office,
        studentNo: uniform.student_no,
        pickupUntil: payload.receipt.pickup_until,
        representative: payload.receipt.representative,
      });
      if (!opened) notify("Allow pop-ups for this site to print the slip.", "error");
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const handleScanFound = async (found: QrFound) => {
    setScanOpen(false);
    if (found.entity_type !== "uniform") {
      notify("That pass is for a document. Use the Document records page.", "info");
      return;
    }
    try {
      const payload = await api<{ uniform: UniformOrder }>(`/uniforms/${found.entity_id}`);
      setEditing(payload.uniform);
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  return (
    <div className="page-stack">
      <section className="dash-panel record-panel">
        <div className="toolbar toolbar-wrap">
          <div className="search-field">
            <Icon name="search" size={18} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search student number or name"
              aria-label="Search uniform orders"
            />
            {query ? (
              <button type="button" className="input-action" onClick={() => setQuery("")} aria-label="Clear search">
                <Icon name="close" size={16} />
              </button>
            ) : null}
          </div>

          <div className="filter-row">
            <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Filter by uniform type">
              {CATEGORY_FILTERS.map((value) => (
                <option key={value} value={value}>
                  {value === "all" ? "All uniform types" : value === "PE" ? "P.E. uniform" : `${value} uniform`}
                </option>
              ))}
            </select>
            {canManage ? (
              <button type="button" className="btn btn-primary" onClick={() => setShowNew(true)}>
                <Icon name="plus" size={16} />
                New order
              </button>
            ) : null}
            {canManage ? (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setImportOpen(true)}
                title="Paste a CSV of orders to add many at once"
              >
                <Icon name="upload" size={16} /> Import CSV
              </button>
            ) : null}
            <button type="button" className="btn btn-ghost" onClick={() => setScanOpen(true)}>
              <Icon name="qr" size={16} /> Check pass
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={handleExport}
              disabled={uniforms.length === 0}
              title="Download the orders shown as a CSV file"
            >
              <Icon name="download" size={16} /> Export CSV
            </button>
          </div>
        </div>

        <div className="segmented-tabs record-tabs" role="tablist" aria-label="Filter by status">
          {STATUS_FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={status === value}
              className={status === value ? "is-active" : ""}
              onClick={() => setStatus(value)}
            >
              {value === "all" ? "All" : value === "ready" ? "Ready for pick-up" : value[0].toUpperCase() + value.slice(1)}
            </button>
          ))}
        </div>

        {canManage && selectedIds.size > 0 ? (
          <div className="bulk-bar" role="region" aria-label="Bulk actions">
            <span>
              <strong>{selectedIds.size}</strong> selected
            </span>
            <div className="row-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleBulk("ready")} disabled={bulkBusy}>
                <Icon name="check" size={15} /> Mark ready
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleBulk("claimed")} disabled={bulkBusy}>
                <Icon name="check" size={15} /> Mark claimed
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedIds(new Set())}>
                Clear
              </button>
            </div>
          </div>
        ) : null}

        {error ? <PageError message={error} onRetry={reload} /> : null}

        {loading && !data ? (
          <Spinner label="Loading uniform orders" />
        ) : uniforms.length === 0 ? (
          <EmptyState
            icon="shirt"
            title="No uniform orders found"
            message={
              debounced || status !== "all" || category !== "all"
                ? "Try a different status, uniform type, or search term."
                : "No uniform orders are on file."
            }
            action={
              canManage ? (
                <button type="button" className="btn btn-primary" onClick={() => setShowNew(true)}>
                  <Icon name="plus" size={16} /> New order
                </button>
              ) : null
            }
          />
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    {canManage ? (
                      <th className="checkbox-cell">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={toggleAll}
                          aria-label="Select every order on this page"
                        />
                      </th>
                    ) : null}
                    <th>Student</th>
                    <th>Uniform</th>
                    <th>Size</th>
                    <th>Qty</th>
                    <th>Progress</th>
                    <th>Tailoring</th>
                    <th>Ordered</th>
                    <th>Remarks</th>
                    <th className="hide-sm">Last update</th>
                    {canManage ? <th className="align-right">Action</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {uniforms.map((uniform) => (
                    <tr key={uniform.id} className={selectedIds.has(uniform.id) ? "is-selected" : undefined}>
                      {canManage ? (
                        <td className="checkbox-cell">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(uniform.id)}
                            onChange={() => toggleSelected(uniform.id)}
                            aria-label={`Select ${uniform.full_name}'s ${uniformLabel(uniform.category, uniform.item)} order`}
                          />
                        </td>
                      ) : null}
                      <td>
                        <div className="cell-primary">
                          <strong>{uniform.full_name}</strong>
                          <small>{uniform.student_no}</small>
                        </div>
                      </td>
                      <td>
                        <div className="cell-primary">
                          <strong>{uniformLabel(uniform.category, uniform.item)}</strong>
                          <small>{uniform.category} uniform</small>
                        </div>
                      </td>
                      <td>{uniform.size || <span className="muted">—</span>}</td>
                      <td>{uniform.quantity ?? 1}</td>
                      <td>
                        <StatusTrack kind="uniform" status={uniform.status} compact />
                      </td>
                      <td>
                        {uniform.tailoring_status ? (
                          <StatusBadge status={uniform.tailoring_status} />
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <div className="cell-primary">
                          <span>{formatDate(uniform.date_ordered)}</span>
                          <small>{timeLabel(uniform.time_ordered)}</small>
                        </div>
                      </td>
                      <td className="cell-remarks">{uniform.remarks || <span className="muted">—</span>}</td>
                      <td className="hide-sm">
                        <div className="cell-primary">
                          <span>{dateLabel(uniform.updated_at)}</span>
                          <small>{uniform.updated_by || uniform.encoded_by}</small>
                        </div>
                      </td>
                      {canManage ? (
                        <td className="align-right">
                          <div className="row-actions">
                            {CANCELLABLE.includes(uniform.status) ? (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => setManaging(uniform)}
                              >
                                <Icon name="shirt" size={15} /> Items
                              </button>
                            ) : null}
                            {CANCELLABLE.includes(uniform.status) ? (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-danger-text"
                                onClick={() => setCancelling(uniform)}
                              >
                                <Icon name="close" size={15} /> Cancel
                              </button>
                            ) : null}
                            {uniform.status === "claimed" ? (
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleSlip(uniform)}>
                                <Icon name="download" size={15} /> Slip
                              </button>
                            ) : null}
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(uniform)}>
                              <Icon name="edit" size={15} /> Update
                            </button>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Phone layout: the table above is hidden below 720px. */}
            <div className="mobile-record-list">
              {uniforms.map((uniform) => (
                <article className="mobile-record" key={`m-${uniform.id}`}>
                  <div className="mobile-record-head">
                    <div className="cell-primary">
                      <strong>{uniform.full_name}</strong>
                      <small>
                        {uniform.student_no} · {uniformLabel(uniform.category, uniform.item)}
                      </small>
                    </div>
                    <StatusBadge status={uniform.status} />
                  </div>
                  <div className="mobile-record-meta">
                    <span>{uniform.size ? `Size ${uniform.size}` : `Qty ${uniform.quantity ?? 1}`}</span>
                    <span>Ordered {formatDate(uniform.date_ordered)}</span>
                    {uniform.tailoring_status ? <span>Tailoring: {uniform.tailoring_status}</span> : null}
                    {uniform.remarks ? <span>{uniform.remarks}</span> : null}
                  </div>
                  {canManage ? (
                    <div className="row-actions">
                      {CANCELLABLE.includes(uniform.status) ? (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setManaging(uniform)}>
                          <Icon name="shirt" size={15} /> Items
                        </button>
                      ) : null}
                      {uniform.status === "claimed" ? (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleSlip(uniform)}>
                          <Icon name="download" size={15} /> Slip
                        </button>
                      ) : null}
                      {CANCELLABLE.includes(uniform.status) ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-danger-text"
                          onClick={() => setCancelling(uniform)}
                        >
                          <Icon name="close" size={15} /> Cancel
                        </button>
                      ) : null}
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(uniform)}>
                        <Icon name="edit" size={15} /> Update
                      </button>
                    </div>
                  ) : null}
                </article>
              ))}
            </div>

            <p className="table-foot">
              {uniforms.length} order{uniforms.length === 1 ? "" : "s"} shown
              {data?.total && data.total > uniforms.length ? ` of ${data.total}` : ""}
            </p>
            {data?.total && data.total > uniforms.length && limit < 1000 ? (
              <div className="button-row" style={{ justifyContent: "center", marginTop: "0.75rem" }}>
                <button type="button" className="btn btn-ghost" onClick={() => setLimit((value) => (value >= 500 ? 1000 : 500))}>
                  Show more records
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      {scanOpen ? <QrScanModal onFound={handleScanFound} onClose={() => setScanOpen(false)} /> : null}

      {showNew ? (
        <UniformOrderModal
          onClose={() => setShowNew(false)}
          onSaved={reload}
        />
      ) : null}

      {importOpen ? (
        <ImportRecordsModal
          kind="uniforms"
          onClose={() => setImportOpen(false)}
          onImported={reload}
        />
      ) : null}

      {editing ? (
        <UniformModal
          studentNo={editing.student_no}
          studentName={editing.full_name}
          record={editing}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      ) : null}

      {managing ? (
        <UniformItemsModal
          studentNo={managing.student_no}
          studentName={managing.full_name}
          category={managing.category}
          onClose={() => setManaging(null)}
          onSaved={reload}
        />
      ) : null}

      {cancelling ? (
        <CancelRecordModal
          title="Cancel this uniform order?"
          subtitle={`${cancelling.full_name} · ${uniformLabel(cancelling.category, cancelling.item)}`}
          message="The order is withdrawn: the student stops seeing it as pending or ready. No stock is deducted, because nothing was claimed."
          endpoint={`/uniforms/${cancelling.id}/cancel`}
          onClose={() => setCancelling(null)}
          onCancelled={reload}
        />
      ) : null}
    </div>
  );
}
