import { Hono, type Context } from "hono";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery, slugify } from "../lib/http";
import { requirePermission } from "../lib/session";
import { randomDigits, randomToken, sha256Hex } from "../lib/crypto";
import { hashPassword } from "../lib/password";
import { getObject, putObject } from "../lib/storage";
import { sendMail } from "../lib/mailer";
import { audit } from "../lib/audit";
import { getSetting } from "../lib/money";
import { AMENITIES, LODGING_TYPES, POLICIES, applyRefund, bookingEvent, bookingRef, cancelBooking, loadBooking, releaseBooking, stayState, tell } from "../lib/place";

/**
 * NOHIVO PLACE in NOHIVO ADMIN: establishments and owners' accounts (created free of charge by NOHIVO), checks of the
 * owner's identity and of the establishment, documents, photos, every booking and stay, refunds and the PLACE finances.
 */
export const adminPlaceRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;
const uuid = z.string().uuid();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const DOC_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function idParam(c: Ctx, name = "id") {
  const id = c.req.param(name);
  if (!id || !uuid.safeParse(id).success) throw new ApiError(404, "not_found");
  return id;
}

const establishmentFields = z.object({
  tradeName: z.string().trim().min(2).max(120),
  type: z.enum(LODGING_TYPES),
  stars: z.number().int().min(1).max(5).nullable().optional(),
  countryCode: z.string().length(2).toUpperCase(),
  cityId: uuid,
  district: z.string().trim().max(120).nullable().optional(),
  address: z.string().trim().min(3).max(255),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  phone: z.string().trim().min(6).max(20),
  email: z.string().trim().email().max(254).nullable().optional(),
  description: z.string().trim().max(6000).default(""),
  amenities: z.array(z.enum(AMENITIES)).max(40).default([]),
  checkinFrom: time.default("14:00"),
  checkoutUntil: time.default("11:00"),
  houseRules: z.string().trim().max(3000).nullable().optional(),
  cancellationPolicy: z.enum(POLICIES).default("moderate"),
  commissionBp: z.number().int().min(0).max(5000).optional(),
  onsiteName: z.string().trim().max(120).nullable().optional(),
  onsitePhone: z.string().trim().max(20).nullable().optional(),
  safetyInfo: z.string().trim().max(3000).nullable().optional(),
});

const ownerFields = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  phone: z.string().trim().min(6).max(20).optional(),
  language: z.enum(["fr", "en"]).default("fr"),
});

/**
 * Sends the owner the way into their professional space: their identifier (e-mail) and a code, valid 3 days, to choose
 * their password on the "forgotten password" page. NOHIVO never sees or sets the password.
 */
async function sendAccess(c: Ctx, userId: string, establishmentName: string) {
  const db = c.var.db;
  const [u] = (await db.execute(sql`SELECT email, first_name AS "firstName", language, member_id AS "memberId" FROM users WHERE id = ${userId}`)) as unknown as
    { email: string; firstName: string; language: string; memberId: string | null }[];
  if (!u?.email) throw new ApiError(422, "place_owner_email_missing");
  const code = randomDigits(6);
  await db.execute(sql`INSERT INTO verification_codes (user_id, purpose, target, code_hash, expires_at)
    VALUES (${userId}, 'reset_password', ${u.email}, ${await sha256Hex(`${userId}:reset_password:${code}`)}, now() + interval '72 hours')`);
  const link = `${c.env.APP_URL}/mot-de-passe-oublie?${new URLSearchParams({ email: u.email, code, next: "/place" })}`;
  const en = u.language === "en";
  const sent = await sendMail(c.env, {
    to: u.email,
    subject: en ? "Your NOHIVO PLACE space is ready" : "Votre espace NOHIVO PLACE est prêt",
    text: en
      ? `Hello ${u.firstName},\n\nNOHIVO has set up ${establishmentName} on NOHIVO PLACE, free of charge.\n\nYour identifier: ${u.email}${u.memberId ? ` (${u.memberId})` : ""}\nChoose your password here (valid 3 days): ${link}\nYour code: ${code}\n\nThen open ${c.env.APP_URL}/place to manage your rooms, bookings and earnings.\n\nThe NOHIVO team`
      : `Bonjour ${u.firstName},\n\nNOHIVO a mis en place ${establishmentName} sur NOHIVO PLACE, gratuitement.\n\nVotre identifiant : ${u.email}${u.memberId ? ` (${u.memberId})` : ""}\nChoisissez votre mot de passe ici (valable 3 jours) : ${link}\nVotre code : ${code}\n\nEnsuite, ouvrez ${c.env.APP_URL}/place pour gérer vos chambres, vos réservations et vos revenus.\n\nL'équipe NOHIVO`,
  });
  return { sent, devCode: !sent && c.env.APP_ENV !== "production" ? code : undefined };
}

