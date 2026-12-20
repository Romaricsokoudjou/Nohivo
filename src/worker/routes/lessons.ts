import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { deleteObject, getObject, putObject } from "../lib/storage";
import { notify } from "../lib/notify";
import { audit } from "../lib/audit";

/**
 * Language lessons.
 *
 * Any professional can offer to teach one or more languages. For each language the teacher
 * says whether it is their mother tongue, answers the aptitude questionnaire (questions differ
 * for native and non-native speakers), uploads the documents required and sends the file for
 * review. Only approved offers are shown to clients, with a "native" or level badge.
 *
 * The teacher sets their own hourly rate. A client chooses a teacher, a format and a number of
 * hours: this creates a regular service request (trade "cours-de-langue") with the lesson
 * details attached, so the usual booking, confirmation, review, dispute and commission flow applies.
 */
export const lessonRoutes = new Hono<AppEnv>();
export const myLessonRoutes = new Hono<AppEnv>();
export const adminLessonRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;
import { LESSON_TRADE } from "../lib/lingoSplit";
export { LESSON_TRADE };
const FORMATS = ["online", "at_student", "at_teacher"] as const;
const LEARNER_LEVELS = ["beginner", "elementary", "intermediate", "upper_intermediate", "advanced"] as const;
const LEVELS = ["native", "C2", "C1", "B2"] as const;
/** What a teacher works on (NOHIVO LINGO filters). */
const SPECIALTIES = ["conversation", "grammar", "pronunciation", "exams", "business", "travel", "children"] as const;
const DOC_KINDS = ["identity", "cv", "language_certificate", "diploma", "teaching_certificate", "native_proof", "other"] as const;
/** Why the learner wants to learn, asked before showing the teachers. */
export const MOTIVATIONS = ["studies_abroad", "new_school", "travel", "work", "exam", "immigration", "child", "family", "culture"] as const;
const AVAILABILITY = ["morning", "afternoon", "evening", "weekend"] as const;
const FORMAT_TO_LOCATION = { online: "online", at_student: "at_home", at_teacher: "at_workshop" } as const;

function langOf(c: Ctx, q?: string): "fr" | "en" {
  if (q === "fr" || q === "en") return q;
  return c.var.user?.language === "en" ? "en" : "fr";
}

/* ------------------------------------------------------------------ */
/* Public                                                              */
/* ------------------------------------------------------------------ */

lessonRoutes.get("/languages", async (c) => {
  const lang = langOf(c, c.req.query("lang"));
  const rows = await c.var.db.execute(sql`
    SELECT tl.code, CASE WHEN ${lang} = 'en' THEN tl.name_en ELSE tl.name_fr END AS name,
           (SELECT count(*)::int FROM teacher_offers o JOIN pro_profiles pp ON pp.id = o.pro_id JOIN users u ON u.id = pp.user_id
             WHERE o.language_code = tl.code AND o.status = 'approved' AND pp.published AND u.status = 'active') AS teachers
    FROM teaching_languages tl WHERE tl.active
    ORDER BY tl.sort_order, name`);
  return c.json({ languages: rows });
});

const teacherSearch = z.object({
  language: z.string().max(12).optional(),
  pro: z.string().max(180).optional(),
  native: z.enum(["1", "0"]).optional(),
  specialty: z.enum(SPECIALTIES).optional(),
  explains: z.string().max(12).optional(),
  certified: z.enum(["1"]).optional(),
  level: z.enum(LEARNER_LEVELS).optional(),
  maxRate: z.coerce.number().positive().optional(),
  format: z.enum(["online", "in_person"]).optional(),
  city: z.string().uuid().optional(),
  radiusKm: z.coerce.number().min(1).max(200).default(25),
  currency: z.string().length(3).optional(),
  lang: z.enum(["fr", "en"]).optional(),
  page: z.coerce.number().int().min(1).max(50).default(1),
});

/** Converts an amount between currencies with the stored EUR-based rates (null when a rate is missing). */
export function converted(amount: ReturnType<typeof sql>, from: ReturnType<typeof sql>, to: string | undefined) {
  if (!to) return sql`NULL::float8`;
  return sql`(SELECT round(${amount} / power(10, cf.minor_units) / coalesce(rf.rate, CASE WHEN ${from} = 'EUR' THEN 1 END)
                * coalesce(rt.rate, CASE WHEN ${to} = 'EUR' THEN 1 END) * power(10, ct.minor_units))::float8
              FROM currencies cf, currencies ct
              LEFT JOIN exchange_rates rf ON rf.base = 'EUR' AND rf.quote = ${from}
              LEFT JOIN exchange_rates rt ON rt.base = 'EUR' AND rt.quote = ${to}
              WHERE cf.code = ${from} AND ct.code = ${to})`;
}

