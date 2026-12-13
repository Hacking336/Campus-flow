import { useState } from "react";
import { api, ApiError } from "../lib/api";
import { useToast } from "../context/ToastContext";
import { Modal } from "./ui";
import { Icon } from "./Icon";

const EXAMPLES: Record<"documents" | "uniforms", string> = {
  documents:
    "student_no,doc_type,status,date_requested,date_ready,remarks\n2024-00101,TOR,ready,2026-11-20,2026-12-01,For job application",
  uniforms:
    "student_no,category,item,size,status,date_ordered,remarks\n2024-00101,PE,Pants,M,ready,2026-12-01,For PE class",
};

/**
 * Paste or choose a CSV of records. The server checks every line and reports
 * the bad ones; the good lines are saved. Rows never move stock.
 */
export function ImportRecordsModal({
  kind,
  onClose,
  onImported,
}: {
  kind: "documents" | "uniforms";
  onClose: () => void;
  onImported: () => void;
}) {
  const { notify } = useToast();
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<{ created: number; errors: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function pickFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setCsv(await file.text());
    event.target.value = "";
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const payload = await api<{ created: number; errors: string[] }>(`/${kind}/import`, {
        method: "POST",
        body: JSON.stringify({ csv }),
      });
      setResult(payload);
      if (payload.created > 0) {
        notify(`${payload.created} record${payload.created === 1 ? "" : "s"} imported.`, "success");
        onImported();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not import these records.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      wide
      title={kind === "documents" ? "Import document records" : "Import uniform orders"}
      subtitle="Paste CSV rows or choose a CSV file. Bad lines are reported and skipped."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
          <button type="submit" form="import-records-form" className="btn btn-primary" disabled={busy || !csv.trim()}>
            <Icon name="upload" size={16} />
            {busy ? "Importing…" : "Import records"}
          </button>
        </>
      }
    >
      <form id="import-records-form" className="form-stack" onSubmit={submit}>
        <div className="field">
          <span className="field-label">CSV rows</span>
          <textarea
            rows={8}
            value={csv}
            onChange={(event) => setCsv(event.target.value)}
            placeholder={EXAMPLES[kind]}
            spellCheck={false}
          />
          <span className="field-hint">
            <strong>Columns:</strong>{" "}
            {kind === "documents"
              ? "student_no, doc_type, status, date_requested, date_ready, remarks"
              : "student_no, category, item, size, status, date_ordered, remarks"}
          </span>
        </div>

        <div className="button-row">
          <label className="btn btn-ghost" style={{ cursor: "pointer" }}>
            <Icon name="upload" size={16} /> Choose CSV file
            <input type="file" accept=".csv,text/csv" onChange={pickFile} hidden />
          </label>
          <span className="muted small">
            {kind === "documents"
              ? "Status: requested, processing, ready, claimed or cancelled."
              : "Status: ordered, ready or cancelled. Imported rows never move P.E. stock."}
          </span>
        </div>

        {error ? (
          <div className="alert alert-error" role="alert">
            <Icon name="alert" size={17} />
            <span>{error}</span>
          </div>
        ) : null}

        {result ? (
          <div className={result.errors.length > 0 ? "alert" : "alert alert-success"} role="status">
            <Icon name={result.errors.length > 0 ? "alert" : "check"} size={17} />
            <div>
              <strong>
                {result.created} record{result.created === 1 ? "" : "s"} imported
                {result.errors.length > 0 ? `, ${result.errors.length} skipped` : ""}.
              </strong>
              {result.errors.length > 0 ? (
                <ul className="import-errors">
                  {result.errors.slice(0, 8).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                  {result.errors.length > 8 ? <li>…and {result.errors.length - 8} more.</li> : null}
                </ul>
              ) : null}
            </div>
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
