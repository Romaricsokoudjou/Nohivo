import { sql } from "drizzle-orm";
import type { Env } from "../env";
import type { Database } from "../db/client";
import { sendMail } from "./mailer";
import { bookingRef } from "./place";

/**
 * The receipt of a NOHIVO PLACE stay, sent by e-mail once the booking is paid (Romaric, 21/12/2026: « après avoir réservé,
 * il doit recevoir sa facture ou sa quittance, par mail »). It is a payment receipt: who was paid, for what, how much and how.
 * Taxes are not computed here: no tax line is shown until NOHIVO's tax rules are set.
 */

interface ReceiptRow {
  id: string; number: string; status: string; checkin: string; checkout: string; nights: number; guests: number; guestName: string;
  unitName: string; nightly: { date: string; priceMinor: number }[] | null; nightsMinor: number; stayFeeMinor: number; totalMinor: number;
  refundedMinor: number; currency: string; paymentRef: string | null; createdAt: string; cancellationPolicy: string;
  checkinFrom: string | null; checkoutUntil: string | null; establishmentName: string; establishmentCode: string; address: string | null;
  district: string | null; city: string; countryFr: string; countryEn: string; countryCode: string; email: string | null; firstName: string;
  lastName: string | null; memberId: string | null; language: string; legalName: string | null; rccm: string | null; taxId: string | null;
  unitKind: string | null;
}

const ZERO_DECIMALS = ["XAF", "XOF", "GNF", "RWF"];

export function receiptMoney(amountMinor: number, currency: string, en: boolean) {
  const decimals = ZERO_DECIMALS.includes(currency) ? 0 : 2;
  const value = amountMinor / 10 ** decimals;
  const locale = en ? "en-US" : "fr-FR";
  if (currency === "XAF" || currency === "XOF") return `${new Intl.NumberFormat(locale).format(value).replace(/\u202f|\u00a0/g, " ")} FCFA`;
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency }).format(value).replace(/\u202f|\u00a0/g, " ");
  } catch {
    return `${value.toFixed(decimals)} ${currency}`;
  }
}

