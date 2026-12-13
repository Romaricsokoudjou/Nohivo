import { isMobileApp, isProApp } from "./platform";

export class ApiRequestError extends Error {
  constructor(public status: number, public code: string, public issues?: { path: string; message: string }[], public data?: Record<string, unknown>) {
    super(code);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, credentials: "same-origin", headers: {} };
  if (isMobileApp()) (init.headers as Record<string, string>)["X-Nohivo-Client"] = "app";
  else if (isProApp()) (init.headers as Record<string, string>)["X-Nohivo-Client"] = "pro-app";
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
  }
  const res = await fetch(`/api/v1${path}`, init);
  const data = res.headers.get("content-type")?.includes("application/json") ? await res.json() : null;
  if (!res.ok) throw new ApiRequestError(res.status, data?.error ?? "request_failed", data?.issues, data ?? undefined);
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, body),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
  del: <T>(path: string) => request<T>("DELETE", path),
};

export function qs(params: Record<string, string | number | undefined | null>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : "";
}

export function fileUrl(key: string | null | undefined) {
  if (!key) return null;
  // Photos of NOHIVO's own catalogue come from Unsplash ("unsplash:photo-…"); every other file is stored by NOHIVO.
  if (key.startsWith("unsplash:")) return `https://images.unsplash.com/${key.slice(9)}?auto=format&fit=crop&w=800&q=70`;
  return `/files/${key}`;
}

export function formatMoney(amountMinor: number | null | undefined, currency: string, lang: string) {
  if (amountMinor == null) return "";
  const minor = ["XAF", "XOF", "GNF", "RWF"].includes(currency) ? 0 : 2;
  const value = amountMinor / 10 ** minor;
  if (currency === "XAF" || currency === "XOF") {
    return `${new Intl.NumberFormat(lang === "en" ? "en-US" : "fr-FR").format(value)} FCFA`;
  }
  return new Intl.NumberFormat(lang === "en" ? "en-US" : "fr-FR", { style: "currency", currency }).format(value);
}

export function toMinor(amount: number, currency: string) {
  const minor = ["XAF", "XOF", "GNF", "RWF"].includes(currency) ? 0 : 2;
  return Math.round(amount * 10 ** minor);
}
