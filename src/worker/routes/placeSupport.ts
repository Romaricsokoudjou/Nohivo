import { Hono, type Context } from "hono";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv, Env } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { getObject, putObject } from "../lib/storage";
import { audit } from "../lib/audit";
import { adminsWith, bookingRef, tell } from "../lib/place";

/**
 * NOHIVO PLACE: complaints and reports, public reviews and the follow-up of each stay.
 *
 * - The client reports a problem from the stay (category, 1 to 5 stars, a quick answer, a comment, photos). The priority
 *   follows the answer: safety and urgent help are urgent or critical and alert NOHIVO's support team at once; an urgent or
 *   critical report open on a stay holds the owner's payout until NOHIVO closes it.
 * - The owner answers the reports about the establishment but can never change or delete them. NOHIVO keeps every message.
 * - Reviews are public and tied to a stay that really happened (one per booking). The owner can answer once.
 * - Follow-up: questions sent at chosen moments of the stay (after arrival, first day, middle, before and after departure),
 *   at most one message at a time. With "essential only", the client keeps the safety question and the booking notices.
 */
export const myPlaceSupportRoutes = new Hono<AppEnv>();
export const ownerPlaceSupportRoutes = new Hono<AppEnv>();
export const adminPlaceSupportRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;
const uuid = z.string().uuid();
const PHOTO_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export const REPORT_CATEGORIES = ["welcome", "cleanliness", "comfort", "safety", "prices", "equipment", "photos", "staff", "overall", "fake_listing", "not_existing", "fraud", "other"] as const;
export const QUICK_ANSWERS = ["all_good", "matches_photos", "friendly_staff", "not_clean", "not_as_described", "safety_problem", "equipment_broken", "conditions_not_respected", "urgent_help"] as const;
const PRIORITIES = ["normal", "important", "urgent", "critical"] as const;
type Priority = (typeof PRIORITIES)[number];

const CATEGORY_TEXT: Record<string, { fr: string; en: string }> = {
  welcome: { fr: "Qualité de l'accueil", en: "Welcome" }, cleanliness: { fr: "Propreté", en: "Cleanliness" }, comfort: { fr: "Confort", en: "Comfort" },
  safety: { fr: "Sécurité", en: "Safety" }, prices: { fr: "Respect des tarifs", en: "Prices" }, equipment: { fr: "Équipements", en: "Equipment" },
  photos: { fr: "Conformité des photos", en: "Photos" }, staff: { fr: "Comportement du personnel", en: "Staff" }, overall: { fr: "Qualité du séjour", en: "Stay" },
  fake_listing: { fr: "Fausse annonce", en: "Fake listing" }, not_existing: { fr: "Établissement inexistant", en: "Property does not exist" },
  fraud: { fr: "Pratique frauduleuse", en: "Fraud" }, other: { fr: "Autre", en: "Other" },
};
const PRIORITY_TEXT: Record<Priority, { fr: string; en: string }> = {
  normal: { fr: "normal", en: "normal" }, important: { fr: "important", en: "important" }, urgent: { fr: "URGENT", en: "URGENT" },
  critical: { fr: "CRITIQUE · sécurité des personnes", en: "CRITICAL · people's safety" },
};

/** Priority from what the client chose: a safety problem or a call for urgent help is never "normal". */
export function priorityOf(category: string, quick: string | null | undefined, rating: number | null | undefined, asked?: Priority): Priority {
  let p: Priority = asked ?? "normal";
  const up = (x: Priority) => { if (PRIORITIES.indexOf(x) > PRIORITIES.indexOf(p)) p = x; };
  if (quick === "urgent_help") up("critical");
  if (quick === "safety_problem") up(category === "safety" ? "critical" : "urgent");
  if (category === "safety") up("urgent");
  if (["fraud", "not_existing", "fake_listing"].includes(category)) up("important");
  if (quick && ["not_clean", "not_as_described", "equipment_broken", "conditions_not_respected"].includes(quick)) up("important");
  if (rating != null && rating <= 2) up("important");
  return p;
}

interface NewReport {
  kind: "stay" | "listing"; bookingId?: string | null; establishmentId: string; ownerId: string; clientId: string; category: string; rating?: number | null;
  quickAnswer?: string | null; comment?: string | null; priority: Priority; source: "client" | "followup"; reference: string; establishmentName: string;
}