function day(iso: string, en: boolean) {
  const d = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat(en ? "en-GB" : "fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

const POLICY_TEXT: Record<string, { fr: string; en: string }> = {
  flexible: { fr: "Annulation flexible", en: "Flexible cancellation" },
  moderate: { fr: "Annulation modérée", en: "Moderate cancellation" },
  strict: { fr: "Annulation stricte", en: "Strict cancellation" },
  non_refundable: { fr: "Non remboursable", en: "Non-refundable" },
};

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Registration and tax labels used in the hotel's country (same words as the sign-up screen in PLACE). */
function taxLabel(country: string) {
  if (country === "CM" || country === "CG") return "NIU";
  if (country === "CI") return "NCC";
  if (country === "SN") return "NINEA";
  return "NIF";
}

export async function loadReceipt(db: Database, bookingId: string) {
  const rows = (await db.execute(sql`
    SELECT b.id, b.number, b.status, to_char(b.checkin_date, 'YYYY-MM-DD') AS checkin, to_char(b.checkout_date, 'YYYY-MM-DD') AS checkout,
      b.nights, b.guests, b.guest_name AS "guestName", b.unit_name AS "unitName", b.nightly, b.nights_minor::float8 AS "nightsMinor",
      b.stay_fee_minor::float8 AS "stayFeeMinor", b.total_minor::float8 AS "totalMinor", b.refunded_minor::float8 AS "refundedMinor",
      b.currency_code AS currency, b.payment_ref AS "paymentRef", b.created_at AS "createdAt", b.cancellation_policy AS "cancellationPolicy",
      to_char(e.checkin_from, 'HH24:MI') AS "checkinFrom", to_char(e.checkout_until, 'HH24:MI') AS "checkoutUntil",
      e.trade_name AS "establishmentName", e.code AS "establishmentCode", e.address, e.district, ci.name AS city,
      co.name_fr AS "countryFr", co.name_en AS "countryEn", e.country_code AS "countryCode",
      u.email, u.first_name AS "firstName", u.last_name AS "lastName", u.member_id AS "memberId", u.language,
      cl.legal_name AS "legalName", cl.rccm, cl.tax_id AS "taxId", lu.kind AS "unitKind"
    FROM lodging_bookings b
    JOIN lodging_establishments e ON e.id = b.establishment_id
    JOIN cities ci ON ci.id = e.city_id
    JOIN countries co ON co.code = e.country_code
    JOIN users u ON u.id = b.client_id
    LEFT JOIN lodging_units lu ON lu.id = b.unit_id
    LEFT JOIN LATERAL (SELECT bc.legal_name, bc.rccm, bc.tax_id FROM business_claims bc
      WHERE bc.establishment_id = e.id AND bc.status = 'approved' ORDER BY bc.reviewed_at DESC NULLS LAST LIMIT 1) cl ON true
    WHERE b.id = ${bookingId}`)) as unknown as ReceiptRow[];
  return rows[0] ?? null;
}

/** The receipt as plain text and HTML, in the client's language. */
export function renderReceipt(r: ReceiptRow, appUrl: string) {
  const en = r.language === "en";
  const l = (fr: string, enText: string) => (en ? enText : fr);
  const m = (v: number) => receiptMoney(v, r.currency, en);
  const ref = bookingRef(r.number);
  const paidOn = new Intl.DateTimeFormat(en ? "en-GB" : "fr-FR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Douala" })
    .format(new Date(r.createdAt));
  const place = [r.address, r.district, r.city, en ? r.countryEn : r.countryFr].filter(Boolean).join(", ");
  const nightly = Array.isArray(r.nightly) ? r.nightly : [];
  const samePrice = nightly.length > 0 && nightly.every((n) => Number(n.priceMinor) === Number(nightly[0].priceMinor));
  // A conference room is booked by the day, rooms and suites by the night.
  const byDay = r.unitKind === "conference";
  const units = byDay ? l(r.nights > 1 ? "jours" : "jour", r.nights > 1 ? "days" : "day") : l(r.nights > 1 ? "nuits" : "nuit", r.nights > 1 ? "nights" : "night");
  const nightsLine = samePrice ? `${r.nights} ${units} × ${m(Number(nightly[0].priceMinor))}` : `${r.nights} ${units}`;
  const lines: [string, string][] = [[nightsLine, m(r.nightsMinor)]];
  if (r.stayFeeMinor > 0) lines.push([l("Frais de séjour", "Stay fee"), m(r.stayFeeMinor)]);
  const method = r.paymentRef?.startsWith("wallet:") ? l("Portefeuille NOHIVO", "NOHIVO wallet") : l("Paiement NOHIVO", "NOHIVO payment");
  const client = [r.firstName, r.lastName].filter(Boolean).join(" ");
  const seller: string[] = [r.establishmentName];
  if (r.legalName && r.legalName !== r.establishmentName) seller.push(r.legalName);
  if (r.rccm) seller.push(`RCCM ${r.rccm}`);
  if (r.taxId) seller.push(`${taxLabel(r.countryCode)} ${r.taxId}`);
  const stayUrl = `${appUrl}/hebergement/sejours/${r.id}`;
  const title = l(`Reçu de paiement ${ref}`, `Payment receipt ${ref}`);
  const policy = (POLICY_TEXT[r.cancellationPolicy] ?? POLICY_TEXT.moderate)[en ? "en" : "fr"];

  const text = [
    `NOHIVO PLACE · ${title}`,
    "",
    `${l("Bonjour", "Hello")} ${r.firstName},`,
    l("Votre réservation est confirmée et payée. Voici votre reçu (quittance de paiement).", "Your booking is confirmed and paid. Here is your receipt."),
    "",
    `${l("Référence", "Reference")} : ${ref}`,
    `${l("Payé le", "Paid on")} : ${paidOn}`,
    `${l("Client", "Client")} : ${client}${r.memberId ? ` (${r.memberId})` : ""}`,
    `${l("Nom sur la réservation", "Name on the booking")} : ${r.guestName}`,
    "",
    `${l("Établissement", "Property")} : ${seller.join(" · ")}`,
    `${l("Adresse", "Address")} : ${place}`,
    `${byDay ? l("Salle", "Room") : l("Logement", "Room")} : ${r.unitName} · ${r.guests} ${l(r.guests > 1 ? "personnes" : "personne", r.guests > 1 ? "guests" : "guest")}`,
    `${l("Arrivée", "Check-in")} : ${day(r.checkin, en)}${r.checkinFrom ? ` ${l("dès", "from")} ${r.checkinFrom}` : ""}`,
    `${l("Départ", "Check-out")} : ${day(r.checkout, en)}${r.checkoutUntil ? ` ${l("avant", "before")} ${r.checkoutUntil}` : ""}`,
    "",
    ...lines.map(([a, b]) => `${a} : ${b}`),
    `${l("Total payé", "Total paid")} : ${m(r.totalMinor)}`,
    `${l("Moyen de paiement", "Payment method")} : ${method}`,
    ...(r.refundedMinor > 0 ? [`${l("Remboursé", "Refunded")} : ${m(r.refundedMinor)}`] : []),
    `${l("Conditions", "Terms")} : ${policy}`,
    "",
    `${l("Votre séjour", "Your stay")} : ${stayUrl}`,
    "",
    l("L'équipe NOHIVO", "The NOHIVO team"),
  ].join("\n");

  const row = (a: string, b: string, strong = false) =>
    `<tr><td style="padding:6px 0;color:#475569">${esc(a)}</td><td style="padding:6px 0;text-align:right;${strong ? "font-weight:700;color:#0f172a" : "color:#0f172a"}">${esc(b)}</td></tr>`;
  const html = `<!doctype html><html lang="${en ? "en" : "fr"}"><body style="margin:0;background:#f8f5ee;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
<p style="margin:0 0 4px;font-size:13px;font-weight:700;letter-spacing:1px;color:#0b6b3a">NOHIVO PLACE</p>
<h1 style="margin:0 0 16px;font-size:22px">${esc(title)}</h1>
<p style="margin:0 0 16px;font-size:15px">${esc(`${l("Bonjour", "Hello")} ${r.firstName},`)}<br>${esc(l("Votre réservation est confirmée et payée. Voici votre reçu (quittance de paiement).", "Your booking is confirmed and paid. Here is your receipt."))}</p>
<div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:12px">
<table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px">
${row(l("Référence", "Reference"), ref, true)}
${row(l("Payé le", "Paid on"), paidOn)}
${row(l("Client", "Client"), `${client}${r.memberId ? ` (${r.memberId})` : ""}`)}
${row(l("Nom sur la réservation", "Name on the booking"), r.guestName)}
</table></div>
<div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:12px;font-size:14px">
<p style="margin:0 0 4px;font-weight:700;font-size:16px">${esc(r.establishmentName)}</p>
${seller.length > 1 ? `<p style="margin:0 0 4px;color:#475569">${esc(seller.slice(1).join(" · "))}</p>` : ""}
<p style="margin:0 0 10px;color:#475569">${esc(place)}</p>
<table role="presentation" style="width:100%;border-collapse:collapse">
${row(byDay ? l("Salle", "Room") : l("Logement", "Room"), `${r.unitName} · ${r.guests} ${l("pers.", r.guests > 1 ? "guests" : "guest")}`)}
${row(l("Arrivée", "Check-in"), `${day(r.checkin, en)}${r.checkinFrom ? ` · ${r.checkinFrom}` : ""}`)}
${row(l("Départ", "Check-out"), `${day(r.checkout, en)}${r.checkoutUntil ? ` · ${r.checkoutUntil}` : ""}`)}
</table></div>
<div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:12px">
<table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px">
${lines.map(([a, b]) => row(a, b)).join("\n")}
<tr><td colspan="2" style="border-top:1px solid #e2e8f0"></td></tr>
${row(l("Total payé", "Total paid"), m(r.totalMinor), true)}
${row(l("Moyen de paiement", "Payment method"), method)}
${r.refundedMinor > 0 ? row(l("Remboursé", "Refunded"), m(r.refundedMinor)) : ""}
${row(l("Conditions", "Terms"), policy)}
</table></div>
<p style="margin:16px 0"><a href="${esc(stayUrl)}" style="display:inline-block;background:#0b6b3a;color:#fff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:10px">${esc(l("Voir mon séjour", "See my stay"))}</a></p>
<p style="margin:0;font-size:12px;color:#64748b">${esc(l("L'équipe NOHIVO", "The NOHIVO team"))}</p>
</div></body></html>`;
  return { subject: `NOHIVO PLACE · ${title}`, text, html };
}

/** Sends the receipt to the client's e-mail address. Never throws: a stay stays booked even when the e-mail cannot go out. */
export async function sendPlaceReceipt(env: Env, db: Database, bookingId: string): Promise<"sent" | "no_email" | "no_provider" | "not_found" | "failed"> {
  try {
    const r = await loadReceipt(db, bookingId);
    if (!r) return "not_found";
    if (!r.email) return "no_email";
    const mail = renderReceipt(r, env.APP_URL);
    const ok = await sendMail(env, { to: r.email, ...mail });
    return ok ? "sent" : "no_provider";
  } catch (e) {
    console.error("place receipt failed", (e as Error).message);
    return "failed";
  }
}
