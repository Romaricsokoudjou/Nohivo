import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody } from "../lib/http";
import { requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { notify } from "../lib/notify";
import { getObject, putObject } from "../lib/storage";
import { pushToUser } from "../realtime";
import { sendPushToUser } from "../lib/webpush";
import { isLessonPair, maskContacts } from "./lessons";

/**
 * Client and professional messaging. One conversation per client and WORKERS professional pair, or per ride (NOHIVO GO /
 * DELIVERY) and its driver or courier. Romaric, 2026-12-21 : « aucun client ne doit discuter directement par la Messagerie
 * avec un professionnel, sauf avec un Chaufeur, ou un Livreur… Uniquement workers, Chaufeur, livreur… Sauf quand il a déjà
 * pris la course, soit la livraison, soit un professionnel a déjà accepté » and « Après ça… il n'y a plus de possibilité
 * d'appeler, sauf voir une discussion terminée ». Messages and calls are only possible while the link is open; afterwards
 * the conversation stays readable, marked as ended. STORE, PLACE, LINGO and other professionals have no direct contact.
 */
export const messageRoutes = new Hono<AppEnv>();

/** The two sides of a conversation: the client, and the WORKERS professional or the ride's driver or courier. */
const PARTIES = sql`LEFT JOIN pro_profiles pp ON pp.id = cv.pro_id LEFT JOIN users pu ON pu.id = cv.partner_user_id JOIN users u ON u.id = cv.client_id`;
const PARTNER_ID = sql`coalesce(pp.user_id, cv.partner_user_id)`;
const PARTNER_NAME = sql`coalesce(pp.display_name, pu.first_name || ' ' || pu.last_name)`;
/**
 * A WORKERS mission the professional has accepted and not finished yet. A LINGO lesson booked online keeps its classroom
 * (the video call happens in this conversation) for the same time, but LINGO has no Messages entry nor contact buttons.
 */
const ACTIVE_BOOKING = ["accepted", "on_the_way", "arrived", "in_progress"];

/** True while the client and the other side are linked: ride or delivery taken, or WORKERS mission accepted, not over. */
export async function conversationOpen(db: AppEnv["Variables"]["db"], conv: { clientId: string; proId: string | null; rideId: string | null; proUserId: string }) {
  if (conv.rideId) {
    const rows = await db.execute(sql`SELECT 1 FROM rides r JOIN couriers co ON co.id = r.courier_id
      WHERE r.id = ${conv.rideId} AND r.status IN ('accepted', 'in_progress') AND co.user_id = ${conv.proUserId}`);
    return rows.length > 0;
  }
  if (!conv.proId) return false;
  const rows = await db.execute(sql`SELECT 1 FROM bookings b WHERE b.client_id = ${conv.clientId} AND b.pro_id = ${conv.proId}
    AND b.status::text IN (${sql.join(ACTIVE_BOOKING.map((x) => sql`${x}`), sql`, `)})
    LIMIT 1`);
  return rows.length > 0;
}

type Ctx = Context<AppEnv>;

interface ConversationRow {
  id: string;
  clientId: string;
  proId: string | null;
  rideId: string | null;
  proUserId: string;
  proName: string;
  clientName: string;
}

async function loadConversation(c: Ctx, id: string) {
  const user = requireUser(c);
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "conversation_not_found");
  const rows = await c.var.db.execute(sql`
    SELECT cv.id, cv.client_id AS "clientId", cv.pro_id AS "proId", cv.ride_id AS "rideId", ${PARTNER_ID} AS "proUserId",
           ${PARTNER_NAME} AS "proName", u.first_name || ' ' || u.last_name AS "clientName"
    FROM conversations cv ${PARTIES}
    WHERE cv.id = ${id}`);
  const conv = rows[0] as unknown as ConversationRow | undefined;
  if (!conv || (conv.clientId !== user.id && conv.proUserId !== user.id)) throw new ApiError(404, "conversation_not_found");
  return { conv, user, otherId: conv.clientId === user.id ? conv.proUserId : conv.clientId };
}

/**
 * Opens (or reuses) the conversation about a WORKERS request, once the professional has accepted it. A conversation that
 * already exists is always returned, to be read. Writing to a professional from a profile is no longer possible.
 */