function offerSelect(lang: "fr" | "en", currency?: string) {
  return sql`
    o.id, o.language_code AS "languageCode", CASE WHEN ${lang} = 'en' THEN tl.name_en ELSE tl.name_fr END AS language,
    o.is_native AS "isNative", o.level, o.hourly_rate_minor::float8 AS "hourlyRateMinor", o.currency_code AS currency,
    ${converted(sql`o.hourly_rate_minor`, sql`o.currency_code`, currency)} AS "convertedRateMinor",
    o.teaches_online AS "online", o.teaches_at_student AS "atStudent", o.teaches_at_teacher AS "atTeacher",
    o.levels_taught AS "levelsTaught", o.description,
    pp.id AS "proId", pp.slug, pp.display_name AS "displayName", pp.headline, pp.verification_status = 'approved' AS verified,
    pp.rating_avg::float AS "ratingAvg", pp.rating_count AS "ratingCount", u.avatar_key AS "avatarKey",
    pp.workshop_address AS "workshopAddress", pp.travel_radius_km AS "travelRadiusKm",
    ci.name AS city, CASE WHEN ${lang} = 'en' THEN co.name_en ELSE co.name_fr END AS country, co.code AS "countryCode",
    (SELECT count(*)::int FROM lesson_requests lr JOIN bookings b ON b.request_id = lr.request_id
      WHERE lr.offer_id = o.id AND b.status = 'confirmed') AS "lessonsGiven",
    (SELECT count(*)::int FROM lesson_requests lr JOIN bookings b ON b.request_id = lr.request_id
      WHERE lr.offer_id = o.id AND b.status IN ('accepted', 'on_the_way', 'arrived', 'in_progress', 'completed', 'confirmed')) AS "lessonsSold",
    (SELECT coalesce(json_agg(rv ORDER BY rv."createdAt" DESC), '[]'::json) FROM (
       SELECT r.rating, r.comment, r.created_at AS "createdAt", cu.first_name || ' ' || left(cu.last_name, 1) || '.' AS author
       FROM reviews r JOIN users cu ON cu.id = r.client_id
       WHERE r.pro_id = pp.id AND NOT r.hidden ORDER BY r.created_at DESC LIMIT 3) rv) AS "recentReviews",
    (SELECT coalesce(sum(lr.hours), 0)::int FROM lesson_requests lr JOIN bookings b ON b.request_id = lr.request_id
      WHERE lr.offer_id = o.id AND b.status = 'confirmed') AS "hoursGiven",
    (SELECT coalesce(sum(lr.hours), 0)::int FROM lesson_requests lr JOIN bookings b ON b.request_id = lr.request_id
      WHERE lr.offer_id = o.id AND b.payment_state IN ('held', 'released')) AS "hoursSold",
    (SELECT count(DISTINCT sr.client_id)::int FROM lesson_requests lr JOIN service_requests sr ON sr.id = lr.request_id
      JOIN bookings b ON b.request_id = lr.request_id WHERE lr.offer_id = o.id AND b.status = 'confirmed') AS "studentsTrained",
    (SELECT count(DISTINCT sr.client_id)::int FROM lesson_requests lr JOIN service_requests sr ON sr.id = lr.request_id
      JOIN bookings b ON b.request_id = lr.request_id WHERE lr.offer_id = o.id
        AND b.status IN ('accepted', 'on_the_way', 'arrived', 'in_progress', 'completed') AND b.updated_at > now() - interval '60 days') AS "activeStudents",
    (SELECT CASE WHEN count(*) >= 5 THEN round(100.0 * count(*) FILTER (WHERE b.status = 'cancelled') / count(*))::int END
      FROM lesson_requests lr JOIN bookings b ON b.request_id = lr.request_id WHERE lr.offer_id = o.id) AS "cancellationRate",
    pp.created_at AS "memberSince", o.specialties,
    lt.mother_tongue AS "motherTongue", coalesce(lt.explains_in, '[]'::jsonb) AS "explainsIn", coalesce(lt.spoken, '[]'::jsonb) AS spoken,
    (o.video_status = 'approved' AND o.video_key IS NOT NULL) AS "hasVideo",
    json_build_object(
      'identity', EXISTS (SELECT 1 FROM pro_documents d WHERE d.pro_id = pp.id AND d.kind = 'identity' AND d.status = 'approved')
        OR EXISTS (SELECT 1 FROM teacher_offer_documents d WHERE d.offer_id = o.id AND d.kind = 'identity'),
      'language', true,
      'diploma', EXISTS (SELECT 1 FROM teacher_offer_documents d WHERE d.offer_id = o.id AND d.kind IN ('diploma', 'language_certificate', 'teaching_certificate')),
      'video', o.video_status = 'approved',
      'experienced', (SELECT coalesce(sum(lr.hours), 0) FROM lesson_requests lr JOIN bookings b ON b.request_id = lr.request_id
        WHERE lr.offer_id = o.id AND b.status = 'confirmed') >= 100) AS badges,
    (SELECT coalesce(json_agg(json_build_object(
        'question', CASE WHEN ${lang} = 'en' THEN q.prompt_en ELSE q.prompt_fr END, 'kind', q.kind, 'options', q.options,
        'answer', o.answers -> q.id::text) ORDER BY q.sort_order), '[]'::json)
      FROM teacher_questions q WHERE q.public AND o.answers ? q.id::text) AS highlights`;
}

const offerFrom = sql`
  FROM teacher_offers o
  JOIN teaching_languages tl ON tl.code = o.language_code
  JOIN pro_profiles pp ON pp.id = o.pro_id
  JOIN users u ON u.id = pp.user_id
  JOIN cities ci ON ci.id = pp.city_id
  JOIN countries co ON co.code = pp.country_code
  LEFT JOIN lingo_teachers lt ON lt.pro_id = pp.id`;

lessonRoutes.get("/teachers", async (c) => {
  const p = parseQuery(c, teacherSearch);
  const lang = langOf(c, p.lang);
  const db = c.var.db;
  const pageSize = 20;
  const filters = [sql`o.status = 'approved'`, sql`pp.published`, sql`u.status = 'active'`, sql`tl.active`];
  if (p.language) filters.push(sql`o.language_code = ${p.language}`);
  if (p.pro) filters.push(sql`pp.slug = ${p.pro}`);
  if (p.native === "1") filters.push(sql`o.is_native`);
  if (p.native === "0") filters.push(sql`NOT o.is_native`);
  if (p.specialty) filters.push(sql`o.specialties ? ${p.specialty}`);
  if (p.explains) filters.push(sql`lt.explains_in ? ${p.explains}`);
  if (p.level) filters.push(sql`o.levels_taught ? ${p.level}`);
  if (p.certified) filters.push(sql`EXISTS (SELECT 1 FROM teacher_offer_documents d WHERE d.offer_id = o.id AND d.kind IN ('diploma', 'language_certificate', 'teaching_certificate'))`);
  if (p.maxRate && p.currency) filters.push(sql`${converted(sql`o.hourly_rate_minor`, sql`o.currency_code`, p.currency.toUpperCase())} <= ${p.maxRate}`);
  if (p.format === "online") filters.push(sql`o.teaches_online`);
  if (p.format === "in_person") {
    filters.push(sql`(o.teaches_at_student OR o.teaches_at_teacher)`);
    if (p.city) {
      const rows = await db.execute<{ lat: number; lng: number }>(
        sql`SELECT ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng FROM cities WHERE id = ${p.city}`,
      );
      if (!rows[0]) throw new ApiError(404, "city_not_found");
      const point = sql`ST_SetSRID(ST_MakePoint(${rows[0].lng}, ${rows[0].lat}), 4326)::geography`;
      filters.push(sql`(pp.city_id = ${p.city}
        OR ST_DWithin(coalesce(pp.location, ci.location), ${point}, greatest(${p.radiusKm * 1000}, pp.travel_radius_km * 1000))
        OR EXISTS (SELECT 1 FROM pro_service_areas a WHERE a.pro_id = pp.id AND a.city_id = ${p.city}))`);
    }
  }
  const rows = await db.execute(sql`
    SELECT ${offerSelect(lang, p.currency?.toUpperCase())}, count(*) OVER() AS total
    ${offerFrom}
    WHERE ${sql.join(filters, sql` AND `)}
    ORDER BY (pp.boosted_until > now()) DESC NULLS LAST, (pp.verification_status = 'approved') DESC,
             pp.rating_avg DESC, pp.rating_count DESC, o.reviewed_at ASC
    LIMIT ${pageSize} OFFSET ${(p.page - 1) * pageSize}`);
  const total = rows.length ? Number((rows[0] as { total: string | number }).total) : 0;
  return c.json({ results: rows.map(({ total: _t, ...r }) => r), total, page: p.page, pageSize });
});

