import { useState } from "react";
import { api, jsonBody } from "../lib/api";
import { Modal } from "./ui";
import { Icon } from "./Icon";

export interface QrFound {
  entity_type: "document" | "uniform";
  entity_id: number;
  student_no: string;
  full_name: string;
}

interface QrScanModalProps {
  onFound: (found: QrFound) => void;
  onClose: () => void;
}

/**
 * The barcode scanner at the counter types the code and presses Enter, so this
 * dialog is just one focused text box. A staff member can also paste the code.
 */
export function QrScanModal({ onFound, onClose }: QrScanModalProps) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The value is passed in so the Enter key on a barcode scanner never reads a
  // stale value from the render before the last keystroke.
  const submit = async (raw: string = code) => {
    const token = raw.trim();
    if (!token || busy) return;
    setBusy(true);
    setError(null);
    try {
      const found = await api<QrFound>("/qr/verify", jsonBody({ token }));
      onFound(found);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Check a pick-up pass"
      subtitle="Scan the student's QR code, or type the code shown under it."
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary" onClick={() => submit()} disabled={busy || !code.trim()}>
          <Icon name="qr" size={16} />
          {busy ? "Checking…" : "Find request"}
        </button>
      }
    >
      <label className="field">
        <span>Pass code</span>
        <input
          autoFocus
          value={code}
          onChange={(event) => setCode(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void submit(event.currentTarget.value);
            }
          }}
          placeholder="Scan or paste the pass code"
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      {error ? (
        <div className="scan-empty">
          <Icon name="alert" size={16} />
          <p>{error}</p>
        </div>
      ) : (
        <p className="muted small">A pass works once. The request opens here, ready to mark Claimed.</p>
      )}
    </Modal>
  );
}