/** Records a report and tells the people who must know: NOHIVO's support (at once and loudly when urgent) and, for a stay, the owner. */
export async function openReport(env: Env, db: Database, r: NewReport, photos: File[] = []) {
  const [row] = (await db.execute(sql`INSERT INTO lodging_reports (kind, booking_id, establishment_id, client_id, category, rating, quick_answer, comment, priority, source)
    VALUES (${r.kind}, ${r.bookingId ?? null}, ${r.establishmentId}, ${r.clientId}, ${r.category}, ${r.rating ?? null}, ${r.quickAnswer ?? null}, ${r.comment ?? null},
      ${r.priority}, ${r.source}) RETURNING id, number`)) as unknown as { id: string; number: string }[];
  if (r.comment) await db.execute(sql`INSERT INTO lodging_report_messages (report_id, author_role, author_id, body) VALUES (${row.id}, 'client', ${r.clientId}, ${r.comment})`);
  for (const f of photos.slice(0, 4)) {
    const key = `private/place-reports/${row.id}/${randomToken(16)}.${PHOTO_TYPES[f.type]}`;
    await putObject(env, db, key, f);
    await db.execute(sql`INSERT INTO lodging_report_photos (report_id, object_key, content_type) VALUES (${row.id}, ${key}, ${f.type})`);
  }
  const cat = CATEGORY_TEXT[r.category] ?? CATEGORY_TEXT.other;
  const pr = PRIORITY_TEXT[r.priority];
  const loud = r.priority === "urgent" || r.priority === "critical";
  for (const a of await adminsWith(db, "place.support")) {
    await tell(env, db, a.id, `place.admin.report_${r.priority}`, { fr: `NOHIVO PLACE · signalement ${pr.fr} ${row.number}`, en: `NOHIVO PLACE · ${pr.en} report ${row.number}` },
      { fr: `${r.establishmentName} · ${cat.fr} · ${r.reference}`, en: `${r.establishmentName} · ${cat.en} · ${r.reference}` }, `/admin/place/signalements/${row.id}`,
      { email: loud, urgent: loud });
  }
  if (r.kind === "stay") {
    await tell(env, db, r.ownerId, "place.owner.report", { fr: `Nouvelle réclamation ${row.number}`, en: `New complaint ${row.number}` },
      { fr: `${cat.fr} · ${r.reference}`, en: `${cat.en} · ${r.reference}` }, `/place/reclamations/${row.id}`, { urgent: loud });
  }
  return row;
}

/** Reads a report sent as multipart (with photos) or JSON. */
async function readReport(c: Ctx) {
  const schema = z.object({
    bookingId: uuid.optional(), establishmentCode: z.string().trim().max(12).optional(),
    category: z.enum(REPORT_CATEGORIES), rating: z.coerce.number().int().min(1).max(5).optional().nullable(),
    quickAnswer: z.enum(QUICK_ANSWERS).optional().nullable(), comment: z.string().trim().max(4000).optional().nullable(),
    priority: z.enum(PRIORITIES).optional(),
  });
  const type = c.req.header("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const form = await c.req.formData().catch(() => null);
    if (!form) throw new ApiError(400, "invalid_body");
    const raw: Record<string, unknown> = {};
    for (const k of ["bookingId", "establishmentCode", "category", "rating", "quickAnswer", "comment", "priority"]) { const v = form.get(k); if (typeof v === "string" && v !== "") raw[k] = v; }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw new ApiError(422, "validation_failed");
    const photos: File[] = [];
    for (const f of form.getAll("photos")) {
      if (typeof f === "string" || f.size === 0) continue;
      if (!PHOTO_TYPES[f.type]) throw new ApiError(422, "image_type_not_allowed");
      if (f.size > 8 * 1024 * 1024) throw new ApiError(422, "file_too_large");
      photos.push(f);
    }
    return { ...parsed.data, photos };
  }
  return { ...(await parseBody(c, schema)), photos: [] as File[] };
}

/* ------------------------------------------------------------------ */
/* Client                                                              */
/* ------------------------------------------------------------------ */