/** Finds the owner's NOHIVO account by e-mail, or creates it (professional identifier PR, already active: NOHIVO checked the person). */
async function ownerAccount(c: Ctx, o: z.infer<typeof ownerFields>, countryCode: string, cityId: string) {
  const db = c.var.db;
  const [found] = (await db.execute(sql`SELECT id FROM users WHERE lower(email) = ${o.email}`)) as unknown as { id: string }[];
  if (found) return { id: found.id, created: false };
  let phone: string | null = o.phone ?? null;
  if (phone) {
    const used = await db.execute(sql`SELECT 1 FROM users WHERE phone = ${phone}`);
    if (used.length) phone = null;
  }
  // A random password nobody knows: the owner chooses theirs with the code sent by e-mail.
  const passwordHash = await hashPassword(randomToken(24));
  const [u] = (await db.execute(sql`INSERT INTO users (email, phone, password_hash, first_name, last_name, country_code, city_id, language, member_id,
      email_verified_at, activated_at)
    VALUES (${o.email}, ${phone}, ${passwordHash}, ${o.firstName}, ${o.lastName}, ${countryCode}, ${cityId}, ${o.language}, nohivo_next_member_id('PR'), now(), now())
    RETURNING id`)) as unknown as { id: string }[];
  await db.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${u.id}, 'client') ON CONFLICT DO NOTHING`);
  return { id: u.id, created: true };
}

adminPlaceRoutes.get("/meta", async (c) => {
  requirePermission(c, "place.read");
  const db = c.var.db;
  return c.json({ types: LODGING_TYPES, amenities: AMENITIES, policies: POLICIES,
    defaultCommissionBp: Number(await getSetting<number>(db, "place_default_commission_bp", 1500)),
    releaseHours: Number(await getSetting<number>(db, "place_release_hours", 24)) });
});

adminPlaceRoutes.get("/establishments", async (c) => {
  requirePermission(c, "place.read");
  const q = parseQuery(c, z.object({ status: z.enum(["pending", "verified", "refused", "suspended", "review", "all"]).default("all"),
    q: z.string().trim().max(120).optional(), country: z.string().length(2).toUpperCase().optional() }));
  const where: SQL[] = [sql`true`];
  if (q.status === "review") where.push(sql`(e.needs_review OR EXISTS (SELECT 1 FROM lodging_photos ph WHERE ph.establishment_id = e.id AND ph.status = 'pending'))`);
  else if (q.status !== "all") where.push(sql`e.status = ${q.status}`);
  if (q.country) where.push(sql`e.country_code = ${q.country}`);
  if (q.q) where.push(sql`(unaccent(e.trade_name) ILIKE unaccent(${"%" + q.q + "%"}) OR e.code ILIKE ${"%" + q.q + "%"} OR u.email ILIKE ${"%" + q.q + "%"})`);
  const rows = await c.var.db.execute(sql`
    SELECT e.id, e.code, e.trade_name AS name, e.type, e.status, e.needs_review AS "needsReview", e.country_code AS country, ci.name AS city,
      u.first_name || ' ' || u.last_name AS "ownerName", u.member_id AS "ownerMemberId", u.email AS "ownerEmail", e.created_at AS "createdAt",
      (SELECT count(*)::int FROM lodging_photos ph WHERE ph.establishment_id = e.id AND ph.status = 'pending') AS "pendingPhotos",
      (SELECT count(*)::int FROM lodging_units un WHERE un.establishment_id = e.id AND un.active) AS units,
      (SELECT count(*)::int FROM lodging_bookings b WHERE b.establishment_id = e.id) AS bookings
    FROM lodging_establishments e JOIN cities ci ON ci.id = e.city_id JOIN users u ON u.id = e.owner_id
    WHERE ${sql.join(where, sql` AND `)} ORDER BY e.needs_review DESC, e.created_at DESC LIMIT 300`);
  return c.json({ establishments: rows });
});

adminPlaceRoutes.post("/establishments", async (c) => {
  const actor = requirePermission(c, "place.manage");
  const input = await parseBody(c, z.object({ owner: ownerFields, establishment: establishmentFields, sendAccess: z.boolean().default(true) }));
  const e = input.establishment;
  const db = c.var.db;
  const [city] = (await db.execute(sql`SELECT ci.id, co.currency_code AS currency FROM cities ci JOIN countries co ON co.code = ci.country_code
    WHERE ci.id = ${e.cityId} AND ci.country_code = ${e.countryCode}`)) as unknown as { id: string; currency: string }[];
  if (!city) throw new ApiError(422, "city_invalid");
  const owner = await ownerAccount(c, input.owner, e.countryCode, e.cityId);
  const commission = e.commissionBp ?? Number(await getSetting<number>(db, "place_default_commission_bp", 1500));
  const slug = `${slugify(e.tradeName) || "place"}-${randomToken(3)}`;
  const [row] = (await db.execute(sql`INSERT INTO lodging_establishments (owner_id, trade_name, slug, type, stars, country_code, city_id, district, address,
      lat, lng, phone, email, description, amenities, checkin_from, checkout_until, house_rules, cancellation_policy, currency_code, commission_bp,
      onsite_contact_name, onsite_contact_phone, safety_info, created_by)
    VALUES (${owner.id}, ${e.tradeName}, ${slug}, ${e.type}, ${e.stars ?? null}, ${e.countryCode}, ${e.cityId}, ${e.district ?? null}, ${e.address},
      ${e.lat ?? null}, ${e.lng ?? null}, ${e.phone}, ${e.email ?? null}, ${e.description}, ${`{${e.amenities.join(",")}}`}::text[], ${e.checkinFrom}::time,
      ${e.checkoutUntil}::time, ${e.houseRules ?? null}, ${e.cancellationPolicy}, ${city.currency}, ${commission}, ${e.onsiteName ?? null},
      ${e.onsitePhone ?? null}, ${e.safetyInfo ?? null}, ${actor.id})
    RETURNING id, code`)) as unknown as { id: string; code: string }[];
  await audit(c, "place.establishment.created", "lodging_establishment", row.id, { ownerId: owner.id, ownerCreated: owner.created, commissionBp: commission });
  const access = input.sendAccess && owner.created ? await sendAccess(c, owner.id, e.tradeName) : null;
  if (!owner.created) {
    await tell(c.env, db, owner.id, "place.owner.created", { fr: "Votre établissement est sur NOHIVO PLACE", en: "Your property is on NOHIVO PLACE" },
      { fr: e.tradeName, en: e.tradeName }, "/place", { email: true });
  }
  return c.json({ id: row.id, code: row.code, ownerId: owner.id, ownerCreated: owner.created, accessSent: access?.sent ?? false,
    ...(access?.devCode ? { devCode: access.devCode } : {}) }, 201);
});

adminPlaceRoutes.get("/establishments/:id", async (c) => {
  requirePermission(c, "place.read");
  const id = idParam(c);
  const db = c.var.db;
  const [e] = (await db.execute(sql`SELECT e.id, e.code, e.trade_name AS name, e.type, e.stars, e.country_code AS country, e.city_id AS "cityId", ci.name AS city,
      e.district, e.address, e.lat::float8 AS lat, e.lng::float8 AS lng, e.phone, e.email, e.description, e.amenities,
      to_char(e.checkin_from, 'HH24:MI') AS "checkinFrom", to_char(e.checkout_until, 'HH24:MI') AS "checkoutUntil", e.house_rules AS "houseRules",
      e.cancellation_policy AS "cancellationPolicy", e.currency_code AS currency, e.commission_bp AS "commissionBp", e.onsite_contact_name AS "onsiteName",
      e.onsite_contact_phone AS "onsitePhone", e.safety_info AS "safetyInfo", e.status, e.status_note AS "statusNote", e.needs_review AS "needsReview",
      e.verified_at AS "verifiedAt", e.created_at AS "createdAt", e.owner_id AS "ownerId", u.first_name AS "ownerFirstName", u.last_name AS "ownerLastName",
      u.email AS "ownerEmail", u.phone AS "ownerPhone", u.member_id AS "ownerMemberId", u.last_login_at AS "ownerLastLogin"
    FROM lodging_establishments e JOIN cities ci ON ci.id = e.city_id JOIN users u ON u.id = e.owner_id WHERE e.id = ${id}`)) as unknown as Record<string, unknown>[];
  if (!e) throw new ApiError(404, "place_not_found");
  const [documents, stats] = await Promise.all([
    db.execute(sql`SELECT id, kind, file_name AS "fileName", content_type AS "contentType", status, note, created_at AS "createdAt", reviewed_at AS "reviewedAt"
      FROM lodging_documents WHERE establishment_id = ${id} ORDER BY created_at DESC`),
    db.execute(sql`SELECT count(*)::int AS bookings, coalesce(sum(total_minor - refunded_minor), 0)::float8 AS "keptMinor",
        coalesce(sum(commission_minor), 0)::float8 AS "commissionMinor", coalesce(sum(owner_minor) FILTER (WHERE payout_state = 'released'), 0)::float8 AS "paidOwnerMinor",
        coalesce(sum(owner_minor) FILTER (WHERE payout_state = 'held'), 0)::float8 AS "heldOwnerMinor"
      FROM lodging_bookings WHERE establishment_id = ${id}`),
  ]);
  return c.json({ establishment: e, documents, stats: stats[0] });
});

adminPlaceRoutes.patch("/establishments/:id", async (c) => {
  requirePermission(c, "place.manage");
  const id = idParam(c);
  const e = await parseBody(c, establishmentFields.partial());
  const db = c.var.db;
  const sets: SQL[] = [];
  const col = (name: string, v: unknown) => sets.push(sql`${sql.raw(name)} = ${v}`);
  if (e.cityId !== undefined || e.countryCode !== undefined) {
    if (!e.cityId || !e.countryCode) throw new ApiError(422, "city_invalid");
    const [city] = (await db.execute(sql`SELECT co.currency_code AS currency FROM cities ci JOIN countries co ON co.code = ci.country_code
      WHERE ci.id = ${e.cityId} AND ci.country_code = ${e.countryCode}`)) as unknown as { currency: string }[];
    if (!city) throw new ApiError(422, "city_invalid");
    const open = await db.execute(sql`SELECT 1 FROM lodging_bookings WHERE establishment_id = ${id} AND status IN ('confirmed', 'checked_in') LIMIT 1`);
    const [cur] = (await db.execute(sql`SELECT currency_code AS currency FROM lodging_establishments WHERE id = ${id}`)) as unknown as { currency: string }[];
    if (open.length && cur?.currency !== city.currency) throw new ApiError(409, "place_currency_locked");
    col("country_code", e.countryCode); col("city_id", e.cityId); col("currency_code", city.currency);
  }
  if (e.tradeName !== undefined) col("trade_name", e.tradeName);
  if (e.type !== undefined) col("type", e.type);
  if (e.stars !== undefined) col("stars", e.stars);
  if (e.district !== undefined) col("district", e.district);
  if (e.address !== undefined) col("address", e.address);
  if (e.lat !== undefined) col("lat", e.lat);
  if (e.lng !== undefined) col("lng", e.lng);
  if (e.phone !== undefined) col("phone", e.phone);
  if (e.email !== undefined) col("email", e.email);
  if (e.description !== undefined) col("description", e.description);
  if (e.amenities !== undefined) sets.push(sql`amenities = ${`{${e.amenities.join(",")}}`}::text[]`);
  if (e.checkinFrom !== undefined) sets.push(sql`checkin_from = ${e.checkinFrom}::time`);
  if (e.checkoutUntil !== undefined) sets.push(sql`checkout_until = ${e.checkoutUntil}::time`);
  if (e.houseRules !== undefined) col("house_rules", e.houseRules);
  if (e.cancellationPolicy !== undefined) col("cancellation_policy", e.cancellationPolicy);
  if (e.commissionBp !== undefined) col("commission_bp", e.commissionBp);
  if (e.onsiteName !== undefined) col("onsite_contact_name", e.onsiteName);
  if (e.onsitePhone !== undefined) col("onsite_contact_phone", e.onsitePhone);
  if (e.safetyInfo !== undefined) col("safety_info", e.safetyInfo);
  if (!sets.length) return c.json({ ok: true });
  const rows = await db.execute(sql`UPDATE lodging_establishments SET ${sql.join(sets, sql`, `)}, updated_at = now() WHERE id = ${id} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "place_not_found");
  await audit(c, "place.establishment.admin_updated", "lodging_establishment", id, e);
  return c.json({ ok: true });
});