messageRoutes.post("/conversations", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, z.union([
    z.object({ proSlug: z.string().min(1).max(160) }),
    z.object({ requestId: z.string().uuid() }),
  ]));
  if (!("requestId" in input)) throw new ApiError(403, "contact_not_allowed");
  const reqs = await c.var.db.execute(sql`SELECT r.client_id AS "clientId", r.pro_id AS "proId", r.id, pp.user_id AS "proUserId" FROM service_requests r
    JOIN pro_profiles pp ON pp.id = r.pro_id WHERE r.id = ${input.requestId} AND (r.client_id = ${user.id} OR pp.user_id = ${user.id})`);
  const req = reqs[0] as { clientId: string; proId: string; id: string; proUserId: string } | undefined;
  if (!req) throw new ApiError(404, "request_not_found");
  const existing = await c.var.db.execute(sql`SELECT id FROM conversations WHERE client_id = ${req.clientId} AND pro_id = ${req.proId}`);
  if (existing.length) return c.json({ conversation: existing[0] });
  if (!(await conversationOpen(c.var.db, { clientId: req.clientId, proId: req.proId, rideId: null, proUserId: req.proUserId }))) {
    throw new ApiError(409, "conversation_closed");
  }
  const rows = await c.var.db.execute(sql`INSERT INTO conversations (client_id, pro_id, request_id) VALUES (${req.clientId}, ${req.proId}, ${req.id})
    ON CONFLICT (client_id, pro_id) DO UPDATE SET request_id = coalesce(conversations.request_id, EXCLUDED.request_id) RETURNING id`);
  return c.json({ conversation: rows[0] });
});

messageRoutes.get("/conversations", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT cv.id, cv.last_message_at AS "lastMessageAt",
           CASE WHEN cv.client_id = ${user.id} THEN ${PARTNER_NAME} ELSE u.first_name || ' ' || u.last_name END AS "otherName",
           CASE WHEN cv.client_id = ${user.id} THEN 'client' ELSE 'pro' END AS role,
           (SELECT left(coalesce(m.body, ''), 120) FROM messages m WHERE m.conversation_id = cv.id ORDER BY m.created_at DESC LIMIT 1) AS preview,
           (SELECT m.kind FROM messages m WHERE m.conversation_id = cv.id ORDER BY m.created_at DESC LIMIT 1) AS "previewKind",
           (SELECT m.attachment_name FROM messages m WHERE m.conversation_id = cv.id ORDER BY m.created_at DESC LIMIT 1) AS "previewName",
           (SELECT count(*)::int FROM messages m WHERE m.conversation_id = cv.id AND m.sender_id <> ${user.id} AND m.read_at IS NULL) AS unread
    FROM conversations cv ${PARTIES}
    WHERE (cv.client_id = ${user.id} OR ${PARTNER_ID} = ${user.id})
      AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = cv.id)
    ORDER BY cv.last_message_at DESC LIMIT 100`);
  return c.json({ conversations: rows });
});

messageRoutes.get("/conversations/unread", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT count(*)::int AS n FROM messages m JOIN conversations cv ON cv.id = m.conversation_id ${PARTIES}
    WHERE (cv.client_id = ${user.id} OR ${PARTNER_ID} = ${user.id}) AND m.sender_id <> ${user.id} AND m.read_at IS NULL`);
  return c.json({ unread: (rows[0] as { n: number }).n, call: await incomingCall(c, user.id) });
});

messageRoutes.get("/conversations/:id", async (c) => {
  const { conv, user } = await loadConversation(c, c.req.param("id"));
  const after = c.req.query("after");
  const afterFilter = after && !Number.isNaN(Date.parse(after)) ? sql`AND m.created_at > ${new Date(after).toISOString()}` : sql``;
  const messages = await c.var.db.execute(sql`
    SELECT m.id, m.body, m.kind, m.sender_id = ${user.id} AS mine, m.attachment_key IS NOT NULL AS "hasAttachment",
           m.attachment_name AS "attachmentName", m.attachment_type AS "attachmentType", m.attachment_size AS "attachmentSize",
           m.duration_sec AS "durationSec", cl.video AS "callVideo", cl.status AS "callStatus", cl.caller_id = ${user.id} AS "callMine",
           m.read_at AS "readAt", m.created_at AS "createdAt"
    FROM messages m LEFT JOIN calls cl ON cl.id = m.call_id WHERE m.conversation_id = ${conv.id} ${afterFilter}
    ORDER BY m.created_at DESC LIMIT 200`);
  await c.var.db.execute(sql`UPDATE messages SET read_at = now()
    WHERE conversation_id = ${conv.id} AND sender_id <> ${user.id} AND read_at IS NULL`);
  const role = conv.clientId === user.id ? "client" : "pro";
  const slug = conv.proId ? await c.var.db.execute(sql`SELECT slug FROM pro_profiles WHERE id = ${conv.proId}`) : [];
  return c.json({
    conversation: {
      id: conv.id,
      role,
      otherName: role === "client" ? conv.proName : conv.clientName,
      proSlug: (slug[0] as { slug: string } | undefined)?.slug ?? null,
      rideId: conv.rideId,
      // Ended: the ride, the delivery or the mission is over; the conversation can only be read.
      open: await conversationOpen(c.var.db, conv),
    },
    messages: messages.reverse(),
  });
});

