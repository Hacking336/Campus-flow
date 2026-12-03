#!/usr/bin/env python3
import re

with open('src/pages/StudentRecords.tsx', 'r') as f:
    content = f.read()

# 1. Add qrCode import after formatDateTime import
content = content.replace(
    '  formatDateTime,\n  STATUS_LABELS,',
    '  formatDateTime,\n  STATUS_LABELS,\nimport { qrCode } from \"../lib/ui-qr\";'
)

# 2. Change Tab type to include qr, receipts, appointments
content = content.replace(
    'type Tab = \"documents\" | \"uniforms\";',
    'type Tab = \"documents\" | \"uniforms\" | \"qr\" | \"receipts\" | \"appointments\";'
)

# 3. Add QR state variables after const [tab, setTab] = useState<Tab>("documents")
content = content.replace(
    'const [tab, setTab] = useState<Tab>(\"documents\");\n\n  if (loading',
    'const [tab, setTab] = useState<Tab>(\"documents\");\n  const [qrReady, setQrReady] = useState(false);\n  const [qrEntity, setQrEntity] = useState<{ type: string; id: number } | null>(null);\n  const [qrExpiry, setQrExpiry] = useState<string | null>(null);\n  const [qrCodeData, setQrCodeData] = useState<string | null>(null);\n\n  if (loading'
)

# 4. Add loadQrPass, loadReceipts, loadAppointments, handleBookAppointment functions
# Insert after the uniformCounts closing brace
qr_functions = '''
  // Load QR pass data
  async function loadQrPass() {
    try {
      if (!data) return;

      const readyDocs = (data.documents || []).filter(
        (d: any) => d.status === \"ready\"
      );
      const readyUniforms = (data.uniforms || []).filter(
        (u: any) => u.status === \"ready\"
      );

      if (readyDocs.length > 0 || readyUniforms.length > 0) {
        const readyItem = readyDocs[0] || readyUniforms[0];
        setQrEntity({
          type: readyItem.doc_type || \"document\",
          id: readyItem.id,
        });
        setQrReady(true);

        // Request QR from backend using authenticated student session
        const response = await fetch(\"/api/qr/student\", {
          method: \"POST\",
          headers: {
            Authorization: `Bearer ${localStorage.getItem(\"campusflow.token\")}`,
            \"Content-Type\": \"application/json\",
          },
          body: JSON.stringify({
            entity_type: readyItem.doc_type || \"document\",
            entity_id: readyItem.id,
            student_no: data.student?.student_no || \"\",
          }),
        });

        if (!response.ok) {
          const errPayload = await response.json();
          throw new Error(
            errPayload.error || \"Failed to generate QR pass from backend\"
          );
        }

        const payload = await response.json();
        setQrExpiry(payload.expires_at || \"\");

        // Generate real QR code from the backend-returned token
        const url = await qrCode(payload.token);
        setQrCodeData(url);
      } else {
        setQrReady(false);
        setQrCodeData(null);
      }
    } catch (e) {
      setQrReady(false);
      setQrCodeData(null);
      console.error(\"QR pass load error:\", e);
    }
  }

  // Load receipts
  async function loadReceipts() {
    try {
      const response = await fetch(\"/api/receipts/student\", {
        headers: {
          Authorization: `Bearer ${localStorage.getItem(\"campusflow.token\")}`,
        },
      });
      if (response.ok) {
        const payload = await response.json();
        const validReceipts = (payload.receipts || []).filter(
          (r: any) => r != null && r.receipt_number
        );
        setReceipts(validReceipts);
      }
    } catch (e) {
      setReceipts([]);
    }
  }

  // Load appointments
  async function loadAppointments() {
    try {
      const response = await fetch(\"/api/appointments\", {
        headers: {
          Authorization: `Bearer ${localStorage.getItem(\"campusflow.token\")}`,
        },
      });
      if (response.ok) {
        const payload = await response.json();
        const validAppointments = (payload.appointments || []).filter(
          (a: any) => a != null && a.id
        );
        setAppointments(validAppointments);
      }
    } catch (e) {
      setAppointments([]);
    }
  }

  // Book appointment
  async function handleBookAppointment(appointmentId: number) {
    try {
      const response = await fetch(\"/api/appointments/book\", {
        method: \"POST\",
        headers: {
          Authorization: `Bearer ${localStorage.getItem(\"campusflow.token\")}`,
          \"Content-Type\": \"application/json\",
        },
        body: JSON.stringify({ appointment_id: appointmentId }),
      });
      const payload = await response.json();
      if (response.ok) {
        alert(payload.message || \"Appointment booked successfully!\");
        loadAppointments();
      } else {
        alert(payload.error || \"Failed to book appointment\");
      }
    } catch (e) {
      alert(\"Failed to connect to server\");
    }
  }'''

