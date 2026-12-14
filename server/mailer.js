/**
 * Optional email notice when a request becomes ready.
 *
 * The app works without it. Set RESEND_API_KEY (and optionally MAIL_FROM) in
 * the server environment to turn it on. Nothing is sent when the key is empty,
 * and a failed send never blocks or fails the API request that caused it.
 *
 * Resend is used through its plain REST API, so the server needs no new
 * dependency. Any provider with the same shape can be swapped in below.
 */

const API_KEY = (process.env.RESEND_API_KEY || "").trim();
const FROM = (process.env.MAIL_FROM || "CampusFlow <onboarding@resend.dev>").trim();
const ENDPOINT = "https://api.resend.com/emails";

export const mailEnabled = API_KEY.length > 0;

export function mailStatus() {
  return { enabled: mailEnabled, from: mailEnabled ? FROM : null };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Send one plain email. Never throws: failures are logged and returned. */
export async function sendMail({ to, subject, text }) {
  if (!mailEnabled) return { sent: false, reason: "email is off" };
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: FROM, to: [to], subject, text }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.warn(`[mail] send failed (${response.status}): ${detail.slice(0, 200)}`);
      return { sent: false, reason: `status ${response.status}` };
    }
    return { sent: true };
  } catch (error) {
    console.warn(`[mail] send failed: ${error?.message || error}`);
    return { sent: false, reason: "network error" };
  }
}

/**
 * Tell a student that one item is ready. Fire and forget: the caller does not
 * await, so a slow mail service cannot delay the staff member's save.
 */
export function sendReadyNotice({ to, name, item, office, pickupNote }) {
  if (!mailEnabled || !to) return;
  const line = `${item} is ready for pick-up at the ${office}.`;
  const text = [
    `Hello ${name || "student"},`,
    "",
    line,
    pickupNote ? pickupNote : "",
    "",
    "Open CampusFlow to see your records and show your pick-up pass.",
  ]
    .filter(Boolean)
    .join("\n");
  void sendMail({ to, subject: `Ready for pick-up: ${item}`, text });
}

/**
 * Remind a student that an item is still waiting. Deduplicated by the job, so a
 * student gets one reminder per item, not one per day.
 */
export function sendReminderNotice({ to, name, item, office, waitingDays, pickupNote }) {
  if (!mailEnabled || !to) return;
  const text = [
    `Hello ${name || "student"},`,
    "",
    `Your ${item} has been ready for pick-up at the ${office} for ${waitingDays} day${waitingDays === 1 ? "" : "s"}.`,
    pickupNote ? pickupNote : "Bring your school ID when you collect it.",
    "",
    "If you cannot collect it soon, contact the office so they can hold it for you.",
  ]
    .filter(Boolean)
    .join("\n");
  void sendMail({ to, subject: `Still waiting: ${item}`, text });
}

/** Small helper for a branded HTML body, if a caller ever needs one. */
export function simpleHtml(text) {
  return `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.6">${escapeHtml(text).replace(/\n/g, "<br>")}</div>`;
}
