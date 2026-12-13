import { sql } from "drizzle-orm";
import type { Database } from "../db/client";
import type { Env } from "../env";
import { sendMail } from "./mailer";
import { sendSms, smsProvider } from "./sms";

/**
 * NOHIVO PRO: important notifications are also sent by e-mail and, for the urgent ones, by SMS.
 * Every notification is first written in the app (lib/notify.ts); a job running every minute
 * picks the new ones and relays those listed below, for professionals only.
 * Drivers and couriers (NOHIVO RIDE) are not concerned.
 */

/** Notification types relayed by e-mail. */
const EMAIL_TYPES = new Set([
  "request.new",
  "food.order_new",
  "shop.order_new",
  "lesson.new",
  "listing.request_new",
  "request.cancelled",
  "quote.accepted",
  "quote.declined",
  "booking.paid",
  "booking.cancelled",
  "booking.rescheduled",
  "booking.completed",
  "review.new",
  "dispute.opened",
  "dispute.resolved",
  "dispute.rejected",
  "wallet.earning",
  "wallet.withdrawal_paid",
  "wallet.withdrawal_rejected",
  "verification.in_review",
  "verification.info_requested",
  "verification.approved",
  "verification.rejected",
  "service.hidden",
  "service.visible",
  "complaint.warning",
  "account.suspended",
  "account.disabled",
  "account.active",
]);

/** Urgent types also relayed by SMS (an SMS has a cost: kept short). */
const SMS_TYPES = new Set([
  "request.new",
  "food.order_new",
  "shop.order_new",
  "lesson.new",
  "listing.request_new",
  "booking.cancelled",
  "verification.approved",
  "verification.rejected",
  "verification.info_requested",
  "account.suspended",
  "account.disabled",
  "account.active",
]);

export type RelayChannel = "email" | "sms";

export function relayedChannels(type: string): RelayChannel[] {
  const out: RelayChannel[] = [];
  if (EMAIL_TYPES.has(type)) out.push("email");
  if (SMS_TYPES.has(type)) out.push("sms");
  return out;
}

/** What each channel can do right now for this user, and the user's choice (on by default). */
export async function proChannels(env: Env, db: Database, userId: string) {
  const rows = (await db.execute(sql`
    SELECT u.email, u.email_verified_at IS NOT NULL AS "emailVerified",
           u.phone, u.phone_verified_at IS NOT NULL AS "phoneVerified",
           COALESCE((SELECT enabled FROM notification_preferences WHERE user_id = u.id AND channel = 'email'), true) AS "emailEnabled",
           COALESCE((SELECT enabled FROM notification_preferences WHERE user_id = u.id AND channel = 'sms'), true) AS "smsEnabled"
    FROM users u WHERE u.id = ${userId}`)) as unknown as {
    email: string | null; emailVerified: boolean; phone: string | null; phoneVerified: boolean; emailEnabled: boolean; smsEnabled: boolean;
  }[];
  const u = rows[0];
  if (!u) return null;
  return {
    email: {
      enabled: u.emailEnabled,
      available: !!env.RESEND_API_KEY,
      address: u.email,
      ready: !!u.email && u.emailVerified,
    },
    sms: {
      enabled: u.smsEnabled,
      available: !!smsProvider(env),
      address: u.phone,
      ready: !!u.phone && u.phoneVerified,
    },
  };
}

type Pending = {
  id: string; userId: string; type: string; title: string; body: string | null; link: string | null;
  email: string | null; emailOk: boolean; phone: string | null; phoneOk: boolean;
  emailEnabled: boolean; smsEnabled: boolean; language: string;
};

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

function absoluteLink(env: Env, link: string | null) {
  const base = (env.APP_URL || "https://nohivo.space").replace(/\/+$/, "");
  if (!link) return `${base}/notifications`;
  return /^https?:\/\//.test(link) ? link : `${base}${link.startsWith("/") ? "" : "/"}${link}`;
}