/** Allowed attachments: photos, voice messages and common documents. */
const FILE_TYPES: Record<string, { ext: string; kind: "image" | "audio" | "file" }> = {
  "image/jpeg": { ext: "jpg", kind: "image" },
  "image/png": { ext: "png", kind: "image" },
  "image/webp": { ext: "webp", kind: "image" },
  "image/gif": { ext: "gif", kind: "image" },
  "image/heic": { ext: "heic", kind: "file" },
  "audio/webm": { ext: "webm", kind: "audio" },
  "audio/ogg": { ext: "ogg", kind: "audio" },
  "audio/mp4": { ext: "m4a", kind: "audio" },
  "audio/x-m4a": { ext: "m4a", kind: "audio" },
  "audio/aac": { ext: "aac", kind: "audio" },
  "audio/mpeg": { ext: "mp3", kind: "audio" },
  "audio/wav": { ext: "wav", kind: "audio" },
  "video/mp4": { ext: "mp4", kind: "file" },
  "video/quicktime": { ext: "mov", kind: "file" },
  "application/pdf": { ext: "pdf", kind: "file" },
  "application/msword": { ext: "doc", kind: "file" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { ext: "docx", kind: "file" },
  "application/vnd.ms-excel": { ext: "xls", kind: "file" },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { ext: "xlsx", kind: "file" },
  "application/vnd.ms-powerpoint": { ext: "ppt", kind: "file" },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": { ext: "pptx", kind: "file" },
  "application/vnd.oasis.opendocument.text": { ext: "odt", kind: "file" },
  "application/vnd.oasis.opendocument.spreadsheet": { ext: "ods", kind: "file" },
  "text/plain": { ext: "txt", kind: "file" },
  "text/csv": { ext: "csv", kind: "file" },
  "application/zip": { ext: "zip", kind: "file" },
};
const EXT_TYPES: Record<string, string> = Object.fromEntries(
  Object.entries(FILE_TYPES).map(([type, v]) => [v.ext, type]).concat([["jpeg", "image/jpeg"], ["mp3", "audio/mpeg"]]),
);
const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Mobile browsers sometimes send an empty or generic type: fall back to the file extension. */
function fileType(file: File): string | null {
  const declared = file.type.split(";")[0].trim().toLowerCase();
  if (FILE_TYPES[declared]) return declared;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TYPES[ext] ?? null;
}

function cleanName(name: string, ext: string) {
  const base = name.replace(/[\\/\u0000-\u001f"<>|:*?]/g, "_").trim().slice(0, 180);
  return base || `fichier.${ext}`;
}

messageRoutes.post("/conversations/:id/messages", async (c) => {
  const { conv, user, otherId } = await loadConversation(c, c.req.param("id"));
  if (!(await conversationOpen(c.var.db, conv))) throw new ApiError(409, "conversation_closed");
  let body: string | null = null;
  let kind = "text";
  let attachment: { key: string; name: string; type: string; size: number } | null = null;
  let durationSec: number | null = null;
  const type = c.req.header("content-type") ?? "";
  if (type.startsWith("multipart/form-data")) {
    const form = await c.req.formData();
    const file = form.get("file");
    body = String(form.get("body") ?? "").trim().slice(0, 4000) || null;
    if (file && typeof file !== "string") {
      const mime = fileType(file);
      if (!mime) throw new ApiError(422, "file_type_not_allowed");
      if (file.size > MAX_FILE_BYTES) throw new ApiError(422, "file_too_large");
      if (file.size === 0) throw new ApiError(422, "message_empty");
      const info = FILE_TYPES[mime];
      kind = info.kind;
      if (kind === "audio") {
        const d = Math.round(Number(form.get("duration") ?? 0));
        durationSec = Number.isFinite(d) && d > 0 ? Math.min(d, 600) : null;
      }
      const key = `private/messages/${conv.id}/${randomToken(12)}.${info.ext}`;
      const stored = file.type === mime ? file : new File([file], file.name, { type: mime });
      await putObject(c.env, c.var.db, key, stored);
      attachment = { key, name: cleanName(file.name, info.ext), type: mime, size: file.size };
    }
  } else {
    body = (await parseBody(c, z.object({ body: z.string().trim().min(1).max(4000) }))).body;
  }
  if (!body && !attachment) throw new ApiError(422, "message_empty");
  if (body && conv.proId && (await isLessonPair(c.var.db, conv.clientId, conv.proId))) body = maskContacts(body);

  const recent = await c.var.db.execute(sql`SELECT count(*)::int AS n FROM messages WHERE sender_id = ${user.id} AND created_at > now() - interval '1 minute'`);
  if (Number((recent[0] as { n: number }).n) >= 20) throw new ApiError(429, "too_many_messages");

  const rows = await c.var.db.execute(sql`INSERT INTO messages (conversation_id, sender_id, body, kind, attachment_key, attachment_name, attachment_type, attachment_size, duration_sec)
    VALUES (${conv.id}, ${user.id}, ${body}, ${kind}, ${attachment?.key ?? null}, ${attachment?.name ?? null}, ${attachment?.type ?? null}, ${attachment?.size ?? null}, ${durationSec})
    RETURNING id, body, kind, true AS mine, attachment_key IS NOT NULL AS "hasAttachment", attachment_name AS "attachmentName",
      attachment_type AS "attachmentType", attachment_size AS "attachmentSize", duration_sec AS "durationSec",
      read_at AS "readAt", created_at AS "createdAt"`);
  await c.var.db.execute(sql`UPDATE conversations SET last_message_at = now() WHERE id = ${conv.id}`);

  const from = conv.clientId === user.id ? `${user.firstName} ${user.lastName}` : conv.proName;
  const preview = previewText(kind, body, attachment?.name ?? null);
  await notifyMessage(c, conv.id, otherId, from, preview);
  return c.json({ message: rows[0] }, 201);
});

function previewText(kind: string, body: string | null, name: string | null): { fr: string; en: string } {
  if (kind === "audio") return { fr: "Message vocal", en: "Voice message" };
  if (kind === "image" && !body) return { fr: "Photo", en: "Photo" };
  if (kind === "file" && !body) return { fr: `Fichier : ${name ?? ""}`, en: `File: ${name ?? ""}` };
  const text = (body ?? "").slice(0, 140);
  return { fr: text, en: text };
}

/** Pushes the new message in real time and leaves one unread notification per conversation. */
async function notifyMessage(c: Ctx, conversationId: string, otherId: string, from: string, preview: { fr: string; en: string }) {
  c.executionCtx.waitUntil(pushToUser(c.env, otherId, { type: "message", conversationId }));
  const link = `/messages/${conversationId}`;
  const pending = await c.var.db.execute(sql`SELECT 1 FROM notifications WHERE user_id = ${otherId} AND link = ${link} AND read_at IS NULL`);
  if (!pending.length) {
    await notify(c.var.db, otherId, "message.new", { fr: `Nouveau message de ${from}`, en: `New message from ${from}` }, preview, link);
  }
}

messageRoutes.get("/messages/:id/attachment", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "message_not_found");
  const rows = await c.var.db.execute(sql`
    SELECT m.attachment_key AS key, m.attachment_name AS name, m.kind FROM messages m JOIN conversations cv ON cv.id = m.conversation_id ${PARTIES}
    WHERE m.id = ${id} AND (cv.client_id = ${user.id} OR ${PARTNER_ID} = ${user.id})`);
  const row = rows[0] as { key: string | null; name: string | null; kind: string } | undefined;
  if (!row?.key) throw new ApiError(404, "message_not_found");
  const object = await getObject(c.env, c.var.db, row.key);
  if (!object) throw new ApiError(404, "file_missing");
  const headers: Record<string, string> = {
    "Content-Type": object.contentType,
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  };
  // Documents are always downloaded, never rendered by the browser on our origin.
  if (row.kind === "file" || c.req.query("download")) {
    const name = row.name ?? row.key.split("/").pop()!;
    headers["Content-Disposition"] = `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}`;
  }
  return new Response(object.body, { headers });
});

/* ------------------------------------------------------------------ */
/* Audio and video calls (WebRTC, peer to peer)                        */
/* ------------------------------------------------------------------ */

/** A call that is still ringing after this delay is considered missed. */
const RING_SECONDS = 45;

interface IceServer { urls: string | string[]; username?: string; credential?: string }

interface CallRow {
  id: string;
  conversationId: string;
  callerId: string;
  calleeId: string;
  video: boolean;
  status: string;
  offer: string | null;
  answer: string | null;
  createdAt: string;
  answeredAt: string | null;
}

async function incomingCall(c: Ctx, userId: string) {
  const rows = await c.var.db.execute(sql`
    SELECT cl.id, cl.conversation_id AS "conversationId", cl.video,
           CASE WHEN cv.client_id = cl.caller_id THEN u.first_name || ' ' || u.last_name ELSE ${PARTNER_NAME} END AS "callerName"
    FROM calls cl JOIN conversations cv ON cv.id = cl.conversation_id ${PARTIES}
    WHERE cl.callee_id = ${userId} AND cl.status = 'ringing' AND cl.created_at > now() - make_interval(secs => ${RING_SECONDS})
    ORDER BY cl.created_at DESC LIMIT 1`);
  return rows[0] ?? null;
}

async function loadCall(c: Ctx, id: string) {
  const user = requireUser(c);
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "call_not_found");
  const rows = await c.var.db.execute(sql`
    SELECT id, conversation_id AS "conversationId", caller_id AS "callerId", callee_id AS "calleeId", video, status, offer, answer,
           created_at AS "createdAt", answered_at AS "answeredAt"
    FROM calls WHERE id = ${id} AND (caller_id = ${user.id} OR callee_id = ${user.id})`);
  const call = rows[0] as unknown as CallRow | undefined;
  if (!call) throw new ApiError(404, "call_not_found");
  return { call, user, otherId: call.callerId === user.id ? call.calleeId : call.callerId };
}

