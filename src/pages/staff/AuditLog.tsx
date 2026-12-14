import { useMemo, useState } from "react";
import { useApi } from "../../lib/useApi";
import { useToast } from "../../context/ToastContext";
import { api, ApiError } from "../../lib/api";
import type { ActivityEntry } from "../../lib/types";
import { dateLabel } from "../../lib/format";
import { EmptyState, PageError, Spinner } from "../../components/ui";
import { Icon } from "../../components/Icon";

const ENTITY_META: Record<string, { icon: string; tone: string }> = {
  document: { icon: "file", tone: "emerald" },
  uniform: { icon: "shirt", tone: "violet" },
  student: { icon: "users", tone: "sky" },
  settings: { icon: "settings", tone: "amber" },
  account: { icon: "idCard", tone: "rose" },
  inventory: { icon: "box", tone: "amber" },
};

const ENTITY_OPTIONS = [
  { value: "all", label: "All entities" },
  { value: "document", label: "Documents" },
  { value: "uniform", label: "Uniforms" },
  { value: "student", label: "Students" },
  { value: "account", label: "Accounts" },
  { value: "settings", label: "Settings" },
  { value: "inventory", label: "Inventory" },
];

export function StaffAuditLog() {
  const { notify } = useToast();
  const { data, error, loading, reload } = useApi<{ activity: ActivityEntry[] }>(
    "/activity?limit=200"
  );
  const [entityFilter, setEntityFilter] = useState<string>("all");
  const [search, setSearch] = useState<string>("");
  const [undoing, setUndoing] = useState<number | null>(null);

  const entries = data?.activity ?? [];

  const filtered = useMemo(() => {
    return entries.filter((entry) => {
      if (entityFilter !== "all" && entry.entity !== entityFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const haystack = `${entry.actor} ${entry.action} ${entry.detail ?? ""} ${entry.entity_id ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [entries, entityFilter, search]);

  async function undo(entry: ActivityEntry) {
    if (!entry.undo_id || undoing !== null) return;
    setUndoing(entry.undo_id);
    try {
      const payload = await api<{ status: string }>(`/undo/${entry.undo_id}`, { method: "POST" });
      notify(`Change undone. The record is back to ${payload.status}.`, "success");
      reload();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not undo this change.", "error");
    } finally {
      setUndoing(null);
    }
  }

  if (loading && !data) return <Spinner label="Loading audit log" />;
  if (error) return <PageError message={error} onRetry={reload} />;

  return (
    <div className="page-stack">
      <section className="card" style={{ padding: "20px" }}>
        <div className="card-head">
          <div>
            <h2>Audit log</h2>
            <p>Recent activity across all desks and system changes.</p>
          </div>
        </div>

        <div style={{ display: "flex", gap: "12px", marginTop: "12px", flexWrap: "wrap" }}>
          <input
            type="search"
            placeholder="Search by actor, action, detail..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              flex: 1,
              minWidth: "200px",
              padding: "8px 12px",
              border: "1px solid #d1d5db",
              borderRadius: "6px",
              background: "white",
            }}
          />
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            style={{
              padding: "8px 12px",
              border: "1px solid #d1d5db",
              borderRadius: "6px",
              background: "white",
            }}
          >
            {ENTITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="card">
        {filtered.length === 0 ? (
          <EmptyState
            icon="clock"
            title="No activity found"
            message="Activity will appear here as staff make changes."
          />
        ) : (
          <ul className="insight-list">
            {filtered.map((entry) => {
              const meta = ENTITY_META[entry.entity] ?? { icon: "sparkle", tone: "lilac" };
              return (
                <li key={entry.id} className="insight-row">
                  <span className={`insight-icon tone-${meta.tone}`}>
                    <Icon name={meta.icon} size={16} />
                  </span>
                  <div className="insight-copy">
                    <strong>{entry.action}</strong>
                    <p>{entry.detail || entry.actor}</p>
                    <small style={{ color: "#6b7280" }}>
                      {entry.actor} · {dateLabel(entry.created_at)}
                      {entry.entity_id ? ` · ID: ${entry.entity_id}` : ""}
                    </small>
                  </div>
                  {entry.undo_id && !entry.undo_undone_at ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => undo(entry)}
                      disabled={undoing !== null}
                      title="Put this record back to its previous status"
                    >
                      <Icon name="refresh" size={15} />
                      {undoing === entry.undo_id ? "Undoing…" : "Undo"}
                    </button>
                  ) : entry.undo_undone_at ? (
                    <span className="muted small">Undone</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}