lessonRoutes.get("/offers/:id", async (c) => {
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "offer_not_found");
  const lang = langOf(c, c.req.query("lang"));
  const currency = c.req.query("currency");
  const rows = await c.var.db.execute(sql`
    SELECT ${offerSelect(lang, currency && /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : undefined)}, pp.city_id AS "cityId"
    ${offerFrom}
    WHERE o.id = ${id} AND o.status = 'approved' AND pp.published AND u.status = 'active' AND tl.active`);
  if (!rows[0]) throw new ApiError(404, "offer_not_found");
  return c.json({ offer: rows[0] });
});

/* ---------------- Client: book lessons ---------------- */

const lessonRequestSchema = z.object({
  offerId: z.string().uuid(),
  format: z.enum(FORMATS),
  hours: z.number().int().min(1).max(40),
  learnerLevel: z.enum(LEARNER_LEVELS),
  onlineMode: z.enum(["video", "audio"]).optional(),
  motivations: z.array(z.enum(MOTIVATIONS)).max(MOTIVATIONS.length).default([]),
  availability: z.array(z.enum(AVAILABILITY)).max(AVAILABILITY.length).default([]),
  goal: z.string().trim().min(10).max(4000),
  cityId: z.string().uuid().optional(),
  address: z.string().trim().max(255).optional(),
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  preferredTime: z.string().trim().max(40).optional(),
});

