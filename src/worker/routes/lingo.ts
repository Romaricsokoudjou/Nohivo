import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { getSetting } from "../lib/money";
import { notify } from "../lib/notify";
import { audit } from "../lib/audit";
import { withTimeout } from "../lib/smartSearch";
import { converted } from "./lessons";
import { getLingoSplit } from "../lib/lingoSplit";

/**
 * NOHIVO LINGO (Romaric, 2026-12-20): language lessons with real teachers, in their own application.
 *
 * It builds on the language-lessons module: a teacher is a NOHIVO professional profile with one offer per language
 * taught (questionnaire, documents, review by the administration), and a lesson is a service request paid from the
 * NOHIVO wallet. LINGO adds the teacher's languages (mother tongue, languages spoken, languages used to explain),
 * the learner's level (CEFR A1 to C2) and goal, the 5-minute presentation video reviewed by the administration,
 * a suggested hourly rate, and the split of each paid lesson: 85 % teacher, 11 % NOHIVO, 4 % sponsor.
 */
export const lingoRoutes = new Hono<AppEnv>();
export const myLingoRoutes = new Hono<AppEnv>();
export const adminLingoRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;

export const CEFR = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export const GOALS = ["studies_abroad", "work", "travel", "exam", "child", "immigration", "culture"] as const;
export const SPECIALTIES = ["conversation", "grammar", "pronunciation", "exams", "business", "travel", "children"] as const;

/**
 * Suggested hourly rates when LINGO does not yet have enough teachers of a language to compare with,
 * in euro cents (converted to the teacher's currency). Proposed by Claude, adjustable by the administration.
 */
const DEFAULT_BANDS = { start: [400, 800], average: [800, 1500], premium: [1500, 2500] };

const VIDEO_MAX_BYTES = 500 * 1024 * 1024;
const VIDEO_PART_BYTES = 10 * 1024 * 1024;
const VIDEO_MIN_SECONDS = 240;
const VIDEO_MAX_SECONDS = 420;

const codeSchema = z.string().trim().min(2).max(12);

async function activeCodes(db: AppEnv["Variables"]["db"], codes: string[]) {
  if (!codes.length) return;
  const rows = await db.execute<{ code: string }>(sql`SELECT code FROM teaching_languages WHERE active AND code IN (${sql.join(codes.map((x) => sql`${x}`), sql`, `)})`);
  if (rows.length !== new Set(codes).size) throw new ApiError(422, "language_invalid");
}

/* ------------------------------------------------------------------ */
/* Teacher's languages and LINGO profile (/api/v1/me/lingo)            */
/* ------------------------------------------------------------------ */