/** STUN always; TURN relays too when a Cloudflare TURN key is configured (needed behind strict mobile networks). */
async function iceServers(env: AppEnv["Bindings"]): Promise<IceServer[]> {
  const fallback: IceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return fallback;
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 4 * 3600 }),
    });
    if (!res.ok) throw new Error(`TURN ${res.status}`);
    const data = (await res.json()) as { iceServers: IceServer[] };
    // Port 53 is blocked by browsers and only slows down candidate gathering.
    return data.iceServers.map((s) => ({ ...s, urls: (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u: string) => !/:53(\?|$)/.test(u)) }));
  } catch (e) {
    console.error("TURN credentials failed", (e as Error).message);
    return fallback;
  }
}

/** Records the call outcome in the conversation so both sides see it in the history. */
async function logCall(c: Ctx, call: CallRow, status: string, durationSec: number | null) {
  await c.var.db.execute(sql`INSERT INTO messages (conversation_id, sender_id, kind, call_id, duration_sec)
    VALUES (${call.conversationId}, ${call.callerId}, 'call', ${call.id}, ${durationSec})`);
  await c.var.db.execute(sql`UPDATE conversations SET last_message_at = now() WHERE id = ${call.conversationId}`);
  if (status === "missed") {
    const rows = await c.var.db.execute(sql`
      SELECT CASE WHEN cv.client_id = ${call.callerId} THEN u.first_name || ' ' || u.last_name ELSE ${PARTNER_NAME} END AS name
      FROM conversations cv ${PARTIES} WHERE cv.id = ${call.conversationId}`);
    const name = (rows[0] as { name: string }).name;
    const what = call.video ? { fr: "Appel vidéo manqué", en: "Missed video call" } : { fr: "Appel manqué", en: "Missed call" };
    await notify(c.var.db, call.calleeId, "call.missed", { fr: `${what.fr} de ${name}`, en: `${what.en} from ${name}` },
      { fr: "Rappelez ou laissez un message vocal.", en: "Call back or leave a voice message." }, `/messages/${call.conversationId}`);
  }
  c.executionCtx.waitUntil(pushToUser(c.env, call.callerId, { type: "message", conversationId: call.conversationId }));
  c.executionCtx.waitUntil(pushToUser(c.env, call.calleeId, { type: "message", conversationId: call.conversationId }));
}

