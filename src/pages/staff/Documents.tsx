import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useApi } from "../../lib/useApi";
import { api } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import type { DocumentRecord } from "../../lib/types";
import { dateLabel, DOC_TYPES, formatDate, formatDateTime } from "../../lib/format";
import { EmptyState, PageError, Spinner, StatusTrack } from "../../components/ui";
import { Icon } from "../../components/Icon";
import { CancelRecordModal, DocumentModal, DocumentRequestModal } from "../../components/RecordModals";
import { Timeline } from "../../components/Timeline";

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

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setLimit(200);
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
                    <tr key={doc.id}>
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

      {showNew ? (
        <DocumentRequestModal
          onClose={() => setShowNew(false)}
          onSaved={reload}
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
