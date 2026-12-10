import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody } from "../lib/http";
import { requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { notify } from "../lib/notify";
import { getObject, putObject } from "../lib/storage";
import { isLessonPair, maskContacts } from "./lessons";

/** Client and professional messaging. One conversation per client and professional pair. */
export const messageRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;

interface ConversationRow {
  id: string;
  clientId: string;
  proId: string;
  proUserId: string;
  proName: string;
  clientName: string;
}

async function loadConversation(c: Ctx, id: string) {
  const user = requireUser(c);
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "conversation_not_found");
  const rows = await c.var.db.execute(sql`
    SELECT cv.id, cv.client_id AS "clientId", cv.pro_id AS "proId", pp.user_id AS "proUserId", pp.display_name AS "proName",
           u.first_name || ' ' || u.last_name AS "clientName"
    FROM conversations cv JOIN pro_profiles pp ON pp.id = cv.pro_id JOIN users u ON u.id = cv.client_id
    WHERE cv.id = ${id}`);
  const conv = rows[0] as unknown as ConversationRow | undefined;
  if (!conv || (conv.clientId !== user.id && conv.proUserId !== user.id)) throw new ApiError(404, "conversation_not_found");
  return { conv, user, otherId: conv.clientId === user.id ? conv.proUserId : conv.clientId };
}

/** Opens (or reuses) the conversation between the current user and a professional. */
messageRoutes.post("/conversations", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, z.union([
    z.object({ proSlug: z.string().min(1).max(160) }),
    z.object({ requestId: z.string().uuid() }),
  ]));
  if ("requestId" in input) {
    // Either party of a service request can open the conversation about it.
    const reqs = await c.var.db.execute(sql`SELECT r.client_id AS "clientId", r.pro_id AS "proId", r.id FROM service_requests r
      JOIN pro_profiles pp ON pp.id = r.pro_id WHERE r.id = ${input.requestId} AND (r.client_id = ${user.id} OR pp.user_id = ${user.id})`);
    const req = reqs[0] as { clientId: string; proId: string; id: string } | undefined;
    if (!req) throw new ApiError(404, "request_not_found");
    const rows = await c.var.db.execute(sql`INSERT INTO conversations (client_id, pro_id, request_id) VALUES (${req.clientId}, ${req.proId}, ${req.id})
      ON CONFLICT (client_id, pro_id) DO UPDATE SET request_id = coalesce(conversations.request_id, EXCLUDED.request_id) RETURNING id`);
    return c.json({ conversation: rows[0] });
  }
  const { proSlug } = input;
  const pros = await c.var.db.execute(sql`SELECT pp.id, pp.user_id AS "userId" FROM pro_profiles pp JOIN users u ON u.id = pp.user_id
    WHERE pp.slug = ${proSlug} AND pp.published AND u.status = 'active'`);
  const pro = pros[0] as { id: string; userId: string } | undefined;
  if (!pro) throw new ApiError(404, "pro_not_found");
  if (pro.userId === user.id) throw new ApiError(422, "cannot_message_self");
  const rows = await c.var.db.execute(sql`INSERT INTO conversations (client_id, pro_id) VALUES (${user.id}, ${pro.id})
    ON CONFLICT (client_id, pro_id) DO UPDATE SET client_id = EXCLUDED.client_id RETURNING id`);
  return c.json({ conversation: rows[0] });
});

messageRoutes.get("/conversations", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT cv.id, cv.last_message_at AS "lastMessageAt",
           CASE WHEN cv.client_id = ${user.id} THEN pp.display_name ELSE u.first_name || ' ' || u.last_name END AS "otherName",
           CASE WHEN cv.client_id = ${user.id} THEN 'client' ELSE 'pro' END AS role,
           (SELECT left(coalesce(m.body, ''), 120) FROM messages m WHERE m.conversation_id = cv.id ORDER BY m.created_at DESC LIMIT 1) AS preview,
           (SELECT count(*)::int FROM messages m WHERE m.conversation_id = cv.id AND m.sender_id <> ${user.id} AND m.read_at IS NULL) AS unread
    FROM conversations cv JOIN pro_profiles pp ON pp.id = cv.pro_id JOIN users u ON u.id = cv.client_id
    WHERE (cv.client_id = ${user.id} OR pp.user_id = ${user.id})
      AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = cv.id)
    ORDER BY cv.last_message_at DESC LIMIT 100`);
  return c.json({ conversations: rows });
});

messageRoutes.get("/conversations/unread", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT count(*)::int AS n FROM messages m JOIN conversations cv ON cv.id = m.conversation_id JOIN pro_profiles pp ON pp.id = cv.pro_id
    WHERE (cv.client_id = ${user.id} OR pp.user_id = ${user.id}) AND m.sender_id <> ${user.id} AND m.read_at IS NULL`);
  return c.json({ unread: (rows[0] as { n: number }).n });
});