myPlaceSupportRoutes.post("/reports", async (c) => {
  const user = requireUser(c);
  const input = await readReport(c);
  const db = c.var.db;
  let target: { id: string; bookingId: string | null; ownerId: string; name: string; reference: string; kind: "stay" | "listing" };
  if (input.bookingId) {
    const [b] = (await db.execute(sql`SELECT b.id, b.number, b.status, e.id AS "establishmentId", e.owner_id AS "ownerId", e.trade_name AS name
      FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id WHERE b.id = ${input.bookingId} AND b.client_id = ${user.id}`)) as unknown as
      { id: string; number: string; status: string; establishmentId: string; ownerId: string; name: string }[];
    if (!b) throw new ApiError(404, "place_booking_not_found");
    target = { id: b.establishmentId, bookingId: b.id, ownerId: b.ownerId, name: b.name, reference: bookingRef(b.number), kind: "stay" };
  } else if (input.establishmentCode) {
    const [e] = (await db.execute(sql`SELECT id, owner_id AS "ownerId", trade_name AS name, code FROM lodging_establishments WHERE code = ${input.establishmentCode.toUpperCase()}`)) as unknown as
      { id: string; ownerId: string; name: string; code: string }[];
    if (!e) throw new ApiError(404, "place_not_found");
    target = { id: e.id, bookingId: null, ownerId: e.ownerId, name: e.name, reference: e.code, kind: "listing" };
  } else throw new ApiError(422, "validation_failed");
  const recent = await db.execute(sql`SELECT 1 FROM lodging_reports WHERE client_id = ${user.id} AND created_at > now() - interval '1 minute'`);
  if (recent.length) throw new ApiError(429, "too_many_requests");
  const priority = priorityOf(input.category, input.quickAnswer, input.rating, input.priority);
  const row = await openReport(c.env, db, { kind: target.kind, bookingId: target.bookingId, establishmentId: target.id, ownerId: target.ownerId, clientId: user.id,
    category: input.category, rating: input.rating, quickAnswer: input.quickAnswer, comment: input.comment, priority, source: "client", reference: target.reference,
    establishmentName: target.name }, input.photos);
  return c.json({ id: row.id, number: row.number, priority }, 201);
});

const reportSelect = sql`r.id, r.number, r.kind, r.category, r.rating, r.quick_answer AS "quickAnswer", r.comment, r.priority, r.status, r.source, r.resolution,
  r.created_at AS "createdAt", r.updated_at AS "updatedAt", r.closed_at AS "closedAt", r.booking_id AS "bookingId", e.id AS "establishmentId",
  e.trade_name AS "establishmentName", b.number AS "bookingNumber"`;

async function reportDetail(db: Database, id: string, opts: { internal: boolean }) {
  const [r] = (await db.execute(sql`SELECT ${reportSelect}, u.first_name || ' ' || u.last_name AS "clientName", u.member_id AS "clientMemberId"
    FROM lodging_reports r JOIN lodging_establishments e ON e.id = r.establishment_id LEFT JOIN lodging_bookings b ON b.id = r.booking_id
    JOIN users u ON u.id = r.client_id WHERE r.id = ${id}`)) as unknown as (Record<string, unknown> & { bookingNumber: string | null })[];
  if (!r) throw new ApiError(404, "not_found");
  const [messages, photos] = await Promise.all([
    db.execute(sql`SELECT m.id, m.author_role AS role, m.body, m.internal, m.created_at AS "createdAt", trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS "authorName"
      FROM lodging_report_messages m LEFT JOIN users u ON u.id = m.author_id WHERE m.report_id = ${id} ${opts.internal ? sql`` : sql`AND NOT m.internal`} ORDER BY m.created_at`),
    db.execute(sql`SELECT id FROM lodging_report_photos WHERE report_id = ${id} ORDER BY created_at`),
  ]);
  return { report: { ...r, bookingReference: r.bookingNumber ? bookingRef(r.bookingNumber) : null }, messages, photos };
}

myPlaceSupportRoutes.get("/reports", async (c) => {
  const user = requireUser(c);
  const q = parseQuery(c, z.object({ bookingId: uuid.optional() }));
  const rows = await c.var.db.execute(sql`SELECT ${reportSelect} FROM lodging_reports r JOIN lodging_establishments e ON e.id = r.establishment_id
    LEFT JOIN lodging_bookings b ON b.id = r.booking_id WHERE r.client_id = ${user.id} ${q.bookingId ? sql`AND r.booking_id = ${q.bookingId}` : sql``}
    ORDER BY r.created_at DESC LIMIT 100`);
  return c.json({ reports: rows });
});

myPlaceSupportRoutes.get("/reports/:id", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found");
  const own = await c.var.db.execute(sql`SELECT 1 FROM lodging_reports WHERE id = ${id} AND client_id = ${user.id}`);
  if (!own.length) throw new ApiError(404, "not_found");
  return c.json(await reportDetail(c.var.db, id, { internal: false }));
});