const STATUS_TEXT: Record<string, { fr: string; en: string }> = {
  verified: { fr: "Votre établissement est vérifié et visible sur NOHIVO PLACE", en: "Your property is verified and visible on NOHIVO PLACE" },
  refused: { fr: "Votre établissement n'a pas été validé", en: "Your property was not approved" },
  suspended: { fr: "Votre établissement est suspendu sur NOHIVO PLACE", en: "Your property is suspended on NOHIVO PLACE" },
  pending: { fr: "Votre établissement est en attente de vérification", en: "Your property is waiting for verification" },
};

/** Verify, refuse, suspend or reactivate. Suspending hides the establishment; bookings already paid stay valid. */
adminPlaceRoutes.post("/establishments/:id/status", async (c) => {
  const actor = requirePermission(c, "place.manage");
  const id = idParam(c);
  const p = await parseBody(c, z.object({ status: z.enum(["pending", "verified", "refused", "suspended"]), note: z.string().trim().max(1000).optional() }));
  if ((p.status === "refused" || p.status === "suspended") && !p.note) throw new ApiError(422, "note_required");
  const db = c.var.db;
  if (p.status === "verified") {
    const ready = (await db.execute(sql`SELECT
        (SELECT count(*) FROM lodging_units WHERE establishment_id = ${id} AND active)::int AS units,
        (SELECT count(*) FROM lodging_photos WHERE establishment_id = ${id} AND status = 'approved')::int AS photos`)) as unknown as { units: number; photos: number }[];
    if (!ready[0] || Number(ready[0].units) < 1) throw new ApiError(422, "place_needs_unit");
    if (Number(ready[0].photos) < 1) throw new ApiError(422, "place_needs_photo");
  }
  const [row] = (await db.execute(sql`UPDATE lodging_establishments SET status = ${p.status}, status_note = ${p.note ?? null},
      verified_at = CASE WHEN ${p.status} = 'verified' THEN coalesce(verified_at, now()) ELSE verified_at END,
      verified_by = CASE WHEN ${p.status} = 'verified' THEN ${actor.id}::uuid ELSE verified_by END,
      needs_review = CASE WHEN ${p.status} = 'verified' THEN false ELSE needs_review END, updated_at = now()
    WHERE id = ${id} RETURNING owner_id AS "ownerId", trade_name AS name`)) as unknown as { ownerId: string; name: string }[];
  if (!row) throw new ApiError(404, "place_not_found");
  await audit(c, `place.establishment.${p.status}`, "lodging_establishment", id, { note: p.note });
  await tell(c.env, db, row.ownerId, `place.owner.${p.status}`, STATUS_TEXT[p.status], p.note ? { fr: p.note, en: p.note } : { fr: row.name, en: row.name }, "/place", { email: true });
  return c.json({ ok: true });
});

