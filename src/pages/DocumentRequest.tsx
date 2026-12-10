import { useState, useEffect } from "react";
import { useApi } from "../lib/useApi";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { StatusBadge } from "../components/ui";
import { useToast } from "../context/ToastContext";
import type { DocumentRecord, DocumentRequirement } from "../lib/types";

const DOC_TYPE_LABELS: Record<string, string> = {
  COR: "Certificate of Recommendation",
  COG: "Certificate of Good Moral",
  TOR: "Transcript of Records",
  TCC: "Transcript of College Credit",
  Certification: "Certification of Enrollment",
  Other: "Other",
};

export function DocumentRequestPage() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi<
    { documents?: DocumentRecord[] }
  >("/me/overview", []);

  const lastDocument = data?.documents?.[0];
  const [docType, setDocType] = useState<string>("");
  const [remarks, setRemarks] = useState<string>("");
  const [requirements, setRequirements] = useState<DocumentRequirement[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const { notify } = useToast();

  useEffect(() => {
    if (!docType) {
      setRequirements([]);
      return;
    }
    api<{ requirements: DocumentRequirement[] }>(`/document-requirements/${docType}`)
      .then((data) => setRequirements(data.requirements))
      .catch(() => setRequirements([]));
  }, [docType]);

  if (loading) return <div>Loading...</div>;
  if (error) return <div style={{ color: "red" }}>Error: {error}</div>;
  if (!user?.student_no)
    return <div>Student number not found. <a href="/login">Log in</a>.</div>;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docType || submitting) return;
    setSubmitting(true);
    try {
      const data = await api<{ document: DocumentRecord }>(`/students/${user.student_no}/document-request`, {
        method: "POST",
        body: JSON.stringify({ doc_type: docType, remarks }),
      });
      notify(
        `${data.document.doc_type} request created with status "requested"`,
        "success"
      );
      setDocType("");
      setRemarks("");
      reload();
    } catch (err: any) {
      notify(err.message || "Failed to submit request", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="page-stack"
      style={{
        maxWidth: "600px",
        margin: "0 auto",
      }}
    >
      <section className="card" style={{ padding: "24px" }}>
        <h2>Request New Document</h2>
        <p>
          Submit a document request to the Registrar's Office. Your request will be
          processed and you'll be notified when it's ready.
        </p>

        {loading ? (
          <p>Submitting request...</p>
        ) : error ? (
          <p style={{ color: "red" }}>Error: {error}</p>
        ) : (
          <form onSubmit={handleSubmit} style={{ marginTop: "20px" }}>
            <div style={{ marginBottom: "16px" }}>
              <label style={{ display: "block", marginBottom: "8px" }}>
                Document Type <span style={{ color: "red", fontWeight: "bold" }}>*</span>
              </label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  fontSize: "14px",
                  border: "1px solid #d1d5db",
                  borderRadius: "6px",
                  background: "white",
                }}
              >
                <option value="">Select document type</option>
                <option value="COR">COR — Certificate of Recommendation</option>
                <option value="COG">COG — Certificate of Good Moral</option>
                <option value="TOR">TOR — Transcript of Records</option>
                <option value="TCC">TCC — Transcript of College Credit</option>
                <option value="Certification">
                  Certification of Enrollment
                </option>
                <option value="Other">Other</option>
              </select>
            </div>

            {requirements.length > 0 && (
              <div style={{ marginBottom: "16px" }} className="requirements-section">
                <h4 style={{ marginBottom: "8px" }}>Required documents</h4>
                {requirements.map((req) => (
                  <div key={req.id} style={{ marginBottom: "6px" }} >
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span style={{ width: "24px", fontSize: "12px" }}>{req.required === 1 ? "✓" : "✗"}</span>
                      <span>{req.requirement}</span>
                      {req.required === 1 && !req.required ? (
                        <span style={{ fontSize: "12px", color: "var(--muted-color)" }}>Optional</span>
                      ) : null}
                    </div>
                  </div>
                ))}
                <small style={{ color: "#6b7280", fontSize: "12px" }}>Upload supporting files via your records page.</small>
              </div>
            )}

            <div style={{ marginBottom: "16px" }}>
              <label
                style={{ display: "block", marginBottom: "8px" }}
              >
                Remarks (optional)
              </label>
              <textarea
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                rows={3}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  fontSize: "14px",
                  border: "1px solid #d1d5db",
                  borderRadius: "6px",
                  background: "white",
                  resize: "vertical",
                }}
                placeholder="e.g., Need for job application, school admission, etc."
              ></textarea>
            </div>

            <button
              type="submit"
              disabled={submitting}
              style={{
                width: "100%",
                marginTop: "16px",
                padding: "10px 20px",
                fontSize: "14px",
                fontWeight: "500",
                border: "none",
                borderRadius: "6px",
                background: "#3b82f6",
                color: "white",
                cursor: "pointer",
              }}
            >
              {submitting ? "Submitting..." : "Submit Request"}
            </button>
          </form>
        )}

        {lastDocument && (
          <div
            style={{
              marginTop: "24px",
              paddingTop: "24px",
              borderTop: "1px solid #e5e7eb",
            }}
          >
            <h3>Your Recent Request</h3>
            <p>
              <strong>{DOC_TYPE_LABELS[lastDocument.doc_type]}</strong> — Status:
              <StatusBadge status={lastDocument.status} />
            </p>
            <p
              style={{ fontSize: "12px", color: "#6b7280" }}
            >
              Requested on{" "}
              {lastDocument.date_requested ? new Date(lastDocument.date_requested).toLocaleDateString() : "—"}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}