# Find the position after uniformCounts closing brace and insert functions
# We need to find "  };" after the uniformCounts block
pattern = r'  const uniformCounts = \{\n    all: uniforms\.length,\n    ready: uniforms\.filter\(uniform\) => uniform\.status =="ready"\)\.length,\n    claimed: uniforms\.filter\(uniform\) => uniform\.status =="claimed"\)\.length,\n  \};'
match = re.search(pattern, content)
if match:
    insert_pos = match.end()
    content = content[:insert_pos] + qr_functions + content[insert_pos:]

# 5. Add QR tab button after Uniforms tab
uniforms_button_end = '          Uniforms\n          <span className="tab-count">{uniformCounts.all}</span>\n        </button>\n      </div>'
qr_tab_button = '''          Uniforms
          <span className="tab-count">{uniformCounts.all}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "qr"}
          className={tab === "qr" ? "is-active" : ""}
          onClick={() => {
            setTab("qr");
            loadQrPass();
          }}
        >
          <Icon name="qr-code" size={17} />
          QR Pickup Pass
          <span className="tab-count">{qrReady ? 1 : 0}</span>
        </button>
      </div>'''

content = content.replace(uniforms_button_end, qr_tab_button)

# 6. Add QR display section after uniforms card, before the closing of the return
# Find the position: after "</section>\n      )}\n    </div>\n  );"
qr_display = '''      ) : tab === "qr" ? (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>QR Pickup Pass</h2>
              <p>Scan this code at the pickup window for fast release</p>
            </div>
          </div>

          {qrReady ? (
            <div style={{ textAlign: "center", padding: "20px" }}>
              {qrCodeData ? (
                <img
                  src={qrCodeData}
                  alt="QR Code"
                  style={{ width: "256px", height: "256px", margin: "0 auto" }}
                />
              ) : null}
              <div style={{ marginTop: "20px", textAlign: "left" }}>
                <div><strong>Request:</strong> {qrEntity?.id}</div>
                <div><strong>Type:</strong> {qrEntity?.type === "document" ? "Document" : "Uniform"}</div>
                <div><strong>Expires:</strong> {formatDateTime(qrExpiry ?? "")}</div>
                <div><strong>Office:</strong> Registrar's Office</div>
                <div><strong>Instructions:</strong> Present this QR code at the pickup window. The token expires in 24 hours from generation.</div>
              </div>
            </div>
          ) : (
            <EmptyState
              icon="file"
              title="No QR pass available"
              message="No requests are currently ready for pickup. Once a document or uniform request is ready, a QR pass will appear here."
            />
          )}
        </section>
      ) : tab === "receipts" ? (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Claim Receipts</h2>
              <p>View your permanent claim receipts</p>
            </div>
          </div>

          {receipts.length === 0 ? (
            <EmptyState
              icon="file"
              title="No receipts yet"
              message="Complete a claim to generate a receipt. Your receipts will appear here."
            />
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Receipt #</th>
                    <th>Item</th>
                    <th>Released To</th>
                    <th>Released By</th>
                    <th>Date &amp; Time</th>
                  </tr>
                </thead>
                <tbody>
                  {receipts.map((receipt) => (
                    <tr key={receipt.receipt_number}>
                      <td><strong>{receipt.receipt_number}</strong></td>
                      <td>{receipt.item_description}</td>
                      <td>{receipt.released_to}</td>
                      <td>{receipt.released_by}</td>
                      <td>{formatDateTime(receipt.released_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : tab === "appointments" ? (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Pickup Appointments</h2>
              <p>Book an appointment for document/uniform pickup</p>
            </div>
          </div>

          {appointments.length === 0 ? (
            <EmptyState
              icon="calendar"
              title="No available appointments"
              message="All appointment slots are currently full. Check back later for new slots."
            />
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Time Slot</th>
                    <th>Capacity</th>
                    <th>Available</th>
                    <th>Book</th>
                  </tr>
                </thead>
                <tbody>
                  {appointments.map((apt) => (
                    <tr key={apt.id}>
                      <td>{formatShortDate(apt.date)}</td>
                      <td>{timeLabel(apt.time_slot)}</td>
                      <td>{apt.capacity}</td>
                      <td>{apt.capacity > 0 ? `${apt.capacity - 1} available` : "Full"}</td>
                      <td>
                        {apt.is_active && apt.capacity > 0 ? (
                          <button
                            type="button"
                            onClick={() => handleBookAppointment(apt.id)}
                            style={{
                              padding: "6px 12px",
                              fontSize: "12px",
                              fontWeight: "500",
                              border: "1px solid #3b82f6",
                              borderRadius: "6px",
                              background: "#3b82f6",
                              color: "white",
                              cursor: "pointer",
                            }}
                          >
                            Book
                          </button>
                        ) : (
                          <span className="muted">Full / Inactive</span>
                        )
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null
    </div>
  );'''

# Find and replace the return statement closing
old_return = '    </div>\n  );'
new_return = qr_display
content = content.replace(old_return, new_return)

with open('src/pages/StudentRecords.tsx', 'w') as f:
    f.write(content)

print("Done - QR fixes applied")