/** Push notification to the callee's devices, so the call rings even when the app is closed. */
async function pushCall(c: Ctx, call: { id: string; conversationId: string; calleeId: string; video: boolean },
  kind: "call" | "call.missed" | "call.close", callerName: string) {
  const rows = await c.var.db.execute(sql`SELECT language FROM users WHERE id = ${call.calleeId}`);
  const en = (rows[0] as { language?: string } | undefined)?.language === "en";
  const url = `/messages/${call.conversationId}?appel=${call.id}`;
  const tag = `call-${call.id}`;
  if (kind === "call") {
    return sendPushToUser(c.env, c.var.db, call.calleeId, {
      kind, tag, url, callId: call.id, video: call.video,
      title: en ? `${call.video ? "Video call" : "Call"} from ${callerName}` : `${call.video ? "Appel vidéo" : "Appel"} de ${callerName}`,
      body: en ? "NOHIVO: tap to answer" : "NOHIVO : touchez pour répondre",
    }, { ttl: RING_SECONDS, urgency: "high" });
  }
  if (kind === "call.missed") {
    return sendPushToUser(c.env, c.var.db, call.calleeId, {
      kind, tag, url: `/messages/${call.conversationId}`, callId: call.id, video: call.video,
      title: en ? `Missed ${call.video ? "video call" : "call"} from ${callerName}` : `${call.video ? "Appel vidéo manqué" : "Appel manqué"} de ${callerName}`,
      body: en ? "Call back or leave a voice message." : "Rappelez ou laissez un message vocal.",
    }, { ttl: 3600, urgency: "normal" });
  }
  // Answered or declined on another device: the ringing notification is removed (not sent to Apple, which must show every push).
  return sendPushToUser(c.env, c.var.db, call.calleeId, { kind, tag, url, callId: call.id, title: "", body: "" },
    { ttl: 30, urgency: "high", skipApple: true });
}