export function relayEmail(env: Env, n: Pick<Pending, "title" | "body" | "link" | "language">) {
  const en = n.language === "en";
  const url = absoluteLink(env, n.link);
  const open = en ? "Open in NOHIVO PRO" : "Ouvrir dans NOHIVO PRO";
  const footer = en
    ? "You receive this e-mail because e-mail notifications are on in your NOHIVO settings."
    : "Vous recevez cet e-mail car les notifications par e-mail sont activées dans vos paramètres NOHIVO.";
  const text = [n.title, n.body ?? "", `${open} : ${url}`, "", footer].filter((x, i) => x || i === 3).join("\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#0f172a">
<p style="font-size:13px;font-weight:bold;letter-spacing:.08em;color:#047857">NOHIVO PRO</p>
<h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(n.title)}</h1>
${n.body ? `<p style="font-size:15px;line-height:1.5;white-space:pre-line">${escapeHtml(n.body)}</p>` : ""}
<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="background:#047857;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${open}</a></p>
<p style="font-size:12px;color:#64748b">${footer}</p></div>`;
  return { subject: `NOHIVO PRO : ${n.title}`, text, html };
}

export function relaySms(n: Pick<Pending, "title" | "body">) {
  const text = `NOHIVO PRO : ${n.title}${n.body ? ` - ${n.body}` : ""}`;
  return text.length > 300 ? text.slice(0, 297) + "..." : text;
}

/**
 * Relays new notifications (written less than an hour ago and not yet looked at).
 * Each one is marked before being sent, so that two runs never send it twice.
 * Returns the number of messages sent.
 */
export async function relayNotifications(env: Env, db: Database, limit = 500, maxSends = 15): Promise<number> {
  const claimed = (await db.execute(sql`
    WITH picked AS (
      SELECT n.id FROM notifications n
      WHERE n.relay_state IS NULL AND n.created_at > now() - interval '1 hour'
      ORDER BY n.created_at
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE notifications n SET relay_state = 'seen' FROM picked WHERE n.id = picked.id
    RETURNING n.id, n.user_id AS "userId", n.type, n.title, n.body, n.link`)) as unknown as Pick<Pending, "id" | "userId" | "type" | "title" | "body" | "link">[];
  const all = claimed.filter((n) => relayedChannels(n.type).length > 0);
  // A run sends a limited number of messages; the rest waits for the next minute.
  const relevant = all.slice(0, maxSends);
  const later = all.slice(maxSends).map((n) => n.id);
  if (later.length > 0) {
    await db.execute(sql`UPDATE notifications SET relay_state = NULL
      WHERE id IN (${sql.join(later.map((x) => sql`${x}::uuid`), sql`, `)})`);
  }
  if (relevant.length === 0) return 0;

  const people = (await db.execute(sql`
    SELECT u.id, u.email, u.email_verified_at IS NOT NULL AS "emailOk", u.phone, u.phone_verified_at IS NOT NULL AS "phoneOk",
           u.language,
           COALESCE((SELECT enabled FROM notification_preferences WHERE user_id = u.id AND channel = 'email'), true) AS "emailEnabled",
           COALESCE((SELECT enabled FROM notification_preferences WHERE user_id = u.id AND channel = 'sms'), true) AS "smsEnabled"
    FROM users u
    WHERE u.id IN (${sql.join([...new Set(relevant.map((n) => n.userId))].map((x) => sql`${x}::uuid`), sql`, `)})
      AND u.deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM pro_profiles pp WHERE pp.user_id = u.id)`)) as unknown as
    (Omit<Pending, "id" | "userId" | "type" | "title" | "body" | "link"> & { id: string })[];
  const byId = new Map(people.map((p) => [p.id, p]));

  let sent = 0;
  for (const n of relevant) {
    const p = byId.get(n.userId);
    if (!p) continue;
    const item = { ...n, ...p, id: n.id, userId: n.userId };
    for (const channel of relayedChannels(n.type)) {
      let status: "sent" | "failed" | null = null;
      if (channel === "email" && p.emailEnabled && p.email && p.emailOk && env.RESEND_API_KEY) {
        const mail = relayEmail(env, item);
        status = await sendMail(env, { to: p.email, ...mail }).then((ok) => (ok ? "sent" : "failed"), (e) => {
          console.error("relay_email_failed", e);
          return "failed" as const;
        });
      }
      if (channel === "sms" && p.smsEnabled && p.phone && p.phoneOk && smsProvider(env)) {
        status = (await sendSms(env, p.phone, relaySms(item))) ? "sent" : "failed";
      }
      if (!status) continue;
      if (status === "sent") sent++;
      await db.execute(sql`INSERT INTO notification_deliveries (notification_id, user_id, channel, status)
        VALUES (${n.id}, ${n.userId}, ${channel}, ${status})`);
    }
  }
  return sent;
}