lessonRoutes.post("/requests", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, lessonRequestSchema);
  const db = c.var.db;
  const rows = await db.execute(sql`
    SELECT o.id, o.pro_id AS "proId", o.language_code AS "languageCode", tl.name_fr AS "nameFr", tl.name_en AS "nameEn",
           o.hourly_rate_minor::float8 AS rate, o.currency_code AS currency,
           o.teaches_online AS online, o.teaches_at_student AS "atStudent", o.teaches_at_teacher AS "atTeacher",
           pp.user_id AS "proUserId", pp.city_id AS "proCityId", pp.country_code AS "proCountry"
    ${offerFrom}
    WHERE o.id = ${input.offerId} AND o.status = 'approved' AND pp.published AND u.status = 'active' AND tl.active`);
  const offer = rows[0] as
    | { id: string; proId: string; languageCode: string; nameFr: string; nameEn: string; rate: number; currency: string; online: boolean;
        atStudent: boolean; atTeacher: boolean; proUserId: string; proCityId: string; proCountry: string }
    | undefined;
  if (!offer) throw new ApiError(404, "offer_not_found");
  if (offer.proUserId === user.id) throw new ApiError(422, "cannot_request_self");
  const offered = { online: offer.online, at_student: offer.atStudent, at_teacher: offer.atTeacher }[input.format];
  if (!offered) throw new ApiError(422, "location_not_offered");

  let cityId = offer.proCityId;
  if (input.format === "at_student") {
    if (!input.cityId) throw new ApiError(422, "city_invalid");
    if (!input.address) throw new ApiError(422, "address_required");
    const city = await db.execute<{ countryCode: string }>(sql`SELECT country_code AS "countryCode" FROM cities WHERE id = ${input.cityId} AND active`);
    if (!city[0]) throw new ApiError(422, "city_invalid");
    // The price is in the teacher's currency: lessons at the learner's place stay within the teacher's country.
    if (city[0].countryCode !== offer.proCountry) throw new ApiError(422, "lesson_city_out_of_country");
    cityId = input.cityId;
  }
  const trade = await db.execute<{ id: string }>(sql`SELECT id FROM trades WHERE slug = ${LESSON_TRADE}`);
  if (!trade[0]) throw new ApiError(500, "lesson_trade_missing");

  const recent = await db.execute(sql`SELECT count(*)::int AS n FROM service_requests WHERE client_id = ${user.id} AND created_at > now() - interval '1 day'`);
  if (Number((recent[0] as { n: number }).n) >= 10) throw new ApiError(429, "too_many_service_requests");

  const total = Math.round(Number(offer.rate) * input.hours);
  const name = user.language === "en" ? offer.nameEn : offer.nameFr;
  const title = user.language === "en" ? `${name} lessons · ${input.hours} h` : `Cours de ${name.toLowerCase()} · ${input.hours} h`;
  const created = await db.transaction(async (tx) => {
    const req = await tx.execute<{ id: string }>(sql`
      INSERT INTO service_requests (client_id, trade_id, pro_id, city_id, location, address, title, description, wants_quote,
                                    preferred_date, preferred_time)
      VALUES (${user.id}, ${trade[0].id}, ${offer.proId}, ${cityId}, ${FORMAT_TO_LOCATION[input.format]}::service_location,
              ${input.format === "at_student" ? input.address! : null}, ${title}, ${input.goal}, false,
              ${input.preferredDate ?? null}, ${input.preferredTime ?? null})
      RETURNING id`);
    const requestId = req[0].id;
    await tx.execute(sql`
      INSERT INTO lesson_requests (request_id, offer_id, language_code, format, hours, hourly_rate_minor, total_minor, currency_code, learner_level,
                                   online_mode, motivations, availability)
      VALUES (${requestId}, ${offer.id}, ${offer.languageCode}, ${input.format}, ${input.hours}, ${offer.rate}, ${total}, ${offer.currency}, ${input.learnerLevel},
              ${input.format === "online" ? (input.onlineMode ?? "video") : null}, ${JSON.stringify([...new Set(input.motivations)])}::jsonb,
              ${JSON.stringify([...new Set(input.availability)])}::jsonb)`);
    await tx.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${user.id}, 'client') ON CONFLICT DO NOTHING`);
    return requestId;
  });
  await notify(db, offer.proUserId, "lesson.new",
    { fr: `Nouvelle demande de cours de ${offer.nameFr.toLowerCase()}`, en: `New ${offer.nameEn} lesson request` },
    { fr: `${input.hours} h demandée(s)`, en: `${input.hours} h requested` }, `/lingo/cours/${created}`);
  return c.json({ request: { id: created, totalMinor: total, currency: offer.currency } }, 201);
});

/** Lesson details of a request, for the request page. */
export async function lessonForRequest(db: Database, requestId: string, lang: "fr" | "en") {
  const rows = await db.execute(sql`
    SELECT lr.offer_id AS "offerId", lr.language_code AS "languageCode",
           CASE WHEN ${lang} = 'en' THEN tl.name_en ELSE tl.name_fr END AS language, lr.format, lr.hours,
           lr.hourly_rate_minor::float8 AS "hourlyRateMinor", lr.total_minor::float8 AS "totalMinor", lr.currency_code AS currency,
           lr.learner_level AS "learnerLevel", lr.online_mode AS "onlineMode", lr.motivations, lr.availability,
           o.is_native AS "isNative", o.level
    FROM lesson_requests lr JOIN teaching_languages tl ON tl.code = lr.language_code JOIN teacher_offers o ON o.id = lr.offer_id
    WHERE lr.request_id = ${requestId}`);
  return (rows[0] as Record<string, unknown> | undefined) ?? null;
}

/* ------------------------------------------------------------------ */
/* Questionnaire                                                       */
/* ------------------------------------------------------------------ */

interface Question {
  id: string;
  audience: "all" | "native" | "non_native";
  kind: "text" | "long_text" | "number" | "yes_no" | "choice" | "multi";
  promptFr: string;
  promptEn: string;
  options: { value: string; fr: string; en: string }[];
  required: boolean;
}

async function activeQuestions(db: Database): Promise<Question[]> {
  return (await db.execute(sql`
    SELECT id, audience, kind, prompt_fr AS "promptFr", prompt_en AS "promptEn", options, required, public
    FROM teacher_questions WHERE active ORDER BY sort_order, created_at`)) as unknown as Question[];
}

const forAudience = (q: Question, isNative: boolean) => q.audience === "all" || q.audience === (isNative ? "native" : "non_native");

/** Checks one answer against its question; returns the cleaned value or undefined when empty. */
function cleanAnswer(q: Question, value: unknown): unknown {
  if (value === null || value === undefined || value === "") return undefined;
  const bad = () => {
    throw new ApiError(422, "answer_invalid");
  };
  switch (q.kind) {
    case "text":
    case "long_text": {
      if (typeof value !== "string") return bad();
      const s = value.trim().slice(0, q.kind === "text" ? 500 : 4000);
      return s || undefined;
    }
    case "number": {
      const n = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(n) || n < 0 || n > 100) return bad();
      return Math.round(n);
    }
    case "yes_no":
      if (typeof value !== "boolean") return bad();
      return value;
    case "choice":
      if (typeof value !== "string" || !q.options.some((o) => o.value === value)) return bad();
      return value;
    case "multi": {
      if (!Array.isArray(value)) return bad();
      const picked = [...new Set(value)].filter((v) => q.options.some((o) => o.value === v));
      if (picked.length !== value.length) return bad();
      return picked.length ? picked : undefined;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Teacher self-management (/api/v1/me/lessons)                        */
/* ------------------------------------------------------------------ */

async function ownProfile(c: Ctx) {
  const user = requireUser(c);
  const rows = await c.var.db.execute<{ id: string; countryCode: string }>(
    sql`SELECT id, country_code AS "countryCode" FROM pro_profiles WHERE user_id = ${user.id}`,
  );
  if (!rows[0]) throw new ApiError(422, "pro_profile_required");
  return { user, pro: rows[0] };
}

interface OfferRow {
  id: string;
  proId: string;
  isNative: boolean;
  status: "draft" | "pending" | "approved" | "rejected";
  answers: Record<string, unknown>;
}

async function ownOffer(c: Ctx) {
  const { user, pro } = await ownProfile(c);
  const id = c.req.param("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "offer_not_found");
  const rows = await c.var.db.execute(sql`SELECT id, pro_id AS "proId", is_native AS "isNative", status, answers
    FROM teacher_offers WHERE id = ${id} AND pro_id = ${pro.id}`);
  const offer = rows[0] as unknown as OfferRow | undefined;
  if (!offer) throw new ApiError(404, "offer_not_found");
  return { user, pro, offer };
}

const editable = (o: OfferRow) => o.status === "draft" || o.status === "rejected";

myLessonRoutes.get("/questions", async (c) => {
  requireUser(c);
  return c.json({ questions: await activeQuestions(c.var.db) });
});

myLessonRoutes.get("/offers", async (c) => {
  const { pro } = await ownProfile(c).catch((e) => {
    if (e instanceof ApiError && e.code === "pro_profile_required") return { pro: null, user: null };
    throw e;
  });
  if (!pro) return c.json({ profile: false, offers: [] });
  const lang = langOf(c, c.req.query("lang"));
  const db = c.var.db;
  const offers = await db.execute(sql`
    SELECT o.id, o.language_code AS "languageCode", CASE WHEN ${lang} = 'en' THEN tl.name_en ELSE tl.name_fr END AS language,
           o.is_native AS "isNative", o.level, o.hourly_rate_minor::float8 AS "hourlyRateMinor", o.currency_code AS currency,
           o.teaches_online AS "online", o.teaches_at_student AS "atStudent", o.teaches_at_teacher AS "atTeacher",
           o.levels_taught AS "levelsTaught", o.description, o.answers, o.status, o.submitted_at AS "submittedAt",
           o.review_note AS "reviewNote", o.reviewed_at AS "reviewedAt", o.specialties,
           o.video_status AS "videoStatus", o.video_note AS "videoNote", o.video_seconds AS "videoSeconds",
           coalesce((SELECT json_agg(json_build_object('id', d.id, 'kind', d.kind, 'fileName', d.file_name, 'createdAt', d.created_at)
             ORDER BY d.created_at) FROM teacher_offer_documents d WHERE d.offer_id = o.id), '[]'::json) AS documents
    FROM teacher_offers o JOIN teaching_languages tl ON tl.code = o.language_code
    WHERE o.pro_id = ${pro.id} ORDER BY o.created_at`);
  const identity = await db.execute(sql`SELECT 1 FROM pro_documents WHERE pro_id = ${pro.id} AND kind = 'identity' AND status <> 'rejected' LIMIT 1`);
  const published = await db.execute<{ published: boolean; slug: string; currency: string }>(sql`SELECT pp.published, pp.slug,
    co.currency_code AS currency FROM pro_profiles pp JOIN countries co ON co.code = pp.country_code WHERE pp.id = ${pro.id}`);
  return c.json({
    profile: true,
    published: published[0]?.published ?? false,
    slug: published[0]?.slug ?? null,
    currency: published[0]?.currency ?? null,
    profileIdentity: identity.length > 0,
    // NOHIVO LINGO: the presentation video can be sent once the file storage (R2) is on.
    offers: offers.map((o) => ({ ...o, videoStorage: !!c.env.FILES })),
  });
});

const offerDetailsSchema = z.object({
  hourlyRateMinor: z.number().int().positive().max(1e12),
  online: z.boolean(),
  atStudent: z.boolean(),
  atTeacher: z.boolean(),
  levelsTaught: z.array(z.enum(LEARNER_LEVELS)).min(1).max(5),
  description: z.string().trim().max(2000).nullish(),
  specialties: z.array(z.enum(SPECIALTIES)).max(SPECIALTIES.length).optional(),
});

const newOfferSchema = offerDetailsSchema.extend({
  languageCode: z.string().min(2).max(12),
  isNative: z.boolean(),
  level: z.enum(LEVELS),
});

function checkFormats(input: { online: boolean; atStudent: boolean; atTeacher: boolean }) {
  if (!input.online && !input.atStudent && !input.atTeacher) throw new ApiError(422, "service_mode_required");
}

function checkLevel(isNative: boolean, level: string) {
  if (isNative !== (level === "native")) throw new ApiError(422, "level_invalid");
}

myLessonRoutes.post("/offers", async (c) => {
  const { pro } = await ownProfile(c);
  const input = await parseBody(c, newOfferSchema);
  checkFormats(input);
  checkLevel(input.isNative, input.level);
  const db = c.var.db;
  const lang = await db.execute(sql`SELECT 1 FROM teaching_languages WHERE code = ${input.languageCode} AND active`);
  if (!lang.length) throw new ApiError(422, "language_invalid");
  const country = await db.execute<{ currency: string }>(sql`SELECT currency_code AS currency FROM countries WHERE code = ${pro.countryCode}`);
  const rows = await db.execute<{ id: string }>(sql`
    INSERT INTO teacher_offers (pro_id, language_code, is_native, level, hourly_rate_minor, currency_code,
                                teaches_online, teaches_at_student, teaches_at_teacher, levels_taught, description, specialties)
    VALUES (${pro.id}, ${input.languageCode}, ${input.isNative}, ${input.level}, ${input.hourlyRateMinor}, ${country[0].currency},
            ${input.online}, ${input.atStudent}, ${input.atTeacher}, ${JSON.stringify(input.levelsTaught)}::jsonb, ${input.description ?? null},
            ${JSON.stringify([...new Set(input.specialties ?? [])])}::jsonb)
    ON CONFLICT (pro_id, language_code) DO NOTHING
    RETURNING id`);
  if (!rows[0]) throw new ApiError(409, "language_already_offered");
  return c.json({ offer: { id: rows[0].id } }, 201);
});

/**
 * Rate, formats, levels and description can change at any time.
 * Native status and level change the review, so they can only change before submission or after a refusal.
 */
myLessonRoutes.put("/offers/:id", async (c) => {
  const { offer } = await ownOffer(c);
  const input = await parseBody(c, offerDetailsSchema.extend({ isNative: z.boolean().optional(), level: z.enum(LEVELS).optional() }));
  checkFormats(input);
  let nativeSql = sql``;
  if (input.isNative !== undefined || input.level !== undefined) {
    if (input.isNative === undefined || input.level === undefined) throw new ApiError(422, "level_invalid");
    checkLevel(input.isNative, input.level);
    if (input.isNative !== offer.isNative && !editable(offer)) throw new ApiError(409, "offer_locked");
    if (editable(offer)) nativeSql = sql`, is_native = ${input.isNative}, level = ${input.level}`;
  }
  await c.var.db.execute(sql`UPDATE teacher_offers SET hourly_rate_minor = ${input.hourlyRateMinor},
      teaches_online = ${input.online}, teaches_at_student = ${input.atStudent}, teaches_at_teacher = ${input.atTeacher},
      levels_taught = ${JSON.stringify(input.levelsTaught)}::jsonb, description = ${input.description ?? null}, updated_at = now() ${nativeSql}
      ${input.specialties ? sql`, specialties = ${JSON.stringify([...new Set(input.specialties)])}::jsonb` : sql``}
    WHERE id = ${offer.id}`);
  return c.json({ ok: true });
});

myLessonRoutes.put("/offers/:id/answers", async (c) => {
  const { offer } = await ownOffer(c);
  if (!editable(offer)) throw new ApiError(409, "offer_locked");
  const { answers } = await parseBody(c, z.object({ answers: z.record(z.string(), z.unknown()) }));
  const questions = await activeQuestions(c.var.db);
  const clean: Record<string, unknown> = {};
  for (const q of questions) {
    if (!forAudience(q, offer.isNative)) continue;
    const v = cleanAnswer(q, answers[q.id]);
    if (v !== undefined) clean[q.id] = v;
  }
  await c.var.db.execute(sql`UPDATE teacher_offers SET answers = ${JSON.stringify(clean)}::jsonb, updated_at = now() WHERE id = ${offer.id}`);
  return c.json({ ok: true, answered: Object.keys(clean).length });
});

const DOC_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

myLessonRoutes.post("/offers/:id/documents", async (c) => {
  const { offer } = await ownOffer(c);
  if (!editable(offer)) throw new ApiError(409, "offer_locked");
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "file_required");
  const ext = DOC_TYPES[file.type];
  if (!ext) throw new ApiError(422, "file_type_not_allowed");
  if (file.size > 10 * 1024 * 1024) throw new ApiError(422, "file_too_large");
  const kind = z.enum(DOC_KINDS).safeParse(form!.get("kind"));
  if (!kind.success) throw new ApiError(422, "document_kind_invalid");
  const count = await c.var.db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM teacher_offer_documents WHERE offer_id = ${offer.id}`);
  if (Number(count[0].n) >= 15) throw new ApiError(422, "too_many_documents");
  const key = `private/lessons/${offer.id}/${randomToken(16)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  const rows = await c.var.db.execute(sql`INSERT INTO teacher_offer_documents (offer_id, kind, object_key, file_name)
    VALUES (${offer.id}, ${kind.data}, ${key}, ${file.name.slice(0, 200)}) RETURNING id, kind, file_name AS "fileName"`);
  return c.json({ document: rows[0] }, 201);
});

myLessonRoutes.delete("/offers/:id/documents/:docId", async (c) => {
  const { offer } = await ownOffer(c);
  if (!editable(offer)) throw new ApiError(409, "offer_locked");
  const docId = c.req.param("docId");
  if (!z.string().uuid().safeParse(docId).success) throw new ApiError(404, "document_not_found");
  const rows = await c.var.db.execute<{ key: string }>(sql`DELETE FROM teacher_offer_documents WHERE id = ${docId} AND offer_id = ${offer.id}
    RETURNING object_key AS key`);
  if (!rows[0]) throw new ApiError(404, "document_not_found");
  await deleteObject(c.env, c.var.db, rows[0].key);
  return c.json({ ok: true });
});

/** What is still missing before the file can be sent for review. */
async function missingItems(db: Database, proId: string, offer: OfferRow, videoRequired: boolean) {
  const missing: string[] = [];
  // NOHIVO LINGO: the teacher's languages, and the 5-minute presentation video once the video storage is on.
  const lingo = await db.execute(sql`SELECT 1 FROM lingo_teachers WHERE pro_id = ${proId} AND mother_tongue IS NOT NULL AND jsonb_array_length(explains_in) > 0`);
  if (!lingo.length) missing.push("languages");
  if (videoRequired) {
    const video = await db.execute(sql`SELECT 1 FROM teacher_offers WHERE id = ${offer.id} AND video_status IN ('pending', 'approved')`);
    if (!video.length) missing.push("video");
  }
  const questions = (await activeQuestions(db)).filter((q) => forAudience(q, offer.isNative));
  if (questions.some((q) => q.required && (offer.answers[q.id] === undefined || offer.answers[q.id] === null))) missing.push("answers");
  const docs = (await db.execute<{ kind: string }>(sql`SELECT kind FROM teacher_offer_documents WHERE offer_id = ${offer.id}`)).map((d) => d.kind);
  const profileId = await db.execute(sql`SELECT 1 FROM pro_documents WHERE pro_id = ${proId} AND kind = 'identity' AND status <> 'rejected' LIMIT 1`);
  if (!docs.includes("identity") && !profileId.length) missing.push("identity");
  if (!docs.includes("cv")) missing.push("cv");
  if (!offer.isNative && !docs.includes("language_certificate") && !docs.includes("diploma")) missing.push("language_certificate");
  return missing;
}

myLessonRoutes.post("/offers/:id/submit", async (c) => {
  const { pro, offer } = await ownOffer(c);
  if (!editable(offer)) throw new ApiError(409, "already_" + offer.status);
  const missing = await missingItems(c.var.db, pro.id, offer, !!c.env.FILES);
  if (missing.length) return c.json({ error: "lesson_file_incomplete", missing }, 422);
  await c.var.db.execute(sql`UPDATE teacher_offers SET status = 'pending', submitted_at = now(), review_note = NULL, updated_at = now()
    WHERE id = ${offer.id}`);
  return c.json({ ok: true, status: "pending" });
});

/** Stops showing an approved language; it must be reviewed again before it reappears. */
myLessonRoutes.post("/offers/:id/withdraw", async (c) => {
  const { offer } = await ownOffer(c);
  if (offer.status === "draft") return c.json({ ok: true });
  await c.var.db.execute(sql`UPDATE teacher_offers SET status = 'draft', updated_at = now() WHERE id = ${offer.id}`);
  return c.json({ ok: true, status: "draft" });
});

myLessonRoutes.delete("/offers/:id", async (c) => {
  const { offer } = await ownOffer(c);
  const used = await c.var.db.execute(sql`SELECT 1 FROM lesson_requests WHERE offer_id = ${offer.id} LIMIT 1`);
  if (used.length) throw new ApiError(409, "offer_in_use");
  const keys = await c.var.db.execute<{ key: string }>(sql`SELECT object_key AS key FROM teacher_offer_documents WHERE offer_id = ${offer.id}`);
  await c.var.db.execute(sql`DELETE FROM teacher_offers WHERE id = ${offer.id}`);
  for (const k of keys) await deleteObject(c.env, c.var.db, k.key);
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Administration (/api/v1/admin/lessons)                              */
/* ------------------------------------------------------------------ */

adminLessonRoutes.use(async (c, next) => {
  const user = requireUser(c);
  if (!user.adminRole) throw new ApiError(403, "forbidden");
  await next();
});

adminLessonRoutes.get("/offers", async (c) => {
  requirePermission(c, "pros.verify", "lingo.manage");
  const { status } = parseQuery(c, z.object({ status: z.enum(["pending", "approved", "rejected", "draft"]).default("pending") }));
  const rows = await c.var.db.execute(sql`
    SELECT o.id, tl.name_fr AS language, o.is_native AS "isNative", o.level, o.status, o.submitted_at AS "submittedAt",
           o.hourly_rate_minor::float8 AS "hourlyRateMinor", o.currency_code AS currency,
           pp.display_name AS "displayName", pp.slug, ci.name AS city, co.name_fr AS country,
           (SELECT count(*)::int FROM teacher_offer_documents d WHERE d.offer_id = o.id) AS documents
    FROM teacher_offers o JOIN teaching_languages tl ON tl.code = o.language_code
    JOIN pro_profiles pp ON pp.id = o.pro_id JOIN cities ci ON ci.id = pp.city_id JOIN countries co ON co.code = pp.country_code
    WHERE o.status = ${status}
    ORDER BY coalesce(o.submitted_at, o.updated_at) ASC LIMIT 200`);
  return c.json({ offers: rows });
});

adminLessonRoutes.get("/offers/:id", async (c) => {
  requirePermission(c, "pros.verify", "lingo.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "offer_not_found");
  const db = c.var.db;
  const rows = await db.execute(sql`
    SELECT o.id, o.language_code AS "languageCode", tl.name_fr AS language, o.is_native AS "isNative", o.level,
           o.hourly_rate_minor::float8 AS "hourlyRateMinor", o.currency_code AS currency, o.teaches_online AS online,
           o.teaches_at_student AS "atStudent", o.teaches_at_teacher AS "atTeacher", o.levels_taught AS "levelsTaught",
           o.description, o.answers, o.status, o.submitted_at AS "submittedAt", o.review_note AS "reviewNote",
           pp.id AS "proId", pp.display_name AS "displayName", pp.slug, pp.verification_status AS "proVerification",
           ci.name AS city, co.name_fr AS country, u.first_name || ' ' || u.last_name AS "ownerName", u.email, u.phone,
           o.specialties, o.video_status AS "videoStatus", o.video_note AS "videoNote", o.video_seconds AS "videoSeconds",
           o.video_uploaded_at AS "videoUploadedAt",
           lt.mother_tongue AS "motherTongue", coalesce(lt.spoken, '[]'::jsonb) AS spoken, coalesce(lt.explains_in, '[]'::jsonb) AS "explainsIn"
    FROM teacher_offers o JOIN teaching_languages tl ON tl.code = o.language_code
    JOIN pro_profiles pp ON pp.id = o.pro_id JOIN users u ON u.id = pp.user_id
    JOIN cities ci ON ci.id = pp.city_id JOIN countries co ON co.code = pp.country_code
    LEFT JOIN lingo_teachers lt ON lt.pro_id = pp.id
    WHERE o.id = ${id}`);
  const offer = rows[0] as (Record<string, unknown> & { proId: string; isNative: boolean; answers: Record<string, unknown> }) | undefined;
  if (!offer) throw new ApiError(404, "offer_not_found");
  const questions = (await activeQuestions(db)).filter((q) => forAudience(q, offer.isNative) || offer.answers[q.id] !== undefined);
  const [documents, profileDocuments] = await Promise.all([
    db.execute(sql`SELECT id, kind, file_name AS "fileName", created_at AS "createdAt" FROM teacher_offer_documents WHERE offer_id = ${id} ORDER BY created_at`),
    db.execute(sql`SELECT id, kind, file_name AS "fileName", status FROM pro_documents WHERE pro_id = ${offer.proId} ORDER BY created_at DESC`),
  ]);
  return c.json({ offer, questions, documents, profileDocuments });
});

adminLessonRoutes.get("/documents/:id/file", async (c) => {
  requirePermission(c, "pros.verify", "lingo.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "document_not_found");
  const rows = await c.var.db.execute<{ key: string; fileName: string }>(
    sql`SELECT object_key AS key, file_name AS "fileName" FROM teacher_offer_documents WHERE id = ${id}`,
  );
  if (!rows[0]) throw new ApiError(404, "document_not_found");
  const object = await getObject(c.env, c.var.db, rows[0].key);
  if (!object) throw new ApiError(404, "file_missing");
  await audit(c, "lesson_document.viewed", "teacher_offer_document", id);
  return new Response(object.body, {
    headers: {
      "Content-Type": object.contentType,
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${rows[0].fileName.replace(/"/g, "")}"`,
    },
  });
});