/** NOHIVO has looked at the owner's latest changes. */
adminPlaceRoutes.post("/establishments/:id/reviewed", async (c) => {
  requirePermission(c, "place.manage");
  const id = idParam(c);
  await c.var.db.execute(sql`UPDATE lodging_establishments SET needs_review = false, updated_at = now() WHERE id = ${id}`);
  await audit(c, "place.establishment.reviewed", "lodging_establishment", id);
  return c.json({ ok: true });
});

adminPlaceRoutes.post("/establishments/:id/photos/:photoId", async (c) => {
  requirePermission(c, "place.manage");
  const id = idParam(c);
  const photoId = idParam(c, "photoId");
  const { status } = await parseBody(c, z.object({ status: z.enum(["approved", "rejected", "pending"]) }));
  const rows = await c.var.db.execute(sql`UPDATE lodging_photos SET status = ${status} WHERE id = ${photoId} AND establishment_id = ${id} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "photo_not_found");
  await audit(c, `place.photo.${status}`, "lodging_photo", photoId);
  return c.json({ ok: true });
});

adminPlaceRoutes.post("/establishments/:id/photos-approve-all", async (c) => {
  requirePermission(c, "place.manage");
  const id = idParam(c);
  await c.var.db.execute(sql`UPDATE lodging_photos SET status = 'approved' WHERE establishment_id = ${id} AND status = 'pending'`);
  await audit(c, "place.photo.approved_all", "lodging_establishment", id);
  return c.json({ ok: true });
});

/** Identity, ownership or management authorisation: private files, kept for NOHIVO only. */
adminPlaceRoutes.post("/establishments/:id/documents", async (c) => {
  const actor = requirePermission(c, "place.manage");
  const id = idParam(c);
  const form = await c.req.formData().catch(() => null);
  const kind = String(form?.get("kind") ?? "");
  if (!["identity", "ownership", "authorization", "business", "safety", "contract", "other"].includes(kind)) throw new ApiError(422, "document_kind_invalid");
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "file_required");
  const ext = DOC_TYPES[file.type];
  if (!ext) throw new ApiError(422, "file_type_not_allowed");
  if (file.size > 15 * 1024 * 1024) throw new ApiError(422, "file_too_large");
  const db = c.var.db;
  const exists = await db.execute(sql`SELECT 1 FROM lodging_establishments WHERE id = ${id}`);
  if (!exists.length) throw new ApiError(404, "place_not_found");
  const key = `private/place/${id}/${randomToken(16)}.${ext}`;
  await putObject(c.env, db, key, file);
  const [row] = (await db.execute(sql`INSERT INTO lodging_documents (establishment_id, kind, object_key, file_name, content_type, uploaded_by)
    VALUES (${id}, ${kind}, ${key}, ${file.name.slice(0, 200)}, ${file.type}, ${actor.id}) RETURNING id`)) as unknown as { id: string }[];
  await audit(c, "place.document.added", "lodging_establishment", id, { kind });
  return c.json({ id: row.id }, 201);
});

adminPlaceRoutes.get("/establishments/:id/documents/:docId/file", async (c) => {
  requirePermission(c, "place.manage");
  const id = idParam(c);
  const docId = idParam(c, "docId");
  const db = c.var.db;
  const [d] = (await db.execute(sql`SELECT object_key AS key FROM lodging_documents WHERE id = ${docId} AND establishment_id = ${id}`)) as unknown as { key: string }[];
  if (!d) throw new ApiError(404, "not_found");
  const object = await getObject(c.env, db, d.key);
  if (!object) throw new ApiError(404, "not_found");
  await audit(c, "place.document.viewed", "lodging_document", docId);
  return new Response(object.body, { headers: { "Content-Type": object.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
});

adminPlaceRoutes.post("/establishments/:id/documents/:docId", async (c) => {
  const actor = requirePermission(c, "place.manage");
  const id = idParam(c);
  const docId = idParam(c, "docId");
  const p = await parseBody(c, z.object({ status: z.enum(["approved", "rejected"]), note: z.string().trim().max(500).optional() }));
  const rows = await c.var.db.execute(sql`UPDATE lodging_documents SET status = ${p.status}, note = ${p.note ?? null}, reviewed_by = ${actor.id}, reviewed_at = now()
    WHERE id = ${docId} AND establishment_id = ${id} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "not_found");
  await audit(c, `place.document.${p.status}`, "lodging_document", docId, { note: p.note });
  return c.json({ ok: true });
});

