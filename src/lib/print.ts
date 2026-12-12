/** A small printable claim slip, opened in its own window so the app stays put. */

export interface ClaimSlipData {
  receiptNumber: string;
  releasedTo: string;
  releasedBy: string;
  releasedAt: string;
  item: string;
  office: string;
  studentNo: string;
}

function esc(value: string): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => {
    if (char === "&") return "&amp;";
    if (char === "<") return "&lt;";
    if (char === ">") return "&gt;";
    if (char === '"') return "&quot;";
    return "&#39;";
  });
}

export function printClaimSlip(data: ClaimSlipData) {
  const win = window.open("", "_blank", "width=720,height=820");
  if (!win) return false;

  win.document.write(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Claim slip ${esc(data.receiptNumber)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #18203a; margin: 32px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .muted { color: #6b7280; font-size: 12px; }
  .slip { max-width: 560px; margin: 0 auto; border: 1px solid #d4dae9; border-radius: 12px; padding: 24px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  .brand { font-weight: 700; letter-spacing: .08em; text-transform: uppercase; font-size: 12px; color: #4f46e5; }
  table { width: 100%; border-collapse: collapse; margin-top: 20px; }
  th, td { text-align: left; padding: 9px 0; border-bottom: 1px solid #e4e8f2; font-size: 13px; vertical-align: top; }
  th { width: 38%; color: #6b7280; font-weight: 600; }
  .sign { display: flex; gap: 32px; margin-top: 40px; }
  .sign div { flex: 1; border-top: 1px solid #9aa4bd; padding-top: 6px; font-size: 12px; color: #6b7280; }
  .foot { margin-top: 18px; font-size: 11px; color: #6b7280; }
  @media print { body { margin: 0; } .slip { border: 0; } }
</style></head>
<body>
  <div class="slip">
    <div class="head">
      <div>
        <div class="brand">CampusFlow</div>
        <h1>Pick-up claim slip</h1>
        <div class="muted">${esc(data.office)}</div>
      </div>
      <div style="text-align:right">
        <div class="muted">Receipt no.</div>
        <strong>${esc(data.receiptNumber)}</strong>
      </div>
    </div>
    <table>
      <tr><th>Released to</th><td>${esc(data.releasedTo)}</td></tr>
      <tr><th>Student number</th><td>${esc(data.studentNo)}</td></tr>
      <tr><th>Item</th><td>${esc(data.item)}</td></tr>
      <tr><th>Released by</th><td>${esc(data.releasedBy)}</td></tr>
      <tr><th>Released at</th><td>${esc(new Date(data.releasedAt).toLocaleString())}</td></tr>
    </table>
    <div class="sign">
      <div>Student / representative signature</div>
      <div>Staff signature</div>
    </div>
    <p class="foot">Keep this slip. It is the record that the item above was handed over.</p>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body></html>`);
  win.document.close();
  return true;
}