async function callerNameOf(c: Ctx, call: { conversationId: string; callerId: string }) {
  const rows = await c.var.db.execute(sql`
    SELECT CASE WHEN cv.client_id = ${call.callerId} THEN u.first_name || ' ' || u.last_name ELSE ${PARTNER_NAME} END AS name
    FROM conversations cv ${PARTIES} WHERE cv.id = ${call.conversationId}`);
  return (rows[0] as { name: string } | undefined)?.name ?? "NOHIVO";
}

messageRoutes.get("/calls/ice-servers", async (c) => {
  requireUser(c);
  return c.json({ iceServers: await iceServers(c.env) });
});

/** Starts a call: the offer is complete (all ICE candidates gathered) so the callee can answer at any time. */
messageRoutes.post("/conversations/:id/calls", async (c) => {
  const { conv, user, otherId } = await loadConversation(c, c.req.param("id"));
  if (!(await conversationOpen(c.var.db, conv))) throw new ApiError(409, "conversation_closed");
  const input = await parseBody(c, z.object({ video: z.boolean(), offer: z.string().min(10).max(20000) }));
  const recent = await c.var.db.execute(sql`SELECT count(*)::int AS n FROM calls WHERE caller_id = ${user.id} AND created_at > now() - interval '1 minute'`);
  if (Number((recent[0] as { n: number }).n) >= 6) throw new ApiError(429, "too_many_calls");
  // A previous unanswered call from this caller is closed first.
  const stale = await c.var.db.execute(sql`UPDATE calls SET status = 'missed', ended_at = now()
    WHERE caller_id = ${user.id} AND status = 'ringing' RETURNING id, conversation_id AS "conversationId", caller_id AS "callerId", callee_id AS "calleeId", video, status`);
  for (const s of stale as unknown as CallRow[]) await logCall(c, s, "missed", null);

  const rows = await c.var.db.execute(sql`INSERT INTO calls (conversation_id, caller_id, callee_id, video, offer)
    VALUES (${conv.id}, ${user.id}, ${otherId}, ${input.video}, ${input.offer}) RETURNING id, status, video, created_at AS "createdAt"`);
  const call = rows[0] as { id: string };
  const callerName = conv.clientId === user.id ? `${user.firstName} ${user.lastName}` : conv.proName;
  const [reached, pushed] = await Promise.all([
    pushToUser(c.env, otherId, {
      type: "call.ring",
      call: { id: call.id, conversationId: conv.id, video: input.video, callerName },
    }),
    pushCall(c, { id: call.id, conversationId: conv.id, calleeId: otherId, video: input.video }, "call", callerName),
  ]);
  return c.json({ call: rows[0], reached: reached > 0 || pushed > 0 }, 201);
});