adminPlaceRoutes.post("/establishments/:id/send-access", async (c) => {
  requirePermission(c, "place.manage");
  const id = idParam(c);
  const [e] = (await c.var.db.execute(sql`SELECT owner_id AS "ownerId", trade_name AS name FROM lodging_establishments WHERE id = ${id}`)) as unknown as { ownerId: string; name: string }[];
  if (!e) throw new ApiError(404, "place_not_found");
  const r = await sendAccess(c, e.ownerId, e.name);
  await audit(c, "place.owner.access_sent", "lodging_establishment", id);
  return c.json({ sent: r.sent, ...(r.devCode ? { devCode: r.devCode } : {}) });
});

/** A message from NOHIVO to the owner (notification in the app, on the phone and by e-mail). */
adminPlaceRoutes.post("/establishments/:id/notify", async (c) => {
  requirePermission(c, "place.manage");
  const id = idParam(c);
  const p = await parseBody(c, z.object({ title: z.string().trim().min(2).max(120), body: z.string().trim().min(2).max(2000) }));
  const [e] = (await c.var.db.execute(sql`SELECT owner_id AS "ownerId" FROM lodging_establishments WHERE id = ${id}`)) as unknown as { ownerId: string }[];
  if (!e) throw new ApiError(404, "place_not_found");
  await tell(c.env, c.var.db, e.ownerId, "place.owner.message", { fr: p.title, en: p.title }, { fr: p.body, en: p.body }, "/place", { email: true });
  await audit(c, "place.owner.notified", "lodging_establishment", id, { title: p.title });
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Bookings and stays                                                  */
/* ------------------------------------------------------------------ */

const periodFilter = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  country: z.string().length(2).toUpperCase().optional(),
  city: uuid.optional(),
  establishment: uuid.optional(),
});