myLingoRoutes.get("/teacher", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT pp.id AS "proId", pp.display_name AS "displayName", pp.city_id AS "cityId", pp.bio,
           lt.mother_tongue AS "motherTongue", coalesce(lt.spoken, '[]'::jsonb) AS spoken, coalesce(lt.explains_in, '[]'::jsonb) AS "explainsIn"
    FROM pro_profiles pp LEFT JOIN lingo_teachers lt ON lt.pro_id = pp.id WHERE pp.user_id = ${user.id}`);
  return c.json({ teacher: rows[0] ?? null });
});

const teacherSchema = z.object({
  displayName: z.string().trim().min(2).max(160).optional(),
  cityId: z.string().uuid().optional(),
  bio: z.string().trim().max(2000).nullish(),
  motherTongue: codeSchema,
  spoken: z.array(z.object({ code: codeSchema, level: z.enum(CEFR) })).max(12).default([]),
  explainsIn: z.array(codeSchema).min(1).max(8),
});

/**
 * Saves the teacher's languages. A user who is not yet a NOHIVO professional gets a simple professional profile
 * for teaching (name, city), without the NOHIVO WORKERS questionnaire: it stays hidden until a language is approved.
 */
myLingoRoutes.put("/teacher", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, teacherSchema);
  const db = c.var.db;
  const spoken = [...new Map(input.spoken.filter((s) => s.code !== input.motherTongue).map((s) => [s.code, s])).values()];
  const explains = [...new Set(input.explainsIn)];
  await activeCodes(db, [input.motherTongue, ...spoken.map((s) => s.code), ...explains]);
  const proId = await db.transaction(async (tx) => {
    const own = await tx.execute<{ id: string }>(sql`SELECT id FROM pro_profiles WHERE user_id = ${user.id}`);
    let id = own[0]?.id;
    let created = false;
    if (!id) {
      if (!input.cityId) throw new ApiError(422, "city_invalid");
      const city = await tx.execute<{ countryCode: string }>(sql`SELECT country_code AS "countryCode" FROM cities WHERE id = ${input.cityId} AND active`);
      if (!city[0]) throw new ApiError(422, "city_invalid");
      const name = input.displayName ?? [user.firstName, user.lastName].filter(Boolean).join(" ");
      if (name.trim().length < 2) throw new ApiError(422, "display_name_required");
      const slug = `${name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 150) || "prof"}-${randomToken(3)}`;
      const ins = await tx.execute<{ id: string }>(sql`INSERT INTO pro_profiles (user_id, kind, display_name, slug, bio, country_code, city_id,
          offers_home_service, offers_workshop_service)
        VALUES (${user.id}, 'independent', ${name.trim()}, ${slug}, ${input.bio ?? null}, ${city[0].countryCode}, ${input.cityId}, false, false)
        RETURNING id`);
      id = ins[0].id;
      created = true;
      await tx.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${user.id}, 'pro') ON CONFLICT DO NOTHING`);
    } else if (input.bio !== undefined) {
      await tx.execute(sql`UPDATE pro_profiles SET bio = ${input.bio ?? null}, updated_at = now() WHERE id = ${id}`);
    }
    await tx.execute(sql`INSERT INTO lingo_teachers (pro_id, mother_tongue, spoken, explains_in, pro_created)
      VALUES (${id}, ${input.motherTongue}, ${JSON.stringify(spoken)}::jsonb, ${JSON.stringify(explains)}::jsonb, ${created})
      ON CONFLICT (pro_id) DO UPDATE SET mother_tongue = EXCLUDED.mother_tongue, spoken = EXCLUDED.spoken,
        explains_in = EXCLUDED.explains_in, updated_at = now()`);
    return id;
  });
  return c.json({ ok: true, proId });
});

/* ---------------- Learner: language, level and goal ---------------- */