async function addMessage(c: Ctx, reportId: string, role: "client" | "owner" | "admin", body: string, internal = false) {
  const db = c.var.db;
  const [r] = (await db.execute(sql`SELECT r.status, r.number, r.client_id AS "clientId", r.kind, e.owner_id AS "ownerId" FROM lodging_reports r
    JOIN lodging_establishments e ON e.id = r.establishment_id WHERE r.id = ${reportId}`)) as unknown as { status: string; number: string; clientId: string; kind: string; ownerId: string }[];
  if (!r) throw new ApiError(404, "not_found");
  if (r.status === "closed" && role !== "admin") throw new ApiError(409, "place_report_closed");
  await db.execute(sql`INSERT INTO lodging_report_messages (report_id, author_role, author_id, body, internal) VALUES (${reportId}, ${role}, ${c.var.user!.id}, ${body}, ${internal})`);
  await db.execute(sql`UPDATE lodging_reports SET updated_at = now(), status = CASE WHEN status = 'open' AND ${role} <> 'client' THEN 'in_progress' ELSE status END WHERE id = ${reportId}`);
  if (internal) return;
  const env = c.env;
  if (role !== "client") await tell(env, db, r.clientId, "place.report.reply", { fr: `Réponse à votre signalement ${r.number}`, en: `Reply to your report ${r.number}` },
    { fr: body.slice(0, 140), en: body.slice(0, 140) }, `/hebergement/signalements/${reportId}`);
  if (role !== "owner" && r.kind === "stay") await tell(env, db, r.ownerId, "place.owner.report_message", { fr: `Nouveau message · réclamation ${r.number}`, en: `New message · complaint ${r.number}` },
    null, `/place/reclamations/${reportId}`);
  if (role !== "admin") for (const a of await adminsWith(db, "place.support")) {
    await tell(env, db, a.id, "place.admin.report_message", { fr: `NOHIVO PLACE · message sur ${r.number}`, en: `NOHIVO PLACE · message on ${r.number}` }, null, `/admin/place/signalements/${reportId}`);
  }
}

myPlaceSupportRoutes.post("/reports/:id/messages", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found");
  const { body } = await parseBody(c, z.object({ body: z.string().trim().min(2).max(4000) }));
  const own = await c.var.db.execute(sql`SELECT 1 FROM lodging_reports WHERE id = ${id} AND client_id = ${user.id}`);
  if (!own.length) throw new ApiError(404, "not_found");
  await addMessage(c, id, "client", body);
  return c.json({ ok: true }, 201);
});