function bookingWhere(q: z.infer<typeof periodFilter>, dateCol = sql`b.created_at`) {
  const where: SQL[] = [sql`true`];
  if (q.from) where.push(sql`${dateCol} >= ${q.from}::date`);
  if (q.to) where.push(sql`${dateCol} < ${q.to}::date + 1`);
  if (q.country) where.push(sql`e.country_code = ${q.country}`);
  if (q.city) where.push(sql`e.city_id = ${q.city}`);
  if (q.establishment) where.push(sql`e.id = ${q.establishment}`);
  return sql.join(where, sql` AND `);
}

adminPlaceRoutes.get("/bookings", async (c) => {
  requirePermission(c, "place.read");
  const q = parseQuery(c, periodFilter.extend({ status: z.enum(["all", "upcoming", "in_stay", "finished", "cancelled", "held"]).default("all"),
    q: z.string().trim().max(60).optional() }));
  const extra: SQL[] = [];
  if (q.status === "upcoming") extra.push(sql`b.status = 'confirmed' AND b.checkin_at > now()`);
  if (q.status === "in_stay") extra.push(sql`b.status IN ('confirmed', 'checked_in') AND b.checkin_at <= now() AND b.checkout_at > now()`);
  if (q.status === "finished") extra.push(sql`b.status IN ('completed', 'no_show')`);
  if (q.status === "cancelled") extra.push(sql`b.status = 'cancelled'`);
  if (q.status === "held") extra.push(sql`b.payout_state = 'held'`);
  if (q.q) extra.push(sql`(b.number::text = ${q.q.replace(/^NP-?/i, "")} OR b.guest_name ILIKE ${"%" + q.q + "%"} OR u.email ILIKE ${"%" + q.q + "%"})`);
  const rows = (await c.var.db.execute(sql`
    SELECT b.id, b.number, b.status, b.payout_state AS "payoutState", to_char(b.checkin_date, 'YYYY-MM-DD') AS checkin, to_char(b.checkout_date, 'YYYY-MM-DD') AS checkout,
      b.nights, b.guests, b.guest_name AS "guestName", b.unit_name AS "unitName", b.total_minor::float8 AS "totalMinor", b.refunded_minor::float8 AS "refundedMinor",
      b.commission_minor::float8 AS "commissionMinor", b.owner_minor::float8 AS "ownerMinor", b.currency_code AS currency, b.checkin_at AS "checkinAt",
      b.checkout_at AS "checkoutAt", b.created_at AS "createdAt", e.id AS "establishmentId", e.trade_name AS "establishmentName", ci.name AS city,
      u.first_name || ' ' || u.last_name AS "clientName", u.member_id AS "clientMemberId"
    FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id JOIN cities ci ON ci.id = e.city_id JOIN users u ON u.id = b.client_id
    WHERE ${bookingWhere(q)} ${extra.length ? sql`AND ${sql.join(extra, sql` AND `)}` : sql``}
    ORDER BY b.checkin_date DESC, b.created_at DESC LIMIT 300`)) as unknown as { status: string; checkinAt: string; checkoutAt: string; number: string }[];
  return c.json({ bookings: rows.map((r) => ({ ...r, reference: bookingRef(r.number), ...stayState(r.status, r.checkinAt, r.checkoutAt) })) });
});