messageRoutes.get("/calls/:id", async (c) => {
  const { call, user } = await loadCall(c, c.req.param("id"));
  let status = call.status;
  if (status === "ringing" && Date.now() - new Date(call.createdAt).getTime() > RING_SECONDS * 1000) status = "missed";
  return c.json({
    call: {
      id: call.id,
      conversationId: call.conversationId,
      video: call.video,
      status,
      mine: call.callerId === user.id,
      offer: call.calleeId === user.id && status === "ringing" ? call.offer : null,
      answer: call.callerId === user.id ? call.answer : null,
      answeredAt: call.answeredAt,
    },
  });
});

messageRoutes.post("/calls/:id/answer", async (c) => {
  const { call, user } = await loadCall(c, c.req.param("id"));
  if (call.calleeId !== user.id) throw new ApiError(403, "forbidden");
  const { answer } = await parseBody(c, z.object({ answer: z.string().min(10).max(20000) }));
  const rows = await c.var.db.execute(sql`UPDATE calls SET status = 'active', answer = ${answer}, answered_at = now()
    WHERE id = ${call.id} AND status = 'ringing' AND created_at > now() - make_interval(secs => ${RING_SECONDS + 15}) RETURNING id`);
  if (!rows.length) throw new ApiError(409, "call_not_ringing");
  await pushToUser(c.env, call.callerId, { type: "call.answer", callId: call.id, answer });
  // Other devices of the callee stop ringing.
  c.executionCtx.waitUntil(pushToUser(c.env, call.calleeId, { type: "call.taken", callId: call.id }));
  await pushCall(c, call, "call.close", "");
  return c.json({ ok: true });
});

/** Late ICE candidates (trickle), relayed as is to the other side. */
messageRoutes.post("/calls/:id/ice", async (c) => {
  const { call, otherId } = await loadCall(c, c.req.param("id"));
  if (call.status !== "active" && call.status !== "ringing") return c.json({ ok: false });
  const { candidates } = await parseBody(c, z.object({
    candidates: z.array(z.object({
      candidate: z.string().max(1000),
      sdpMid: z.string().max(64).nullable().optional(),
      sdpMLineIndex: z.number().int().min(0).max(64).nullable().optional(),
    })).min(1).max(30),
  }));
  await pushToUser(c.env, otherId, { type: "call.ice", callId: call.id, candidates });
  return c.json({ ok: true });
});

/** Hangs up, declines or cancels. The outcome is written once in the conversation. */
messageRoutes.post("/calls/:id/end", async (c) => {
  const { call, user, otherId } = await loadCall(c, c.req.param("id"));
  let status: string;
  if (call.status === "active") status = "ended";
  else if (call.status === "ringing") status = call.calleeId === user.id ? "declined" : "missed";
  else return c.json({ ok: true, status: call.status });
  const rows = await c.var.db.execute(sql`UPDATE calls SET status = ${status}, ended_at = now()
    WHERE id = ${call.id} AND status = ${call.status}
    RETURNING EXTRACT(EPOCH FROM (ended_at - answered_at))::int AS duration`);
  if (!rows.length) return c.json({ ok: true });
  const duration = (rows[0] as { duration: number | null }).duration;
  await pushToUser(c.env, otherId, { type: "call.end", callId: call.id, status });
  c.executionCtx.waitUntil(pushToUser(c.env, user.id, { type: "call.end", callId: call.id, status }));
  await logCall(c, call, status, status === "ended" ? duration : null);
  // The ringing notification on the callee's devices becomes "missed call", or goes away if declined.
  if (status === "missed") await pushCall(c, call, "call.missed", await callerNameOf(c, call));
  else if (status === "declined") await pushCall(c, call, "call.close", "");
  return c.json({ ok: true, status });
});