adminLessonRoutes.post("/offers/:id/decision", async (c) => {
  const actor = requirePermission(c, "pros.verify", "lingo.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "offer_not_found");
  const { decision, note } = await parseBody(c, z.object({ decision: z.enum(["approved", "rejected"]), note: z.string().trim().max(1000).optional() }));
  if (decision === "rejected" && !note) throw new ApiError(422, "reason_required");
  const db = c.var.db;
  const rows = await db.execute<{ proId: string; userId: string; nameFr: string; nameEn: string }>(sql`
    UPDATE teacher_offers o SET status = ${decision}::verification_status, reviewed_by = ${actor.id}, reviewed_at = now(),
      review_note = ${note ?? null}, updated_at = now()
    FROM pro_profiles pp, teaching_languages tl
    WHERE o.id = ${id} AND o.status = 'pending' AND pp.id = o.pro_id AND tl.code = o.language_code
    RETURNING o.pro_id AS "proId", pp.user_id AS "userId", tl.name_fr AS "nameFr", tl.name_en AS "nameEn"`);
  const offer = rows[0];
  if (!offer) throw new ApiError(409, "not_pending");
  if (decision === "approved") {
    // Language lessons live in NOHIVO LINGO, apart from NOHIVO WORKERS. A profile created in LINGO only for teaching
    // becomes visible once a first language is approved.
    await db.execute(sql`UPDATE pro_profiles SET published = true, updated_at = now()
      WHERE id = ${offer.proId} AND NOT published AND EXISTS (SELECT 1 FROM lingo_teachers lt WHERE lt.pro_id = ${offer.proId} AND lt.pro_created)`);
  }
  await notify(db, offer.userId, "lesson.offer_" + decision,
    decision === "approved"
      ? { fr: `Cours de ${offer.nameFr.toLowerCase()} : dossier validé`, en: `${offer.nameEn} lessons: file approved` }
      : { fr: `Cours de ${offer.nameFr.toLowerCase()} : dossier refusé`, en: `${offer.nameEn} lessons: file declined` },
    decision === "approved"
      ? { fr: "Les clients peuvent maintenant vous choisir pour cette langue.", en: "Clients can now choose you for this language." }
      : { fr: note!, en: note! },
    "/lingo/enseigner");
  await audit(c, "lesson_offer." + decision, "teacher_offer", id, { note });
  return c.json({ ok: true });
});

/* ---------------- Settings: languages and questionnaire ---------------- */

adminLessonRoutes.get("/settings", async (c) => {
  requirePermission(c, "catalog.manage");
  const [languages, questions] = await Promise.all([
    c.var.db.execute(sql`SELECT code, name_fr AS "nameFr", name_en AS "nameEn", sort_order AS "sortOrder", active,
      (SELECT count(*)::int FROM teacher_offers o WHERE o.language_code = tl.code AND o.status = 'approved') AS teachers
      FROM teaching_languages tl ORDER BY sort_order, name_fr`),
    c.var.db.execute(sql`SELECT id, audience, kind, prompt_fr AS "promptFr", prompt_en AS "promptEn", options, required, public,
      sort_order AS "sortOrder", active FROM teacher_questions ORDER BY sort_order, created_at`),
  ]);
  return c.json({ languages, questions });
});

const languageSchema = z.object({
  nameFr: z.string().trim().min(2).max(80),
  nameEn: z.string().trim().min(2).max(80),
  sortOrder: z.number().int().min(0).max(10000).default(100),
  active: z.boolean().default(true),
});

adminLessonRoutes.post("/languages", async (c) => {
  requirePermission(c, "catalog.manage");
  const input = await parseBody(c, languageSchema.extend({ code: z.string().trim().toLowerCase().regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/) }));
  const rows = await c.var.db.execute(sql`INSERT INTO teaching_languages (code, name_fr, name_en, sort_order, active)
    VALUES (${input.code}, ${input.nameFr}, ${input.nameEn}, ${input.sortOrder}, ${input.active}) ON CONFLICT (code) DO NOTHING RETURNING code`);
  if (!rows[0]) throw new ApiError(409, "language_exists");
  await audit(c, "teaching_language.created", "teaching_language", input.code, input);
  return c.json({ ok: true }, 201);
});