adminPlaceRoutes.get("/bookings/:id", async (c) => {
  requirePermission(c, "place.read");
  const id = idParam(c);
  const db = c.var.db;
  const [b] = (await db.execute(sql`SELECT b.*, b.total_minor::float8 AS "totalMinor", b.refunded_minor::float8 AS "refundedMinor",
      b.commission_minor::float8 AS "commissionMinor", b.owner_minor::float8 AS "ownerMinor", e.trade_name AS "establishmentName", e.code AS "establishmentCode",
      u.first_name || ' ' || u.last_name AS "clientName", u.email AS "clientEmail", u.phone AS "clientPhone", u.member_id AS "clientMemberId"
    FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id JOIN users u ON u.id = b.client_id WHERE b.id = ${id}`)) as unknown as Record<string, string>[];
  if (!b) throw new ApiError(404, "place_booking_not_found");
  const [events, finance] = await Promise.all([
    db.execute(sql`SELECT ev.event, ev.note, ev.created_at AS "createdAt", u.first_name || ' ' || u.last_name AS actor FROM lodging_booking_events ev
      LEFT JOIN users u ON u.id = ev.actor_id WHERE ev.booking_id = ${id} ORDER BY ev.created_at`),
    db.execute(sql`SELECT kind, amount_minor::float8 AS "amountMinor", currency_code AS currency, note, created_at AS "createdAt" FROM lodging_finance_entries
      WHERE booking_id = ${id} ORDER BY created_at`),
  ]);
  return c.json({ booking: { ...b, reference: bookingRef(b.number), ...stayState(b.status, b.checkin_at, b.checkout_at) }, events, finance });
});

/** Cancels for the client or the owner: everything is refunded unless NOHIVO sets the amount (dispute, no-show, contract). */
adminPlaceRoutes.post("/bookings/:id/cancel", async (c) => {
  const actor = requirePermission(c, "place.finance");
  const id = idParam(c);
  const p = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(500), refundMinor: z.number().int().min(0).max(1e12).optional() }));
  const db = c.var.db;
  const { booking, refund } = await cancelBooking(db, id, "admin", actor.id, p.reason, p.refundMinor);
  await audit(c, "place.booking.cancelled", "lodging_booking", id, { reason: p.reason, refundMinor: refund });
  const ref = bookingRef(booking.number);
  await tell(c.env, db, booking.clientId, "place.booking.cancelled", { fr: `Réservation annulée par NOHIVO ${ref}`, en: `Booking cancelled by NOHIVO ${ref}` },
    { fr: p.reason, en: p.reason }, `/hebergement/sejours/${id}`, { email: true });
  await tell(c.env, db, booking.ownerId, "place.owner.cancelled", { fr: `Réservation annulée par NOHIVO ${ref}`, en: `Booking cancelled by NOHIVO ${ref}` },
    { fr: p.reason, en: p.reason }, `/place/reservations/${id}`, { email: true });
  return c.json({ ok: true, refundMinor: refund });
});

/** Partial or full refund (complaint, dispute, chargeback). Taken back from the owner when the share was already paid. */
adminPlaceRoutes.post("/bookings/:id/refund", async (c) => {
  const actor = requirePermission(c, "place.finance");
  const id = idParam(c);
  const p = await parseBody(c, z.object({ amountMinor: z.number().int().positive().max(1e12), reason: z.string().trim().min(3).max(500) }));
  const db = c.var.db;
  const b = await db.transaction(async (tx) => {
    const b = await loadBooking(tx, id, true);
    if (p.amountMinor > b.totalMinor - b.refundedMinor) throw new ApiError(422, "place_refund_too_high");
    await applyRefund(tx, b, b.refundedMinor + p.amountMinor, actor.id, p.reason);
    await bookingEvent(tx, id, "refunded", actor.id, p.reason);
    return b;
  });
  await audit(c, "place.booking.refunded", "lodging_booking", id, { amountMinor: p.amountMinor, reason: p.reason });
  await tell(c.env, db, b.clientId, "place.booking.refund", { fr: `Remboursement ${bookingRef(b.number)}`, en: `Refund ${bookingRef(b.number)}` },
    { fr: "Le montant est sur votre portefeuille NOHIVO.", en: "The amount is in your NOHIVO wallet." }, `/hebergement/sejours/${id}`, { email: true });
  return c.json({ ok: true });
});