myLingoRoutes.get("/learner", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT mother_tongue AS "motherTongue", target_language AS "targetLanguage", level,
    goal_level AS "goalLevel", goal, hours_per_week AS "hoursPerWeek" FROM lingo_learners WHERE user_id = ${user.id}`);
  return c.json({ learner: rows[0] ?? null });
});

myLingoRoutes.put("/learner", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, z.object({
    motherTongue: codeSchema.nullish(),
    targetLanguage: codeSchema.nullish(),
    level: z.enum(CEFR).nullish(),
    goalLevel: z.enum(CEFR).nullish(),
    goal: z.enum(GOALS).nullish(),
    hoursPerWeek: z.number().int().min(1).max(40).nullish(),
  }));
  await activeCodes(c.var.db, [input.motherTongue, input.targetLanguage].filter((x): x is string => !!x));
  await c.var.db.execute(sql`INSERT INTO lingo_learners (user_id, mother_tongue, target_language, level, goal_level, goal, hours_per_week)
    VALUES (${user.id}, ${input.motherTongue ?? null}, ${input.targetLanguage ?? null}, ${input.level ?? null}, ${input.goalLevel ?? null},
      ${input.goal ?? null}, ${input.hoursPerWeek ?? null})
    ON CONFLICT (user_id) DO UPDATE SET mother_tongue = EXCLUDED.mother_tongue, target_language = EXCLUDED.target_language,
      level = EXCLUDED.level, goal_level = EXCLUDED.goal_level, goal = EXCLUDED.goal, hours_per_week = EXCLUDED.hours_per_week, updated_at = now()`);
  return c.json({ ok: true });
});

/* ---------------- The 5-minute presentation video: script ---------------- */

interface ScriptMinute { minute: number; title: { fr: string; en: string }; howTo: { fr: string; en: string }; lines: string[] }

/** The script in English; it is translated once into each language taught and kept. Brackets are for the teacher to fill. */
const SCRIPT: ScriptMinute[] = [
  { minute: 1, title: { fr: "Qui vous êtes", en: "Who you are" },
    howTo: { fr: "Présentez-vous : votre nom, votre pays, votre langue maternelle et les langues que vous parlez.", en: "Introduce yourself: your name, your country, your mother tongue and the languages you speak." },
    lines: ["Hello, my name is [your name].", "I live in [your country].", "My mother tongue is [your mother tongue].", "I also speak [other languages]."] },
  { minute: 2, title: { fr: "Votre niveau dans la langue", en: "Your level in the language" },
    howTo: { fr: "Montrez que vous parlez naturellement : votre niveau, depuis quand, et comment vous utilisez cette langue.", en: "Show that you speak naturally: your level, since when, and how you use this language." },
    lines: ["I have been speaking this language for [number] years.", "I use it every day to [work, study, talk with family].", "Here is something I love about this language: [your example]."] },
  { minute: 3, title: { fr: "Votre méthode", en: "Your method" },
    howTo: { fr: "Expliquez comment vous enseignez aux débutants, puis aux élèves avancés.", en: "Explain how you teach beginners, then advanced learners." },
    lines: ["With beginners, I start with [simple words, everyday situations].", "With advanced learners, we work on [conversation, writing, exams].", "In every lesson, you speak a lot and I correct you gently."] },
  { minute: 4, title: { fr: "Petite leçon", en: "Mini lesson" },
    howTo: { fr: "Enseignez 5 expressions courantes : dites chacune lentement, expliquez quand l'utiliser et donnez un exemple.", en: "Teach 5 common expressions: say each one slowly, explain when to use it and give an example." },
    lines: ["Now let me teach you five common expressions.", "The first one is: [expression]. We use it when [situation].", "For example: [a short sentence]."] },
  { minute: 5, title: { fr: "Vos cours", en: "Your lessons" },
    howTo: { fr: "Dites à qui s'adressent vos cours, ce que l'élève va réussir, et invitez-le à réserver.", en: "Say who your lessons are for, what the learner will achieve, and invite them to book." },
    lines: ["My lessons are for [beginners, students, professionals, children].", "Together, we will [your goal for the learner].", "Book your first lesson with me on NOHIVO LINGO. See you soon!"] },
];

const M2M = "@cf/meta/m2m100-1.2b";

async function translateLines(env: AppEnv["Bindings"], lines: string[], target: string): Promise<string[] | null> {
  if (!env.AI) return null;
  try {
    const out: string[] = [];
    for (const text of lines) {
      const r = (await withTimeout(env.AI.run(M2M as never, { text, source_lang: "en", target_lang: target } as never), 8000)) as { translated_text?: string };
      const t = r?.translated_text?.trim();
      if (!t) return null;
      out.push(t);
    }
    return out;
  } catch {
    return null;
  }
}

myLingoRoutes.get("/script", async (c) => {
  requireUser(c);
  const { language } = parseQuery(c, z.object({ language: codeSchema }));
  const db = c.var.db;
  const lang = await db.execute<{ code: string }>(sql`SELECT code FROM teaching_languages WHERE code = ${language} AND active`);
  if (!lang[0]) throw new ApiError(422, "language_invalid");
  const english = SCRIPT.map((m) => ({ minute: m.minute, title: m.title, howTo: m.howTo, lines: m.lines, english: m.lines }));
  if (language === "en") return c.json({ script: english, translated: true });
  const cached = await db.execute<{ body: typeof english }>(sql`SELECT body FROM lingo_scripts WHERE language_code = ${language}`);
  if (cached[0]) return c.json({ script: cached[0].body, translated: true });
  const all = SCRIPT.flatMap((m) => m.lines);
  const done = await translateLines(c.env, all, language);
  if (!done) return c.json({ script: english, translated: false });
  let i = 0;
  const body = SCRIPT.map((m) => ({ minute: m.minute, title: m.title, howTo: m.howTo, english: m.lines, lines: m.lines.map(() => done[i++]) }));
  await db.execute(sql`INSERT INTO lingo_scripts (language_code, body) VALUES (${language}, ${JSON.stringify(body)}::jsonb) ON CONFLICT DO NOTHING`);
  return c.json({ script: body, translated: true });
});

/* ---------------- The 5-minute presentation video: upload in parts ---------------- */

interface OwnVideoOffer { id: string; videoKey: string | null; uploadId: string | null; videoStatus: string }

async function ownVideoOffer(c: Ctx): Promise<OwnVideoOffer> {
  const user = requireUser(c);
  const id = c.req.param("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "offer_not_found");
  const rows = await c.var.db.execute(sql`SELECT o.id, o.video_key AS "videoKey", o.video_upload_id AS "uploadId", o.video_status AS "videoStatus"
    FROM teacher_offers o JOIN pro_profiles pp ON pp.id = o.pro_id WHERE o.id = ${id} AND pp.user_id = ${user.id}`);
  const offer = rows[0] as unknown as OwnVideoOffer | undefined;
  if (!offer) throw new ApiError(404, "offer_not_found");
  return offer;
}

function bucket(c: Ctx) {
  // Videos are too large for the database: they need the R2 file storage of the Cloudflare account.
  if (!c.env.FILES) throw new ApiError(503, "video_storage_unavailable");
  return c.env.FILES;
}

myLingoRoutes.post("/offers/:id/video/start", async (c) => {
  const files = bucket(c);
  const offer = await ownVideoOffer(c);
  const input = await parseBody(c, z.object({
    size: z.number().int().positive().max(VIDEO_MAX_BYTES),
    seconds: z.number().min(VIDEO_MIN_SECONDS).max(VIDEO_MAX_SECONDS),
    type: z.string().regex(/^video\/[a-z0-9.+-]+$/i),
  }));
  const ext = input.type.includes("quicktime") ? "mov" : input.type.includes("webm") ? "webm" : "mp4";
  const key = `lingo/videos/${offer.id}/${randomToken(12)}.${ext}`;
  const upload = await files.createMultipartUpload(key, { httpMetadata: { contentType: input.type } });
  await c.var.db.execute(sql`UPDATE teacher_offers SET video_upload_id = ${upload.uploadId}, video_size = ${input.size},
    video_seconds = ${Math.round(input.seconds)}, updated_at = now() WHERE id = ${offer.id}`);
  return c.json({ key, uploadId: upload.uploadId, partSize: VIDEO_PART_BYTES });
});

myLingoRoutes.put("/offers/:id/video/part", async (c) => {
  const files = bucket(c);
  const offer = await ownVideoOffer(c);
  const { key, uploadId, part } = parseQuery(c, z.object({ key: z.string().max(200), uploadId: z.string().max(1000), part: z.coerce.number().int().min(1).max(60) }));
  if (uploadId !== offer.uploadId || !key.startsWith(`lingo/videos/${offer.id}/`)) throw new ApiError(409, "video_upload_unknown");
  const body = await c.req.arrayBuffer();
  if (!body.byteLength || body.byteLength > VIDEO_PART_BYTES) throw new ApiError(422, "file_too_large");
  const uploaded = await files.resumeMultipartUpload(key, uploadId).uploadPart(part, body);
  return c.json({ partNumber: uploaded.partNumber, etag: uploaded.etag });
});

myLingoRoutes.post("/offers/:id/video/complete", async (c) => {
  const files = bucket(c);
  const offer = await ownVideoOffer(c);
  const { key, uploadId, parts } = await parseBody(c, z.object({
    key: z.string().max(200), uploadId: z.string().max(1000),
    parts: z.array(z.object({ partNumber: z.number().int().min(1).max(60), etag: z.string().max(200) })).min(1).max(60),
  }));
  if (uploadId !== offer.uploadId || !key.startsWith(`lingo/videos/${offer.id}/`)) throw new ApiError(409, "video_upload_unknown");
  const object = await files.resumeMultipartUpload(key, uploadId).complete(parts.sort((a, b) => a.partNumber - b.partNumber));
  if (object.size > VIDEO_MAX_BYTES) {
    await files.delete(key);
    throw new ApiError(422, "file_too_large");
  }
  const db = c.var.db;
  await db.execute(sql`UPDATE teacher_offers SET video_key = ${key}, video_upload_id = NULL, video_size = ${object.size}, video_status = 'pending',
    video_note = NULL, video_uploaded_at = now(), video_reviewed_by = NULL, video_reviewed_at = NULL, updated_at = now() WHERE id = ${offer.id}`);
  if (offer.videoKey && offer.videoKey !== key) await files.delete(offer.videoKey);
  return c.json({ ok: true, videoStatus: "pending" });
});

/** Streams a stored video, with ranges so the player can jump forward. */
async function streamVideo(c: Ctx, key: string) {
  const files = bucket(c);
  const range = c.req.header("range");
  const m = range && /^bytes=(\d+)-(\d*)$/.exec(range);
  if (m) {
    const head = await files.head(key);
    if (!head) throw new ApiError(404, "video_not_found");
    const start = Number(m[1]);
    const end = Math.min(m[2] ? Number(m[2]) : start + 2 * 1024 * 1024 - 1, head.size - 1);
    if (start >= head.size || end < start) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${head.size}` } });
    const part = await files.get(key, { range: { offset: start, length: end - start + 1 } });
    if (!part) throw new ApiError(404, "video_not_found");
    return new Response(part.body, { status: 206, headers: {
      "Content-Type": head.httpMetadata?.contentType ?? "video/mp4", "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${head.size}`, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600",
    } });
  }
  const object = await files.get(key);
  if (!object) throw new ApiError(404, "video_not_found");
  return new Response(object.body, { headers: {
    "Content-Type": object.httpMetadata?.contentType ?? "video/mp4", "Content-Length": String(object.size), "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
  } });
}

