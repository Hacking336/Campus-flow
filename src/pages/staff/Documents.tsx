import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useApi } from "../../lib/useApi";
import { api } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import type { DocumentRecord } from "../../lib/types";
import { dateLabel, DOC_TYPES, formatDate, formatDateTime } from "../../lib/format";
import { EmptyState, PageError, Spinner, StatusBadge, StatusTrack } from "../../components/ui";
import { Icon } from "../../components/Icon";
import { CancelRecordModal, DocumentModal, DocumentRequestModal } from "../../components/RecordModals";
import { Timeline } from "../../components/Timeline";
import { QrScanModal, type QrFound } from "../../components/QrScanModal";
import { csvStamp, downloadCsv } from "../../lib/csv";
import { printClaimSlip } from "../../lib/print";
import { ImportRecordsModal } from "../../components/ImportRecordsModal";

const STATUS_FILTERS = ["all", "requested", "processing", "ready", "claimed", "cancelled"] as const;
const CANCELLABLE = ["requested", "processing", "ready"];

export function StaffDocuments() {
  const { user } = useAuth();
  const { notify } = useToast();
  const [params, setParams] = useSearchParams();
  const focusId = Number(params.get("focus")) || null;
  const [status, setStatus] = useState<string>(params.get("status") ?? "all");
  const [type, setType] = useState("");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [limit, setLimit] = useState(200);
  const [editing, setEditing] = useState<DocumentRecord | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [cancelling, setCancelling] = useState<DocumentRecord | null>(null);
  const [timelineDoc, setTimelineDoc] = useState<DocumentRecord | null>(null);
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
  }, [debounced, status, type]);

  const search = new URLSearchParams();
  if (debounced) search.set("q", debounced);
  if (status !== "all") search.set("status", status);
  if (type) search.set("type", type);
  search.set("limit", String(limit));
  const path = `/documents?${search.toString()}`;
  const { data, error, loading, reload } = useApi<{ documents: DocumentRecord[]; total?: number }>(path);

  // A staff notification links here with ?focus=<id>: open that request at once
  // instead of making staff search for the student. The record may not be in the
  // current page, so fall back to loading it by id.
  const focusedRef = useRef<number | null>(null);
  useEffect(() => {
    if (!focusId || focusedRef.current === focusId) return;
    const target = data?.documents.find((doc) => doc.id === focusId);
    if (target) {
      focusedRef.current = focusId;
      setEditing(target);
      const next = new URLSearchParams(params);
      next.delete("focus");
      setParams(next, { replace: true });
      return;
    }
    // Wait for the list to load before deciding the record is missing.
    if (!data) return;
    let cancelled = false;
    focusedRef.current = focusId;
    api<{ document: DocumentRecord }>(`/documents/${focusId}`)
      .then((payload) => {
        if (cancelled) return;
        setEditing(payload.document);
      })
      .catch(() => {
        if (cancelled) return;
        notify("That document request could not be found.", "error");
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

  const canManage = user?.role === "admin" || user?.role === "registrar";
  const documents = data?.documents ?? [];

  const toggleSelected = (id: number) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = documents.length > 0 && documents.every((doc) => selectedIds.has(doc.id));
  const toggleAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(documents.map((doc) => doc.id)));
  };

  // Pick-up day comes in batches, so several records can move to Ready or
  // Claimed at once. Each record keeps its own notification and timeline row.
  const handleBulk = async (nextStatus: "ready" | "claimed") => {
    const chosen = documents.filter((doc) => selectedIds.has(doc.id));
    if (chosen.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    let done = 0;
    const failed: string[] = [];
    for (const doc of chosen) {
      if (doc.status === nextStatus) continue;
      const allowed = nextStatus === "ready" ? ["requested", "processing"] : ["ready"];
      if (!allowed.includes(doc.status)) {
        failed.push(`${doc.student_no} (${doc.status})`);
        continue;
      }
      try {
        await api(`/documents/${doc.id}`, { method: "PATCH", body: JSON.stringify({ status: nextStatus }) });
        done += 1;
      } catch (error) {
        failed.push(`${doc.student_no}: ${(error as Error).message}`);
      }
    }
    setBulkBusy(false);
    setSelectedIds(new Set());
    reload();
    if (failed.length === 0) {
      notify(`${done} request${done === 1 ? "" : "s"} marked ${nextStatus}.`, "success");
    } else {
      notify(`${done} updated. Not updated: ${failed.slice(0, 3).join("; ")}${failed.length > 3 ? "…" : ""}`, "error");
    }
  };

  const handleExport = () => {
    const rows: (string | number | null)[][] = [
      ["Student number", "Student", "Program", "Document", "Status", "Requested", "Ready", "Remarks", "Updated by", "Last update"],
    ];
    for (const doc of documents) {
      rows.push([
        doc.student_no,
        doc.full_name ?? "",
        doc.program ?? "",
        doc.doc_type,
        doc.status,
        doc.date_requested ?? "",
        doc.date_ready ?? "",
        doc.remarks ?? "",
        doc.updated_by ?? doc.encoded_by,
        doc.updated_at,
      ]);
    }
    downloadCsv(`campusflow-documents-${csvStamp()}.csv`, rows);
    notify(`${documents.length} record${documents.length === 1 ? "" : "s"} exported.`, "success");
  };

  const handleSlip = async (doc: DocumentRecord) => {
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
      }>(`/receipts/document/${doc.id}`);
      const opened = printClaimSlip({
        receiptNumber: payload.receipt.receipt_number,
        releasedTo: payload.receipt.released_to,
        releasedBy: payload.receipt.released_by,
        releasedAt: payload.receipt.released_at,
        item: payload.receipt.item_description,
        office: payload.receipt.office,
        studentNo: doc.student_no,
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
    if (found.entity_type !== "document") {
      notify("That pass is for a uniform order. Use the Uniform orders page.", "info");
      return;
    }
    try {
      const payload = await api<{ document: DocumentRecord }>(`/documents/${found.entity_id}`);
      setEditing(payload.document);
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
              aria-label="Search document records"
            />
            {query ? (
              <button type="button" className="input-action" onClick={() => setQuery("")} aria-label="Clear search">
                <Icon name="close" size={16} />
              </button>
            ) : null}
          </div>

          <div className="filter-row">
            <select value={type} onChange={(event) => setType(event.target.value)} aria-label="Filter by document type">
              <option value="">All document types</option>
              {DOC_TYPES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
            {canManage ? (
              <button type="button" className="btn btn-primary" onClick={() => setShowNew(true)}>
                <Icon name="plus" size={16} />
                New request
              </button>
            ) : null}
            {canManage ? (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setImportOpen(true)}
                title="Paste a CSV of records to add many at once"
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
              disabled={documents.length === 0}
              title="Download the records shown as a CSV file"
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
          <Spinner label="Loading document records" />
        ) : documents.length === 0 ? (
          <EmptyState
            icon="file"
            title="No document records found"
            message={
              debounced || status !== "all" || type
                ? "Try a different status, document type, or search term."
                : "No document records are on file."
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
                          aria-label="Select every record on this page"
                        />
                      </th>
                    ) : null}
                    <th>Student</th>
                    <th>Document</th>
                    <th>Progress</th>
                    <th>Requested</th>
                    <th>Ready</th>
                    <th>Remarks</th>
                    <th className="hide-sm">Last update</th>
                    {canManage ? <th className="align-right">Action</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {documents.map((doc) => (
                    <tr key={doc.id} className={selectedIds.has(doc.id) ? "is-selected" : undefined}>
                      {canManage ? (
                        <td className="checkbox-cell">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(doc.id)}
                            onChange={() => toggleSelected(doc.id)}
                            aria-label={`Select ${doc.full_name}'s ${doc.doc_type} request`}
                          />
                        </td>
                      ) : null}
                      <td>
                        <div className="cell-primary">
                          <strong>{doc.full_name}</strong>
                          <small>{doc.student_no}</small>
                        </div>
                      </td>
                      <td>
                        <div className="cell-primary">
                          <strong>{doc.doc_type}</strong>
                          <small>{doc.program}</small>
                        </div>
                      </td>
                      <td>
                        <StatusTrack kind="document" status={doc.status} compact />
                      </td>
                      <td>{formatDate(doc.date_requested)}</td>
                      <td>{doc.date_ready ? dateLabel(doc.date_ready) : <span className="muted">—</span>}</td>
                      <td className="cell-remarks">{doc.remarks || <span className="muted">—</span>}</td>
                      <td className="hide-sm">
                        <div className="cell-primary">
                          <span>{formatDateTime(doc.updated_at)}</span>
                          <small>{doc.updated_by || doc.encoded_by}</small>
                        </div>
                      </td>
                      {canManage ? (
                        <td className="align-right">
                          <div className="row-actions">
                            {CANCELLABLE.includes(doc.status) ? (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-danger-text"
                                onClick={() => setCancelling(doc)}
                              >
                                <Icon name="close" size={15} /> Cancel
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setEditing(doc)}
                            >
                              <Icon name="edit" size={15} /> Update
                            </button>
                            {doc.status === "claimed" ? (
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleSlip(doc)}>
                                <Icon name="download" size={15} /> Slip
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setTimelineDoc(doc)}
                            >
                              <Icon name="clock" size={15} /> Timeline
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
              {documents.map((doc) => (
                <article className="mobile-record" key={`m-${doc.id}`}>
                  <div className="mobile-record-head">
                    <div className="cell-primary">
                      <strong>{doc.full_name}</strong>
                      <small>
                        {doc.student_no} · {doc.doc_type}
                      </small>
                    </div>
                    <StatusBadge status={doc.status} />
                  </div>
                  <div className="mobile-record-meta">
                    <span>Requested {formatDate(doc.date_requested)}</span>
                    <span>{doc.date_ready ? `Ready ${dateLabel(doc.date_ready)}` : "Not ready yet"}</span>
                    {doc.remarks ? <span>{doc.remarks}</span> : null}
                  </div>
                  {canManage ? (
                    <div className="row-actions">
                      {CANCELLABLE.includes(doc.status) ? (
                        <button type="button" className="btn btn-ghost btn-sm btn-danger-text" onClick={() => setCancelling(doc)}>
                          <Icon name="close" size={15} /> Cancel
                        </button>
                      ) : null}
                      {doc.status === "claimed" ? (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleSlip(doc)}>
                          <Icon name="download" size={15} /> Slip
                        </button>
                      ) : null}
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTimelineDoc(doc)}>
                        <Icon name="clock" size={15} /> Timeline
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(doc)}>
                        <Icon name="edit" size={15} /> Update
                      </button>
                    </div>
                  ) : null}
                </article>
              ))}
            </div>

            <p className="table-foot">
              {documents.length} record{documents.length === 1 ? "" : "s"} shown
              {data?.total && data.total > documents.length ? ` of ${data.total}` : ""} · statuses are updated by registrar staff
            </p>
            {data?.total && data.total > documents.length && limit < 1000 ? (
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
        <DocumentRequestModal
          onClose={() => setShowNew(false)}
          onSaved={reload}
        />
      ) : null}

      {importOpen ? (
        <ImportRecordsModal
          kind="documents"
          onClose={() => setImportOpen(false)}
          onImported={reload}
        />
      ) : null}

      {editing ? (
        <DocumentModal
          studentNo={editing.student_no}
          studentName={editing.full_name}
          record={editing}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      ) : null}

      {cancelling ? (
        <CancelRecordModal
          title="Cancel this document request?"
          subtitle={`${cancelling.full_name} · ${cancelling.doc_type}`}
          message="The request is withdrawn: the student stops seeing it as pending or ready, and the Registrar's Office no longer prepares it."
          endpoint={`/documents/${cancelling.id}/cancel`}
          onClose={() => setCancelling(null)}
          onCancelled={reload}
        />
      ) : null}

      {timelineDoc ? (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setTimelineDoc(null)}>
          <div className="modal modal-wide" role="dialog" aria-modal="true">
            <header className="modal-header">
              <div>
                <h2>Request timeline</h2>
                <p>{timelineDoc.full_name} · {timelineDoc.doc_type}</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setTimelineDoc(null)} aria-label="Close">
                <Icon name="close" size={18} />
              </button>
            </header>
            <div className="modal-body">
              <Timeline entity="document" entityId={timelineDoc.id} />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