messageRoutes.get("/conversations/:id", async (c) => {
  const { conv, user } = await loadConversation(c, c.req.param("id"));
  const after = c.req.query("after");
  const afterFilter = after && !Number.isNaN(Date.parse(after)) ? sql`AND m.created_at > ${new Date(after).toISOString()}` : sql``;
  const messages = await c.var.db.execute(sql`
    SELECT m.id, m.body, m.sender_id = ${user.id} AS mine, m.attachment_key IS NOT NULL AS "hasAttachment",
           m.read_at AS "readAt", m.created_at AS "createdAt"
    FROM messages m WHERE m.conversation_id = ${conv.id} ${afterFilter}
    ORDER BY m.created_at DESC LIMIT 200`);
  await c.var.db.execute(sql`UPDATE messages SET read_at = now()
    WHERE conversation_id = ${conv.id} AND sender_id <> ${user.id} AND read_at IS NULL`);
  const role = conv.clientId === user.id ? "client" : "pro";
  const slug = await c.var.db.execute(sql`SELECT slug FROM pro_profiles WHERE id = ${conv.proId}`);
  return c.json({
    conversation: {
      id: conv.id,
      role,
      otherName: role === "client" ? conv.proName : conv.clientName,
      proSlug: (slug[0] as { slug: string }).slug,
    },
    messages: messages.reverse(),
  });
});

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

messageRoutes.post("/conversations/:id/messages", async (c) => {
  const { conv, user, otherId } = await loadConversation(c, c.req.param("id"));
  let body: string | null = null;
  let attachmentKey: string | null = null;
  const type = c.req.header("content-type") ?? "";
  if (type.startsWith("multipart/form-data")) {
    const form = await c.req.formData();
    const file = form.get("file");
    body = String(form.get("body") ?? "").trim().slice(0, 4000) || null;
    if (file && typeof file !== "string") {
      const ext = IMAGE_TYPES[file.type];
      if (!ext) throw new ApiError(422, "file_type_not_allowed");
      if (file.size > 8 * 1024 * 1024) throw new ApiError(422, "file_too_large");
      attachmentKey = `private/messages/${conv.id}/${randomToken(12)}.${ext}`;
      await putObject(c.env, c.var.db, attachmentKey, file);
    }
  } else {
    body = (await parseBody(c, z.object({ body: z.string().trim().min(1).max(4000) }))).body;
  }
  if (!body && !attachmentKey) throw new ApiError(422, "message_empty");
  if (body && (await isLessonPair(c.var.db, conv.clientId, conv.proId))) body = maskContacts(body);

  const recent = await c.var.db.execute(sql`SELECT count(*)::int AS n FROM messages WHERE sender_id = ${user.id} AND created_at > now() - interval '1 minute'`);
  if (Number((recent[0] as { n: number }).n) >= 20) throw new ApiError(429, "too_many_messages");

  const rows = await c.var.db.execute(sql`INSERT INTO messages (conversation_id, sender_id, body, attachment_key)
    VALUES (${conv.id}, ${user.id}, ${body}, ${attachmentKey})
    RETURNING id, body, true AS mine, attachment_key IS NOT NULL AS "hasAttachment", read_at AS "readAt", created_at AS "createdAt"`);
  await c.var.db.execute(sql`UPDATE conversations SET last_message_at = now() WHERE id = ${conv.id}`);

  // One unread notification per conversation is enough.
  const link = `/messages/${conv.id}`;
  const pending = await c.var.db.execute(sql`SELECT 1 FROM notifications WHERE user_id = ${otherId} AND link = ${link} AND read_at IS NULL`);
  if (!pending.length) {
    const from = conv.clientId === user.id ? `${user.firstName} ${user.lastName}` : conv.proName;
    await notify(c.var.db, otherId, "message.new", { fr: `Nouveau message de ${from}`, en: `New message from ${from}` },
      body ? { fr: body.slice(0, 140), en: body.slice(0, 140) } : null, link);
  }
  return c.json({ message: rows[0] }, 201);
});

messageRoutes.get("/messages/:id/attachment", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "message_not_found");
  const rows = await c.var.db.execute(sql`
    SELECT m.attachment_key AS key FROM messages m JOIN conversations cv ON cv.id = m.conversation_id JOIN pro_profiles pp ON pp.id = cv.pro_id
    WHERE m.id = ${id} AND (cv.client_id = ${user.id} OR pp.user_id = ${user.id})`);
  const key = (rows[0] as { key: string | null } | undefined)?.key;
  if (!key) throw new ApiError(404, "message_not_found");
  const object = await getObject(c.env, c.var.db, key);
  if (!object) throw new ApiError(404, "file_missing");
  return new Response(object.body, { headers: { "Content-Type": object.contentType, "Cache-Control": "private, max-age=3600" } });
});