myLingoRoutes.get("/offers/:id/video", async (c) => {
  const offer = await ownVideoOffer(c);
  if (!offer.videoKey) throw new ApiError(404, "video_not_found");
  return streamVideo(c, offer.videoKey);
});

/* ------------------------------------------------------------------ */
/* Public                                                              */
/* ------------------------------------------------------------------ */

/** The approved video of an approved teacher, shown on the public profile. */
lingoRoutes.get("/offers/:id/video", async (c) => {
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "video_not_found");
  const rows = await c.var.db.execute<{ key: string }>(sql`SELECT o.video_key AS key FROM teacher_offers o
    JOIN pro_profiles pp ON pp.id = o.pro_id JOIN users u ON u.id = pp.user_id
    WHERE o.id = ${id} AND o.status = 'approved' AND o.video_status = 'approved' AND o.video_key IS NOT NULL AND pp.published AND u.status = 'active'`);
  if (!rows[0]) throw new ApiError(404, "video_not_found");
  return streamVideo(c, rows[0].key);
});

/**
 * Suggested hourly rate for a language: from the rates of the approved teachers of that language when there are
 * enough of them (5 or more), otherwise from default bands. The teacher stays free to choose.
 */
lingoRoutes.get("/price-advice", async (c) => {
  const p = parseQuery(c, z.object({ language: codeSchema, currency: z.string().length(3) }));
  const db = c.var.db;
  const currency = p.currency.toUpperCase();
  const rates = await db.execute<{ rate: number | null }>(sql`SELECT ${converted(sql`o.hourly_rate_minor`, sql`o.currency_code`, currency)} AS rate
    FROM teacher_offers o WHERE o.language_code = ${p.language} AND o.status = 'approved'`);
  const values = rates.map((r) => Number(r.rate)).filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  const q = (f: number) => values[Math.min(values.length - 1, Math.max(0, Math.round(f * (values.length - 1))))];
  const split = await getLingoSplit(db);
  if (values.length >= 5) {
    return c.json({ source: "market", teachers: values.length, currency, split,
      bands: { start: [q(0.1), q(0.4)], average: [q(0.25), q(0.75)], premium: [q(0.75), q(0.95)] } });
  }
  const bands = await getSetting(db, "lingo_price_bands_eur", DEFAULT_BANDS);
  const conv = async (cents: number) => {
    const [r] = await db.execute<{ v: number | null }>(sql`SELECT ${converted(sql`${cents}::numeric`, sql`'EUR'`, currency)} AS v`);
    return r?.v === null || r?.v === undefined ? null : Number(r.v);
  };
  const out: Record<string, [number | null, number | null]> = {};
  for (const [k, [a, b]] of Object.entries(bands)) out[k] = [await conv(a), await conv(b)];
  return c.json({ source: "default", teachers: values.length, currency, split, bands: out });
});