adminLessonRoutes.patch("/languages/:code", async (c) => {
  requirePermission(c, "catalog.manage");
  const input = await parseBody(c, languageSchema);
  const code = c.req.param("code");
  const rows = await c.var.db.execute(sql`UPDATE teaching_languages SET name_fr = ${input.nameFr}, name_en = ${input.nameEn},
    sort_order = ${input.sortOrder}, active = ${input.active} WHERE code = ${code} RETURNING code`);
  if (!rows[0]) throw new ApiError(404, "language_not_found");
  await audit(c, "teaching_language.updated", "teaching_language", code, input);
  return c.json({ ok: true });
});

const questionSchema = z
  .object({
    audience: z.enum(["all", "native", "non_native"]),
    kind: z.enum(["text", "long_text", "number", "yes_no", "choice", "multi"]),
    promptFr: z.string().trim().min(5).max(500),
    promptEn: z.string().trim().min(5).max(500),
    options: z
      .array(z.object({ value: z.string().trim().min(1).max(40), fr: z.string().trim().min(1).max(120), en: z.string().trim().min(1).max(120) }))
      .max(20)
      .default([]),
    required: z.boolean().default(true),
    public: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(10000).default(100),
    active: z.boolean().default(true),
  })
  .refine((q) => !["choice", "multi"].includes(q.kind) || q.options.length >= 2, { message: "options_required", path: ["options"] });