/** Pays the owner's share now, without waiting (for example once a dispute is settled). */
adminPlaceRoutes.post("/bookings/:id/release", async (c) => {
  const actor = requirePermission(c, "place.finance");
  const id = idParam(c);
  const b = await releaseBooking(c.var.db, id, actor.id, true);
  if (!b) throw new ApiError(409, "place_payout_not_held");
  await audit(c, "place.booking.released", "lodging_booking", id);
  await tell(c.env, c.var.db, b.ownerId, "place.owner.paid", { fr: "NOHIVO PLACE : revenu disponible", en: "NOHIVO PLACE: earnings available" },
    { fr: bookingRef(b.number), en: bookingRef(b.number) }, "/place/finances");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Finances and statistics                                             */
/* ------------------------------------------------------------------ */

adminPlaceRoutes.get("/finance", async (c) => {
  requirePermission(c, "place.read");
  const q = parseQuery(c, periodFilter);
  const db = c.var.db;
  const where = bookingWhere(q);
  const [totals, byCountry, byCity, byEstablishment, withdrawals, failed] = await Promise.all([
    db.execute(sql`SELECT b.currency_code AS currency, count(*)::int AS bookings,
        coalesce(sum(b.total_minor), 0)::float8 AS "grossMinor", coalesce(sum(b.refunded_minor), 0)::float8 AS "refundedMinor",
        coalesce(sum(b.commission_minor), 0)::float8 AS "commissionMinor", coalesce(sum(b.owner_minor), 0)::float8 AS "ownerMinor",
        coalesce(sum(b.owner_minor) FILTER (WHERE b.payout_state = 'released'), 0)::float8 AS "ownerPaidMinor",
        coalesce(sum(b.owner_minor) FILTER (WHERE b.payout_state = 'held'), 0)::float8 AS "ownerHeldMinor",
        coalesce(sum(b.provider_fee_minor), 0)::float8 AS "providerFeeMinor",
        count(*) FILTER (WHERE b.status = 'cancelled')::int AS cancelled
      FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id WHERE ${where} GROUP BY b.currency_code`),
    db.execute(sql`SELECT e.country_code AS country, b.currency_code AS currency, count(*)::int AS bookings, coalesce(sum(b.total_minor - b.refunded_minor), 0)::float8 AS "keptMinor",
        coalesce(sum(b.commission_minor), 0)::float8 AS "commissionMinor", coalesce(sum(b.nights) FILTER (WHERE b.status <> 'cancelled'), 0)::int AS nights
      FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id WHERE ${where} GROUP BY 1, 2 ORDER BY 4 DESC`),
    db.execute(sql`SELECT ci.name AS city, e.country_code AS country, b.currency_code AS currency, count(*)::int AS bookings,
        coalesce(sum(b.total_minor - b.refunded_minor), 0)::float8 AS "keptMinor", coalesce(sum(b.commission_minor), 0)::float8 AS "commissionMinor"
      FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id JOIN cities ci ON ci.id = e.city_id WHERE ${where} GROUP BY 1, 2, 3 ORDER BY 5 DESC LIMIT 50`),
    db.execute(sql`SELECT e.id, e.trade_name AS name, b.currency_code AS currency, count(*)::int AS bookings,
        coalesce(sum(b.total_minor - b.refunded_minor), 0)::float8 AS "keptMinor", coalesce(sum(b.commission_minor), 0)::float8 AS "commissionMinor",
        coalesce(sum(b.owner_minor), 0)::float8 AS "ownerMinor"
      FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id WHERE ${where} GROUP BY 1, 2, 3 ORDER BY 5 DESC LIMIT 50`),
    db.execute(sql`SELECT w.currency_code AS currency, w.status, count(*)::int AS n, coalesce(sum(w.amount_minor), 0)::float8 AS "amountMinor"
      FROM withdrawals w WHERE w.source = 'place' ${q.from ? sql`AND w.created_at >= ${q.from}::date` : sql``} ${q.to ? sql`AND w.created_at < ${q.to}::date + 1` : sql``}
      GROUP BY 1, 2`),
    db.execute(sql`SELECT count(*)::int AS n FROM lodging_finance_entries f JOIN lodging_establishments e ON e.id = f.establishment_id
      WHERE f.kind = 'payment_failed' ${q.from ? sql`AND f.created_at >= ${q.from}::date` : sql``} ${q.to ? sql`AND f.created_at < ${q.to}::date + 1` : sql``}
      ${q.establishment ? sql`AND e.id = ${q.establishment}` : sql``}`),
  ]);
  return c.json({ totals, byCountry, byCity, byEstablishment, withdrawals, failedPayments: Number((failed[0] as { n: number }).n) });
});