/** Photos of a report: the client who sent it, the owner of a stay report, and NOHIVO's support. */
async function streamPhoto(c: Ctx, access: SQL) {
  const [p] = (await c.var.db.execute(sql`SELECT ph.object_key AS key FROM lodging_report_photos ph JOIN lodging_reports r ON r.id = ph.report_id
    JOIN lodging_establishments e ON e.id = r.establishment_id WHERE ph.id = ${c.req.param("photoId")} AND r.id = ${c.req.param("id")} AND ${access}`)) as unknown as { key: string }[];
  if (!p) throw new ApiError(404, "not_found");
  const object = await getObject(c.env, c.var.db, p.key);
  if (!object) throw new ApiError(404, "not_found");
  return new Response(object.body, { headers: { "Content-Type": object.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
myPlaceSupportRoutes.get("/reports/:id/photos/:photoId", (c) => streamPhoto(c, sql`r.client_id = ${requireUser(c).id}`));

/** A public review, once the stay has really started (never on a cancelled stay or a no-show). One per booking. */
myPlaceSupportRoutes.post("/reviews", async (c) => {
  const user = requireUser(c);
  const p = await parseBody(c, z.object({
    bookingId: uuid, rating: z.number().int().min(1).max(5),
    scores: z.partialRecord(z.enum(["welcome", "cleanliness", "comfort", "safety", "prices", "equipment", "photos", "staff"]), z.number().int().min(1).max(5)).optional(),
    comment: z.string().trim().max(3000).optional().nullable(),
  }));
  const db = c.var.db;
  const [b] = (await db.execute(sql`SELECT b.id, b.establishment_id AS "establishmentId", e.owner_id AS "ownerId", b.number FROM lodging_bookings b
    JOIN lodging_establishments e ON e.id = b.establishment_id
    WHERE b.id = ${p.bookingId} AND b.client_id = ${user.id} AND b.status IN ('checked_in', 'completed', 'confirmed') AND b.checkin_at <= now()`)) as unknown as
    { id: string; establishmentId: string; ownerId: string; number: string }[];
  if (!b) throw new ApiError(409, "place_review_not_allowed");
  try {
    await db.execute(sql`INSERT INTO lodging_reviews (booking_id, establishment_id, client_id, rating, scores, comment)
      VALUES (${b.id}, ${b.establishmentId}, ${user.id}, ${p.rating}, ${JSON.stringify(p.scores ?? {})}::jsonb, ${p.comment ?? null})`);
  } catch {
    throw new ApiError(409, "place_review_exists");
  }
  await db.execute(sql`UPDATE lodging_followups SET answer = 'done', answered_at = now() WHERE booking_id = ${b.id} AND step = 'review' AND answer IS NULL`);
  await tell(c.env, db, b.ownerId, "place.owner.review", { fr: `Nouvel avis : ${p.rating}/5`, en: `New review: ${p.rating}/5` }, { fr: bookingRef(b.number), en: bookingRef(b.number) }, "/place/reclamations?vue=avis");
  return c.json({ ok: true }, 201);
});

/* Follow-up questions of the stay */

export const FOLLOWUP_ANSWERS: Record<string, string[]> = {
  welcome: ["great", "ok", "problem"],
  reception: ["great", "ok", "bad"],
  room: ["yes", "partly", "no"],
  safety: ["fine", "concerns", "help"],
  cleanliness: ["excellent", "good", "average", "poor"],
  equipment: ["yes", "no"],
  overall: ["yes", "no"],
  assistance: ["no", "yes"],
  discover: ["yes", "no"],
  departure: ["no", "yes"],
};
/** Answers that open a report by themselves: [category, priority]. */
const ALERTS: Record<string, [string, Priority]> = {
  "welcome:problem": ["overall", "important"], "reception:bad": ["welcome", "important"], "room:no": ["photos", "important"],
  "safety:concerns": ["safety", "urgent"], "safety:help": ["safety", "critical"], "cleanliness:poor": ["cleanliness", "important"],
  "equipment:no": ["equipment", "important"], "overall:no": ["overall", "important"], "assistance:yes": ["other", "urgent"], "departure:yes": ["other", "normal"],
};

myPlaceSupportRoutes.get("/followups", async (c) => {
  const user = requireUser(c);
  const q = parseQuery(c, z.object({ bookingId: uuid }));
  const rows = await c.var.db.execute(sql`SELECT f.id, f.step, f.sent_at AS "sentAt", f.answer, f.answered_at AS "answeredAt" FROM lodging_followups f
    JOIN lodging_bookings b ON b.id = f.booking_id WHERE f.booking_id = ${q.bookingId} AND b.client_id = ${user.id} ORDER BY f.sent_at`);
  return c.json({ followups: rows });
});

myPlaceSupportRoutes.post("/followups/:id", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found");
  const p = await parseBody(c, z.object({ answer: z.string().max(20), comment: z.string().trim().max(2000).optional() }));
  const db = c.var.db;
  const [f] = (await db.execute(sql`SELECT f.id, f.step, f.answer, b.id AS "bookingId", b.number, e.id AS "establishmentId", e.owner_id AS "ownerId", e.trade_name AS name
    FROM lodging_followups f JOIN lodging_bookings b ON b.id = f.booking_id JOIN lodging_establishments e ON e.id = b.establishment_id
    WHERE f.id = ${id} AND b.client_id = ${user.id}`)) as unknown as { id: string; step: string; answer: string | null; bookingId: string; number: string; establishmentId: string; ownerId: string; name: string }[];
  if (!f) throw new ApiError(404, "not_found");
  if (!FOLLOWUP_ANSWERS[f.step]?.includes(p.answer)) throw new ApiError(422, "validation_failed");
  if (f.answer) throw new ApiError(409, "place_followup_answered");
  await db.execute(sql`UPDATE lodging_followups SET answer = ${p.answer}, comment = ${p.comment ?? null}, answered_at = now() WHERE id = ${id}`);
  const alert = ALERTS[`${f.step}:${p.answer}`];
  let report: { id: string; number: string } | null = null;
  if (alert) {
    report = await openReport(c.env, db, { kind: "stay", bookingId: f.bookingId, establishmentId: f.establishmentId, ownerId: f.ownerId, clientId: user.id,
      category: alert[0], quickAnswer: alert[0] === "safety" ? (p.answer === "help" ? "urgent_help" : "safety_problem") : p.answer === "yes" && f.step === "assistance" ? "urgent_help" : null,
      comment: p.comment ?? null, priority: alert[1], source: "followup", reference: bookingRef(f.number), establishmentName: f.name });
  }
  return c.json({ ok: true, report });
});

myPlaceSupportRoutes.get("/preferences", async (c) => {
  const user = requireUser(c);
  const [row] = (await c.var.db.execute(sql`SELECT followups FROM lodging_preferences WHERE user_id = ${user.id}`)) as unknown as { followups: string }[];
  return c.json({ followups: row?.followups ?? "all" });
});

myPlaceSupportRoutes.put("/preferences", async (c) => {
  const user = requireUser(c);
  const { followups } = await parseBody(c, z.object({ followups: z.enum(["all", "essential"]) }));
  await c.var.db.execute(sql`INSERT INTO lodging_preferences (user_id, followups) VALUES (${user.id}, ${followups})
    ON CONFLICT (user_id) DO UPDATE SET followups = EXCLUDED.followups, updated_at = now()`);
  return c.json({ ok: true });
});

/**
 * Every 10 minutes: the next follow-up question of each stay in progress, at most one message per stay and run.
 * Groups: welcome (3 h after the check-in time), first day (20 h: welcome, room, safety), middle of a stay of 3 nights or more
 * (cleanliness, equipment, overall, help, nearby services), before departure (18 h before), after departure (3 h after: review).
 */
const GROUPS: { key: string; steps: string[]; essential: boolean; due: SQL; title: { fr: string; en: string }; body: { fr: string; en: string } }[] = [
  { key: "welcome", steps: ["welcome"], essential: false, due: sql`b.checkin_at + interval '3 hours'`,
    title: { fr: "Bienvenue chez NOHIVO PLACE !", en: "Welcome to NOHIVO PLACE!" },
    body: { fr: "Nous espérons que votre installation s'est bien passée. Comment trouvez-vous votre logement ?", en: "We hope you settled in well. How do you find your room?" } },
  { key: "day1", steps: ["reception", "room", "safety"], essential: true, due: sql`b.checkin_at + interval '20 hours'`,
    title: { fr: "Comment se passe votre séjour ?", en: "How is your stay going?" },
    body: { fr: "Accueil, chambre, sécurité : trois questions rapides.", en: "Welcome, room, safety: three quick questions." } },
  { key: "mid", steps: ["cleanliness", "equipment", "overall", "assistance", "discover"], essential: false,
    due: sql`b.checkin_at + (b.checkout_at - b.checkin_at) / 2`,
    title: { fr: "Votre séjour se déroule-t-il comme prévu ?", en: "Is your stay going as planned?" },
    body: { fr: "Propreté, équipements, besoin d'aide : dites-le-nous.", en: "Cleanliness, equipment, any help needed: tell us." } },
  { key: "departure", steps: ["departure"], essential: false, due: sql`b.checkout_at - interval '18 hours'`,
    title: { fr: "Votre séjour arrive bientôt à son terme", en: "Your stay ends soon" },
    body: { fr: "Avez-vous besoin d'aide pour organiser votre départ ?", en: "Do you need help to organise your departure?" } },
  { key: "after", steps: ["review"], essential: false, due: sql`b.checkout_at + interval '3 hours'`,
    title: { fr: "Merci d'avoir choisi NOHIVO PLACE", en: "Thank you for choosing NOHIVO PLACE" },
    body: { fr: "Votre avis nous aide à améliorer la qualité des hébergements.", en: "Your review helps us improve the stays we offer." } },
];

export async function sendPlaceFollowups(env: Env, db: Database) {
  let sent = 0;
  for (const g of GROUPS) {
    const midOnly = g.key === "mid" ? sql`AND b.nights >= 3` : sql``;
    const due = (await db.execute(sql`SELECT b.id, b.client_id AS "clientId" FROM lodging_bookings b
      LEFT JOIN lodging_preferences pf ON pf.user_id = b.client_id
      WHERE ${g.due} <= now() AND ${g.due} > now() - interval '12 hours' ${midOnly}
        AND ${g.key === "after" ? sql`b.status IN ('completed', 'checked_in', 'confirmed')` : sql`b.status IN ('confirmed', 'checked_in')`}
        ${g.essential ? sql`` : sql`AND coalesce(pf.followups, 'all') = 'all'`}
        AND NOT EXISTS (SELECT 1 FROM lodging_followups f WHERE f.booking_id = b.id AND f.step = ${g.steps[0]})
        AND NOT EXISTS (SELECT 1 FROM lodging_followups f WHERE f.booking_id = b.id AND f.sent_at > now() - interval '6 hours')
      LIMIT 100`)) as unknown as { id: string; clientId: string }[];
    for (const b of due) {
      for (const step of g.steps) {
        await db.execute(sql`INSERT INTO lodging_followups (booking_id, step) VALUES (${b.id}, ${step}) ON CONFLICT (booking_id, step) DO NOTHING`);
      }
      await tell(env, db, b.clientId, `place.followup.${g.key}`, g.title, g.body, `/hebergement/sejours/${b.id}`, { urgent: g.key === "day1" });
      sent++;
    }
  }
  return sent;
}

/* ------------------------------------------------------------------ */
/* Owner                                                               */
/* ------------------------------------------------------------------ */

ownerPlaceSupportRoutes.get("/reports", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT ${reportSelect} FROM lodging_reports r JOIN lodging_establishments e ON e.id = r.establishment_id
    LEFT JOIN lodging_bookings b ON b.id = r.booking_id WHERE e.owner_id = ${user.id} AND r.kind = 'stay' ORDER BY (r.status IN ('open', 'in_progress')) DESC, r.created_at DESC LIMIT 200`);
  return c.json({ reports: rows });
});

async function ownReport(c: Ctx) {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!id || !uuid.safeParse(id).success) throw new ApiError(404, "not_found");
  const own = await c.var.db.execute(sql`SELECT 1 FROM lodging_reports r JOIN lodging_establishments e ON e.id = r.establishment_id
    WHERE r.id = ${id} AND e.owner_id = ${user.id} AND r.kind = 'stay'`);
  if (!own.length) throw new ApiError(404, "not_found");
  return id;
}

ownerPlaceSupportRoutes.get("/reports/:id", async (c) => {
  const id = await ownReport(c);
  const d = await reportDetail(c.var.db, id, { internal: false });
  // The owner sees the guest's first name only.
  (d.report as Record<string, unknown>).clientName = String((d.report as Record<string, unknown>).clientName ?? "").split(" ")[0];
  delete (d.report as Record<string, unknown>).clientMemberId;
  return c.json(d);
});

ownerPlaceSupportRoutes.post("/reports/:id/messages", async (c) => {
  const id = await ownReport(c);
  const { body } = await parseBody(c, z.object({ body: z.string().trim().min(2).max(4000) }));
  await addMessage(c, id, "owner", body);
  return c.json({ ok: true }, 201);
});

ownerPlaceSupportRoutes.get("/reports/:id/photos/:photoId", (c) => streamPhoto(c, sql`e.owner_id = ${requireUser(c).id} AND r.kind = 'stay'`));

ownerPlaceSupportRoutes.get("/reviews", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT r.id, r.rating, r.scores, r.comment, r.owner_reply AS "ownerReply", r.hidden, r.created_at AS "createdAt",
      u.first_name AS "firstName", e.trade_name AS "establishmentName", b.number
    FROM lodging_reviews r JOIN lodging_establishments e ON e.id = r.establishment_id JOIN users u ON u.id = r.client_id JOIN lodging_bookings b ON b.id = r.booking_id
    WHERE e.owner_id = ${user.id} ORDER BY r.created_at DESC LIMIT 200`);
  return c.json({ reviews: rows });
});

ownerPlaceSupportRoutes.post("/reviews/:id/reply", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found");
  const { reply } = await parseBody(c, z.object({ reply: z.string().trim().min(2).max(2000) }));
  const rows = await c.var.db.execute(sql`UPDATE lodging_reviews r SET owner_reply = ${reply}, owner_replied_at = now() FROM lodging_establishments e
    WHERE r.id = ${id} AND e.id = r.establishment_id AND e.owner_id = ${user.id} AND r.owner_reply IS NULL RETURNING r.id`);
  if (!rows.length) throw new ApiError(409, "place_review_replied");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* NOHIVO ADMIN                                                        */
/* ------------------------------------------------------------------ */

adminPlaceSupportRoutes.get("/reports", async (c) => {
  requirePermission(c, "place.read");
  const q = parseQuery(c, z.object({ status: z.enum(["active", "open", "in_progress", "resolved", "closed", "all"]).default("active"),
    priority: z.enum(PRIORITIES).optional(), kind: z.enum(["stay", "listing"]).optional() }));
  const where: SQL[] = [sql`true`];
  if (q.status === "active") where.push(sql`r.status IN ('open', 'in_progress')`);
  else if (q.status !== "all") where.push(sql`r.status = ${q.status}`);
  if (q.priority) where.push(sql`r.priority = ${q.priority}`);
  if (q.kind) where.push(sql`r.kind = ${q.kind}`);
  const rows = await c.var.db.execute(sql`SELECT ${reportSelect}, u.first_name || ' ' || u.last_name AS "clientName",
      (SELECT count(*)::int FROM lodging_report_messages m WHERE m.report_id = r.id) AS messages
    FROM lodging_reports r JOIN lodging_establishments e ON e.id = r.establishment_id LEFT JOIN lodging_bookings b ON b.id = r.booking_id JOIN users u ON u.id = r.client_id
    WHERE ${sql.join(where, sql` AND `)}
    ORDER BY array_position(ARRAY['critical', 'urgent', 'important', 'normal']::text[], r.priority::text), r.created_at DESC LIMIT 300`);
  const [counts] = (await c.var.db.execute(sql`SELECT count(*) FILTER (WHERE priority = 'critical')::int AS critical, count(*) FILTER (WHERE priority = 'urgent')::int AS urgent,
      count(*)::int AS active FROM lodging_reports WHERE status IN ('open', 'in_progress')`)) as unknown as Record<string, number>[];
  return c.json({ reports: rows, counts });
});

adminPlaceSupportRoutes.get("/reports/:id", async (c) => {
  requirePermission(c, "place.read");
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found");
  return c.json(await reportDetail(c.var.db, id, { internal: true }));
});

adminPlaceSupportRoutes.post("/reports/:id/messages", async (c) => {
  requirePermission(c, "place.support");
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found");
  const p = await parseBody(c, z.object({ body: z.string().trim().min(2).max(4000), internal: z.boolean().default(false) }));
  await addMessage(c, id, "admin", p.body, p.internal);
  await audit(c, "place.report.message", "lodging_report", id, { internal: p.internal });
  return c.json({ ok: true }, 201);
});

adminPlaceSupportRoutes.post("/reports/:id", async (c) => {
  const actor = requirePermission(c, "place.support");
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found");
  const p = await parseBody(c, z.object({ status: z.enum(["open", "in_progress", "resolved", "closed"]).optional(), priority: z.enum(PRIORITIES).optional(),
    resolution: z.string().trim().max(2000).optional() }));
  if ((p.status === "resolved" || p.status === "closed") && !p.resolution) throw new ApiError(422, "note_required");
  const db = c.var.db;
  const [r] = (await db.execute(sql`UPDATE lodging_reports SET status = coalesce(${p.status ?? null}, status), priority = coalesce(${p.priority ?? null}, priority),
      resolution = coalesce(${p.resolution ?? null}, resolution), handled_by = ${actor.id}, updated_at = now(),
      closed_at = CASE WHEN ${p.status ?? null}::text IN ('resolved', 'closed') THEN now() ELSE closed_at END
    WHERE id = ${id} RETURNING client_id AS "clientId", number`)) as unknown as { clientId: string; number: string }[];
  if (!r) throw new ApiError(404, "not_found");
  if (p.resolution && p.status) {
    await db.execute(sql`INSERT INTO lodging_report_messages (report_id, author_role, author_id, body) VALUES (${id}, 'admin', ${actor.id}, ${p.resolution})`);
    await tell(c.env, db, r.clientId, "place.report.resolved", { fr: `Signalement ${r.number} traité`, en: `Report ${r.number} handled` },
      { fr: p.resolution.slice(0, 140), en: p.resolution.slice(0, 140) }, `/hebergement/signalements/${id}`);
  }
  await audit(c, "place.report.updated", "lodging_report", id, p);
  return c.json({ ok: true });
});

adminPlaceSupportRoutes.get("/reports/:id/photos/:photoId", (c) => { requirePermission(c, "place.read"); return streamPhoto(c, sql`true`); });

adminPlaceSupportRoutes.get("/reviews", async (c) => {
  requirePermission(c, "place.read");
  const rows = await c.var.db.execute(sql`SELECT r.id, r.rating, r.comment, r.owner_reply AS "ownerReply", r.hidden, r.hidden_reason AS "hiddenReason", r.created_at AS "createdAt",
      u.first_name || ' ' || u.last_name AS "clientName", e.trade_name AS "establishmentName", e.id AS "establishmentId"
    FROM lodging_reviews r JOIN lodging_establishments e ON e.id = r.establishment_id JOIN users u ON u.id = r.client_id ORDER BY r.created_at DESC LIMIT 300`);
  return c.json({ reviews: rows });
});

/** Hides an abusive review (insults, personal data); the reason is kept. Reviews are never edited. */
adminPlaceSupportRoutes.post("/reviews/:id", async (c) => {
  requirePermission(c, "place.support");
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found");
  const p = await parseBody(c, z.object({ hidden: z.boolean(), reason: z.string().trim().max(500).optional() }));
  if (p.hidden && !p.reason) throw new ApiError(422, "note_required");
  await c.var.db.execute(sql`UPDATE lodging_reviews SET hidden = ${p.hidden}, hidden_reason = ${p.hidden ? p.reason ?? null : null} WHERE id = ${id}`);
  await audit(c, p.hidden ? "place.review.hidden" : "place.review.shown", "lodging_review", id, { reason: p.reason });
  return c.json({ ok: true });
});
