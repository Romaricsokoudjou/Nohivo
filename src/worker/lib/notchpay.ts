import type { Env } from "../env";

/**
 * Notch Pay (https://notchpay.co): online collection by MTN Mobile Money, Orange Money and card.
 * Enabled only when the NOTCHPAY_PUBLIC_KEY secret is set on the Worker.
 * A payment is never trusted from the browser redirect or the webhook body alone:
 * its status is always read back from the Notch Pay API before the wallet is credited.
 */

const API = "https://api.notchpay.co";

export function notchpayCurrencies(env: Env) {
  if (!env.NOTCHPAY_PUBLIC_KEY) return [];
  return (env.NOTCHPAY_CURRENCIES ?? "XAF").split(",").map((c) => c.trim().toUpperCase()).filter(Boolean);
}

export async function startNotchpayPayment(
  env: Env,
  input: { reference: string; amountMajor: number; currency: string; email: string | null; phone: string | null; name: string; callback: string },
) {
  const res = await fetch(`${API}/payments`, {
    method: "POST",
    headers: { Authorization: env.NOTCHPAY_PUBLIC_KEY!, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      amount: input.amountMajor,
      currency: input.currency,
      reference: input.reference,
      description: "Recharge portefeuille NOHIVO",
      callback: input.callback,
      customer: { name: input.name, email: input.email ?? undefined, phone: input.phone ?? undefined },
      email: input.email ?? undefined,
      phone: input.phone ?? undefined,
    }),
  });
  const data = (await res.json().catch(() => null)) as { authorization_url?: string; transaction?: unknown; message?: string } | null;
  if (!res.ok || !data?.authorization_url) {
    console.error("notchpay init failed", res.status, data?.message ?? "");
    return null;
  }
  return { url: data.authorization_url };
}

export async function fetchNotchpayPayment(env: Env, reference: string) {
  const res = await fetch(`${API}/payments/${encodeURIComponent(reference)}`, {
    headers: { Authorization: env.NOTCHPAY_PUBLIC_KEY!, Accept: "application/json" },
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as {
    transaction?: { reference?: string; status?: string; amount?: number; currency?: string };
  } | null;
  const t = data?.transaction;
  if (!t?.status) return null;
  return { status: t.status, amountMajor: Number(t.amount), currency: String(t.currency ?? "").toUpperCase(), reference: t.reference ?? null };
}
