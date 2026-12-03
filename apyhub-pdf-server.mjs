/**
 * Minimal ApyHub HTML → PDF download service for the CampusFlow workspace.
 *
 * The CampusFlow Express app uses the same integration in
 * Campus-flow/server/apyhub.js; this standalone module keeps the PDF download
 * runnable from the workspace root without extra dependencies.
 *
 * Run: APY_TOKEN=<token> node apyhub-pdf-server.mjs
 * Then: curl -X POST http://localhost:4322/api/pdf \
 *         -H 'Content-Type: application/json' \
 *         -d '{"html":"<html><body><h1>Invoice</h1></body></html>"}' -o invoice.pdf
 *
 * APY_TOKEN stays on the server. HTML is rendered as supplied; this does not
 * fetch or render live pages.
 */
import http from "node:http";
import { pathToFileURL } from "node:url";

const CONVERT_PATH = "/apyhub/convert-html-to-pdf/base64/download";
const DEFAULT_BASE_URL = "https://api.eu.apyhub.com";
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 60_000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function convertHtmlToPdf(html) {
  return convertHtmlToPdfBytes(html);
}

async function convertHtmlToPdfBytes(html) {
  if (typeof html !== "string" || !html.trim()) {
    throw new HttpError(400, "HTML content is required.");
  }
  if (Buffer.byteLength(html, "utf8") > MAX_HTML_BYTES) {
    throw new HttpError(413, "HTML content is too large to convert (maximum 2 MB).");
  }

  const token = (process.env.APY_TOKEN || "").trim();
  if (!token) {
    throw new HttpError(503, "PDF generation is not configured on the server. Set APY_TOKEN.");
  }

  const baseUrl = (process.env.APYHUB_BASE_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, "") || DEFAULT_BASE_URL;

  let response;
  try {
    response = await fetch(`${baseUrl}${CONVERT_PATH}`, {
      method: "POST",
      headers: {
        "apy-token": token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ base64: Buffer.from(html, "utf8").toString("base64") }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new HttpError(502, "ApyHub took too long to render the PDF. Try again shortly.");
    }
    throw new HttpError(502, "Could not reach ApyHub. Try again shortly.");
  }

  if (!response.ok) {
    const detail = await upstreamErrorDetail(response);
    if (response.status === 401 || response.status === 403) {
      throw new HttpError(502, `ApyHub rejected the configured APY_TOKEN (HTTP ${response.status})${detail}`);
    }
    throw new HttpError(502, `ApyHub could not convert the HTML to PDF (HTTP ${response.status})${detail}`);
  }

  const pdf = Buffer.from(await response.arrayBuffer());
  if (pdf.length === 0) {
    throw new HttpError(502, "ApyHub returned an empty PDF response.");
  }
  return pdf;
}

async function upstreamErrorDetail(response) {
  try {
    const body = (await response.text()).slice(0, 4096);
    const parsed = JSON.parse(body);
    for (const field of ["error", "message", "detail"]) {
      if (typeof parsed?.[field] === "string" && parsed[field].trim()) {
        return `: ${parsed[field].trim().slice(0, 200)}`;
      }
    }
  } catch {
    // Non-JSON error bodies add no useful detail; report the status only.
  }
  return ".";
}

function escapeHtml(value) {
  return String(value ?? "-")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Small invoice template used by GET /invoice.pdf for a synthetic check. */
export function invoiceHtml({ number = "INV-2026-0042", studentNo = "2024-00101", name = "Juan Miguel Reyes", item = "Transcript of records", amount = "150.00" } = {}) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Invoice ${escapeHtml(number)}</title>
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: Arial, sans-serif; color: #1f2937; font-size: 12px; }
  header { border-bottom: 3px solid #1d4ed8; padding-bottom: 12px; }
  .brand { color: #1d4ed8; font-size: 22px; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; margin-top: 20px; }
  th, td { border-bottom: 1px solid #e5e7eb; padding: 8px; text-align: left; }
  th { background: #eff6ff; color: #1e3a8a; }
</style></head>
<body>
  <header><div class="brand">CampusFlow</div><div>Invoice ${escapeHtml(number)}</div></header>
  <p>Student: ${escapeHtml(name)} (${escapeHtml(studentNo)})</p>
  <table><thead><tr><th>Item</th><th>Amount</th></tr></thead>
  <tbody><tr><td>${escapeHtml(item)}</td><td>PHP ${escapeHtml(amount)}</td></tr></tbody></table>
  <p>Total due: PHP ${escapeHtml(amount)}</p>
</body></html>
`;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => {
      chunks.push(chunk);
      if (Buffer.concat(chunks).length > MAX_HTML_BYTES * 2) {
        reject(new HttpError(413, "Request body is too large."));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new HttpError(400, "The request body was not valid JSON."));
      }
    });
    req.on("error", reject);
  });
}

function sendPdf(res, pdf, filename) {
  res.writeHead(200, {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "no-store",
    "Content-Length": pdf.length,
  });
  res.end(pdf);
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.method === "POST" && req.url === "/api/pdf") {
        const body = await readJsonBody(req);
        const pdf = await convertHtmlToPdf(body.html);
        sendPdf(res, pdf, "document.pdf");
        return;
      }
      if (req.method === "GET" && req.url === "/invoice.pdf") {
        const pdf = await convertHtmlToPdf(invoiceHtml());
        sendPdf(res, pdf, "invoice.pdf");
        return;
      }
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found." }));
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error("[apyhub-pdf] unexpected error:", error);
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: status === 500 ? "PDF generation failed." : error.message }));
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 4322;
  createServer().listen(port, "127.0.0.1", () => {
    console.log(`ApyHub PDF service listening on http://localhost:${port}`);
  });
}