/* ------------------------------------------------------------------ */
/* Administration: the presentation video                              */
/* ------------------------------------------------------------------ */

adminLingoRoutes.use(async (c, next) => {
  const user = requireUser(c);
  if (!user.adminRole) throw new ApiError(403, "forbidden");
  await next();
});

adminLingoRoutes.get("/offers/:id/video", async (c) => {
  requirePermission(c, "pros.verify", "lingo.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "video_not_found");
  const rows = await c.var.db.execute<{ key: string | null }>(sql`SELECT video_key AS key FROM teacher_offers WHERE id = ${id}`);
  if (!rows[0]?.key) throw new ApiError(404, "video_not_found");
  return streamVideo(c, rows[0].key);
});

adminLingoRoutes.post("/offers/:id/video-decision", async (c) => {
  const actor = requirePermission(c, "pros.verify", "lingo.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "offer_not_found");
  const { decision, note } = await parseBody(c, z.object({ decision: z.enum(["approved", "rejected"]), note: z.string().trim().max(1000).optional() }));
  if (decision === "rejected" && !note) throw new ApiError(422, "reason_required");
  const db = c.var.db;
  const rows = await db.execute<{ userId: string; nameFr: string; nameEn: string }>(sql`
    UPDATE teacher_offers o SET video_status = ${decision}, video_note = ${note ?? null}, video_reviewed_by = ${actor.id}, video_reviewed_at = now(), updated_at = now()
    FROM pro_profiles pp, teaching_languages tl
    WHERE o.id = ${id} AND o.video_status = 'pending' AND pp.id = o.pro_id AND tl.code = o.language_code
    RETURNING pp.user_id AS "userId", tl.name_fr AS "nameFr", tl.name_en AS "nameEn"`);
  const offer = rows[0];
  if (!offer) throw new ApiError(409, "not_pending");
  await notify(db, offer.userId, "lingo.video_" + decision,
    decision === "approved"
      ? { fr: `Vidéo de présentation validée (${offer.nameFr.toLowerCase()})`, en: `Presentation video approved (${offer.nameEn})` }
      : { fr: `Vidéo de présentation à refaire (${offer.nameFr.toLowerCase()})`, en: `Presentation video to redo (${offer.nameEn})` },
    decision === "approved"
      ? { fr: "Les élèves la voient sur votre profil.", en: "Learners see it on your profile." }
      : { fr: note!, en: note! },
    "/lingo/enseigner");
  await audit(c, "lingo_video." + decision, "teacher_offer", id, { note });
  return c.json({ ok: true });
});
