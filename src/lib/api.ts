const TOKEN_KEY = "campusflow.token";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY);
}

/* "Remember me" keeps the session after the browser closes (localStorage).
   Without it the session ends with the tab (sessionStorage). */
export function setToken(token: string | null, remember = true) {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  if (token) {
    (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
    return;
  }
  // Saved pages belong to the account that loaded them, so signing out (or an
  // expired session) drops them as well.
  for (let i = localStorage.length - 1; i >= 0; i -= 1) {
    const key = localStorage.key(i);
    if (key && key.startsWith("campusflow.cache:")) localStorage.removeItem(key);
  }
}

let unauthorizedHandler: (() => void) | null = null;
export function onUnauthorized(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export function getApiBase(): string {
  // If VITE_API_BASE is set at build time (e.g. the Render backend URL),
  // requests go straight to that host instead of the local dev proxy.
  // Otherwise fall back to /api, which the Vite dev server proxies to localhost:4318.
  const base = (import.meta.env.VITE_API_BASE || "").trim().replace(/\/+$/, "");
  if (!base) return "/api";
  return base.endsWith("/api") ? base : `${base}/api`;
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${getApiBase()}${path}`, { ...options, headers });
  } catch {
    throw new ApiError("Cannot reach the server. Check that the app is running and try again.", 0);
  }

  if (response.status === 401) {
    setToken(null);
    unauthorizedHandler?.();
  }

  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json") ? await response.json() : null;
  if (!response.ok) {
    throw new ApiError(payload?.error || `Request failed (${response.status}).`, response.status);
  }
  return payload as T;
}

export function jsonBody(value: unknown): RequestInit {
  return { method: "POST", body: JSON.stringify(value) };
}