adminLessonRoutes.post("/questions", async (c) => {
  requirePermission(c, "catalog.manage");
  const q = await parseBody(c, questionSchema);
  const rows = await c.var.db.execute<{ id: string }>(sql`INSERT INTO teacher_questions
    (audience, kind, prompt_fr, prompt_en, options, required, public, sort_order, active)
    VALUES (${q.audience}, ${q.kind}, ${q.promptFr}, ${q.promptEn}, ${JSON.stringify(q.options)}::jsonb, ${q.required}, ${q.public},
            ${q.sortOrder}, ${q.active}) RETURNING id`);
  await audit(c, "teacher_question.created", "teacher_question", rows[0].id, { promptFr: q.promptFr });
  return c.json({ question: rows[0] }, 201);
});

adminLessonRoutes.patch("/questions/:id", async (c) => {
  requirePermission(c, "catalog.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "question_not_found");
  const q = await parseBody(c, questionSchema);
  const rows = await c.var.db.execute(sql`UPDATE teacher_questions SET audience = ${q.audience}, kind = ${q.kind}, prompt_fr = ${q.promptFr},
      prompt_en = ${q.promptEn}, options = ${JSON.stringify(q.options)}::jsonb, required = ${q.required}, public = ${q.public},
      sort_order = ${q.sortOrder}, active = ${q.active}
    WHERE id = ${id} RETURNING id`);
  if (!rows[0]) throw new ApiError(404, "question_not_found");
  await audit(c, "teacher_question.updated", "teacher_question", id, { promptFr: q.promptFr, active: q.active });
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* No exchange of contact details                                      */
/* ------------------------------------------------------------------ */

/** True when the client and the teacher are linked by a language lesson request. */
export async function isLessonPair(db: Database, clientId: string, proId: string) {
  const rows = await db.execute(sql`SELECT 1 FROM lesson_requests lr JOIN service_requests r ON r.id = lr.request_id
    WHERE r.client_id = ${clientId} AND r.pro_id = ${proId} LIMIT 1`);
  return rows.length > 0;
}

const HIDDEN = "[coordonnées masquées]";

/**
 * Lessons take place in NOHIVO (messages, audio or video calls): phone numbers, e-mail addresses
 * and messaging links are hidden in the messages between a learner and their teacher.
 */
export function maskContacts(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, HIDDEN)
    .replace(/\b(?:https?:\/\/)?(?:www\.)?(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|t\.me|m\.me|instagram\.com|facebook\.com|fb\.com|zoom\.us|meet\.google\.com|skype\.com|telegram\.me)\S*/gi, HIDDEN)
    .replace(/(?:\+|00)?\d(?:[\s.\-()]*\d){7,}/g, HIDDEN);
}
