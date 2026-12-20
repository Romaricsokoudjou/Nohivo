import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { notify } from "../lib/notify";
import { audit } from "../lib/audit";
import { MAX_BANNER_BYTES, readImage } from "../lib/images";
import { putObject } from "../lib/storage";
import { randomToken, sha256Hex } from "../lib/crypto";
import { move, platformWalletId, walletId } from "../lib/wallet";
import { normalize } from "../lib/smartQuery";
import {
  computeInterests, endCampaign, interestList, MIN_INTEREST_AUDIENCE, pgArray, PRICING, SOURCES,
  type Placement,
} from "../lib/ads";

/**
 * NOHIVO ADS (see lib/ads.ts).
 * - /ads: the ads a screen shows (home banners, feed, search results), clicks, « Masquer », « Signaler ».
 * - /me/ads: the person's choices (Paramètres › Publicités) and the advertiser space (create, follow, pause, extend, stop).
 * - /admin/ads: validation of every ad before it runs, prices per country, revenue.
 */
export const adsRoutes = new Hono<AppEnv>();
export const myAdsRoutes = new Hono<AppEnv>();
export const adminAdsRoutes = new Hono<AppEnv>();
type Ctx = Context<AppEnv>;

const REPORTS_BEFORE_ALERT = 2;
const REPORT_REASONS = ["scam", "shocking", "false", "annoying", "other"] as const;
const LINK_RE = /^\/(?!\/)[A-Za-z0-9\-._~/?=&%#+:@]*$/;

const lang = (c: Ctx): "fr" | "en" => (c.var.user?.language === "en" ? "en" : "fr");
const uuid = z.string().uuid();

/** Who saw or clicked, for counting once per day: the account, or a fingerprint of the address (never the address). */
async function viewerKey(c: Ctx): Promise<string> {
  if (c.var.user) return `u:${c.var.user.id}`;
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  return `a:${(await sha256Hex(`${ip}|${c.req.header("user-agent") ?? ""}`)).slice(0, 40)}`;
}

async function adminsWith(db: Database, permission: string) {
  return (await db.execute(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions ap ON ap.role_id = u.admin_role_id
    WHERE ap.permission = ${permission} AND u.status = 'active'`)) as unknown as { id: string }[];
}

/* ---------------- Ads shown to people ---------------- */

type Served = {
  id: string; title: string; body: string | null; imageKey: string | null; link: string; pricing: string; advertiserId: string;
  unit: number; daily: number; today: string; keyword: string | null; matched: string[]; cityName: string | null; countryName: string;
  advertiserName: string; advertiserAvatar: string | null;
};

adsRoutes.get("/serve", async (c) => {
  const q = parseQuery(c, z.object({
    placement: z.enum(["home", "feed", "search"]),
    q: z.string().max(200).optional(),
    n: z.coerce.number().int().min(1).max(3).default(1),
  }));
  const user = c.var.user;
  const db = c.var.db;
  const [me] = user
    ? ((await db.execute(sql`SELECT ads_consent AS consent, ads_sources AS sources FROM users WHERE id = ${user.id}`)) as unknown as { consent: boolean | null; sources: Record<string, boolean> }[])
    : [];
  const country = (user?.countryCode ?? c.req.header("cf-ipcountry") ?? "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return c.json({ ads: [] });
  const city = user && me?.sources?.place !== false ? user.cityId : null;
  const consent = me?.consent === true;
  const words = q.q ? normalize(q.q) : null;
  const fr = lang(c) === "fr";

  const rows = (await db.execute(sql`
    SELECT * FROM (
      SELECT cp.id, cp.title, cp.body, cp.image_key AS "imageKey", cp.link, cp.pricing, cp.advertiser_id AS "advertiserId",
             cp.unit_price_minor::float8 AS unit, cp.daily_budget_minor::float8 AS daily,
             (now() AT TIME ZONE co.timezone)::date::text AS today,
             cardinality(cp.interests) = 0 AND cardinality(cp.keywords) = 0 AS broad,
             ${words ? sql`(SELECT k FROM unnest(cp.keywords) k WHERE ${` ${words} `} LIKE '% ' || k || ' %' OR ${words} LIKE k || '%' LIMIT 1)` : sql`NULL::text`} AS keyword,
             ${consent && user ? sql`ARRAY(SELECT i.interest FROM ad_user_interests i WHERE i.user_id = ${user.id} AND NOT i.blocked AND i.interest = ANY (cp.interests))` : sql`'{}'::text[]`} AS matched,
             CASE WHEN cardinality(cp.city_ids) > 0 THEN (SELECT ci.name FROM cities ci WHERE ci.id = ${city}::uuid) END AS "cityName",
             ${fr ? sql`co.name_fr` : sql`co.name_en`} AS "countryName",
             coalesce(pp.display_name, adv.first_name || ' ' || adv.last_name) AS "advertiserName", adv.avatar_key AS "advertiserAvatar"
      FROM ad_campaigns cp
      JOIN countries co ON co.code = cp.country_code
      JOIN users adv ON adv.id = cp.advertiser_id AND adv.status = 'active'
      LEFT JOIN LATERAL (SELECT display_name FROM pro_profiles WHERE user_id = adv.id LIMIT 1) pp ON true
      WHERE cp.status = 'active' AND cp.placement = ${q.placement} AND cp.country_code = ${country}
        AND cp.starts_at <= now() AND cp.ends_at > now() AND cp.spent_minor < cp.reserved_minor
        AND (cardinality(cp.city_ids) = 0 OR ${city}::uuid = ANY (cp.city_ids))
        ${user ? sql`AND NOT EXISTS (SELECT 1 FROM ad_hidden h WHERE h.user_id = ${user.id} AND h.campaign_id = cp.id)` : sql``}
        AND coalesce((SELECT d.spent_minor FROM ad_daily_stats d WHERE d.campaign_id = cp.id AND d.day = (now() AT TIME ZONE co.timezone)::date), 0) < cp.daily_budget_minor
    ) x
    WHERE broad OR keyword IS NOT NULL OR cardinality(matched) > 0
    ORDER BY (keyword IS NOT NULL) DESC, random()
    LIMIT ${q.n}`)) as unknown as Served[];

  if (!rows.length) return c.json({ ads: [] });
  const viewer = await viewerKey(c);
  const labels = rows.some((r) => r.matched.length) ? new Map((await interestList(db, lang(c))).map((i) => [i.code, i.label])) : new Map<string, string>();
  for (const ad of rows) if (ad.advertiserId !== user?.id) await countEvent(db, ad.id, viewer, ad.today, "view", ad.pricing, ad.unit, ad.daily);
  return c.json({
    ads: rows.map((r) => ({
      id: r.id, title: r.title, body: r.body, imageKey: r.imageKey, link: r.link,
      advertiser: { name: r.advertiserName, avatarKey: r.advertiserAvatar },
      why: [
        ...(r.keyword ? [fr ? `Vous avez cherché « ${r.keyword} »` : `You searched for “${r.keyword}”`] : []),
        ...r.matched.map((m) => (fr ? `Centre d'intérêt : ${labels.get(m) ?? m}` : `Interest: ${labels.get(m) ?? m}`)),
        r.cityName ? (fr ? `Vous êtes à ${r.cityName}` : `You are in ${r.cityName}`) : (fr ? `Vous êtes au ${r.countryName}` : `You are in ${r.countryName}`),
      ],
    })),
  });
});

/**
 * Counts a view or a click once per person, per ad and per day, and takes its price from the budget:
 * a thousandth of the price per view, the price per click, or the day's price at the first view of the day.
 */
async function countEvent(db: Database, id: string, viewer: string, day: string, kind: "view" | "click", pricing: string, unit: number, daily: number) {
  await db.transaction(async (tx) => {
    const fresh = await tx.execute(sql`INSERT INTO ad_events (campaign_id, viewer, day, kind) VALUES (${id}, ${viewer}, ${day}::date, ${kind})
      ON CONFLICT DO NOTHING RETURNING 1`);
    if (!fresh.length) return;
    const views = kind === "view" ? 1 : 0;
    const clicks = kind === "click" ? 1 : 0;
    let cost = kind === "view" && pricing === "views" ? unit / 1000 : kind === "click" && pricing === "click" ? unit : 0;
    const [d] = (await tx.execute(sql`INSERT INTO ad_daily_stats (campaign_id, day, impressions, clicks, spent_minor)
        VALUES (${id}, ${day}::date, ${views}, ${clicks}, ${pricing === "day" ? daily : cost})
      ON CONFLICT (campaign_id, day) DO UPDATE SET impressions = ad_daily_stats.impressions + ${views},
        clicks = ad_daily_stats.clicks + ${clicks}, spent_minor = ad_daily_stats.spent_minor + ${pricing === "day" ? 0 : cost}
      RETURNING (xmax = 0) AS inserted`)) as unknown as { inserted: boolean }[];
    if (pricing === "day") cost = d?.inserted ? daily : 0;
    await tx.execute(sql`UPDATE ad_campaigns SET impressions = impressions + ${views}, clicks = clicks + ${clicks},
        spent_minor = least(reserved_minor, spent_minor + ${cost}), updated_at = now() WHERE id = ${id}`);
  });
}

adsRoutes.post("/:id/click", async (c) => {
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "ad_not_found");
  const db = c.var.db;
  const [ad] = (await db.execute(sql`SELECT cp.link, cp.status, cp.pricing, cp.advertiser_id AS "advertiserId",
      cp.unit_price_minor::float8 AS unit, cp.daily_budget_minor::float8 AS daily, (now() AT TIME ZONE co.timezone)::date::text AS today
    FROM ad_campaigns cp JOIN countries co ON co.code = cp.country_code WHERE cp.id = ${id}`)) as unknown as
    { link: string; status: string; pricing: string; advertiserId: string; unit: number; daily: number; today: string }[];
  if (!ad) throw new ApiError(404, "ad_not_found");
  if (ad.status === "active" && ad.advertiserId !== c.var.user?.id) {
    await countEvent(db, id, await viewerKey(c), ad.today, "click", ad.pricing, ad.unit, ad.daily);
  }
  return c.json({ link: ad.link });
});

adsRoutes.post("/:id/hide", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "ad_not_found");
  await c.var.db.execute(sql`INSERT INTO ad_hidden (user_id, campaign_id) SELECT ${user.id}, id FROM ad_campaigns WHERE id = ${id} ON CONFLICT DO NOTHING`);
  return c.json({ ok: true });
});

adsRoutes.post("/:id/report", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "ad_not_found");
  const { reason } = await parseBody(c, z.object({ reason: z.enum(REPORT_REASONS) }));
  const db = c.var.db;
  const [ad] = (await db.execute(sql`SELECT title FROM ad_campaigns WHERE id = ${id}`)) as unknown as { title: string }[];
  if (!ad) throw new ApiError(404, "ad_not_found");
  const fresh = await db.execute(sql`INSERT INTO ad_reports (campaign_id, user_id, reason) VALUES (${id}, ${user.id}, ${reason}) ON CONFLICT DO NOTHING RETURNING 1`);
  await db.execute(sql`INSERT INTO ad_hidden (user_id, campaign_id) VALUES (${user.id}, ${id}) ON CONFLICT DO NOTHING`);
  if (fresh.length) {
    const [{ n }] = (await db.execute(sql`SELECT count(*)::int AS n FROM ad_reports WHERE campaign_id = ${id}`)) as unknown as { n: number }[];
    // House rule: from the second report the ad shows in red to the administration, which is told; nothing happens by itself.
    if (n === REPORTS_BEFORE_ALERT) {
      for (const a of await adminsWith(db, "ads.manage")) {
        await notify(db, a.id, "ads.reported", { fr: `Pub signalée 2 fois : ${ad.title}`, en: `Ad reported twice: ${ad.title}` }, null, "/admin/publicites");
      }
    }
  }
  return c.json({ ok: true });
});

/* ---------------- Paramètres › Publicités ---------------- */

async function mySettings(c: Ctx, userId: string) {
  const db = c.var.db;
  const [me] = (await db.execute(sql`SELECT ads_consent AS consent, ads_sources AS sources,
      (SELECT count(*)::int FROM ad_hidden WHERE user_id = ${userId}) AS hidden
    FROM users WHERE id = ${userId}`)) as unknown as { consent: boolean | null; sources: Record<string, boolean>; hidden: number }[];
  const mine = (await db.execute(sql`SELECT interest, blocked FROM ad_user_interests WHERE user_id = ${userId} ORDER BY blocked, score DESC`)) as unknown as { interest: string; blocked: boolean }[];
  const labels = new Map((await interestList(db, lang(c))).map((i) => [i.code, i.label]));
  return {
    consent: me?.consent ?? null,
    sources: Object.fromEntries(SOURCES.map((s) => [s, me?.sources?.[s] !== false])),
    interests: mine.map((i) => ({ code: i.interest, label: labels.get(i.interest) ?? i.interest, blocked: i.blocked })),
    hidden: me?.hidden ?? 0,
  };
}

myAdsRoutes.get("/settings", async (c) => {
  const user = requireUser(c);
  return c.json(await mySettings(c, user.id));
});

myAdsRoutes.put("/consent", async (c) => {
  const user = requireUser(c);
  const { consent } = await parseBody(c, z.object({ consent: z.boolean() }));
  await c.var.db.execute(sql`UPDATE users SET ads_consent = ${consent}, ads_consent_at = now(), updated_at = now() WHERE id = ${user.id}`);
  // A yes takes effect at once; a no forgets the interests at once.
  await computeInterests(c.var.db, user.id);
  return c.json(await mySettings(c, user.id));
});

myAdsRoutes.put("/sources", async (c) => {
  const user = requireUser(c);
  const body = await parseBody(c, z.object(Object.fromEntries(SOURCES.map((s) => [s, z.boolean().optional()]))));
  const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => typeof v === "boolean"));
  await c.var.db.execute(sql`UPDATE users SET ads_sources = ads_sources || ${JSON.stringify(patch)}::jsonb, updated_at = now() WHERE id = ${user.id}`);
  await computeInterests(c.var.db, user.id);
  return c.json(await mySettings(c, user.id));
});

myAdsRoutes.post("/interests/:code/remove", async (c) => {
  const user = requireUser(c);
  const code = c.req.param("code").slice(0, 40);
  await c.var.db.execute(sql`INSERT INTO ad_user_interests (user_id, interest, blocked) VALUES (${user.id}, ${code}, true)
    ON CONFLICT (user_id, interest) DO UPDATE SET blocked = true, score = 0, updated_at = now()`);
  return c.json(await mySettings(c, user.id));
});

myAdsRoutes.post("/interests/:code/restore", async (c) => {
  const user = requireUser(c);
  await c.var.db.execute(sql`DELETE FROM ad_user_interests WHERE user_id = ${user.id} AND interest = ${c.req.param("code").slice(0, 40)} AND blocked`);
  await computeInterests(c.var.db, user.id);
  return c.json(await mySettings(c, user.id));
});

/** « Effacer mon historique publicitaire »: interests and hidden ads are forgotten; the yes or no stays. */
myAdsRoutes.post("/clear", async (c) => {
  const user = requireUser(c);
  await c.var.db.execute(sql`DELETE FROM ad_user_interests WHERE user_id = ${user.id}`);
  await c.var.db.execute(sql`DELETE FROM ad_hidden WHERE user_id = ${user.id}`);
  return c.json(await mySettings(c, user.id));
});

/* ---------------- NOHIVO ADS: the advertiser space ---------------- */

type Rate = { country: string; name: string; currency: string; click: number; views: number; homeDay: number };

async function rates(db: Database, fr: boolean, country?: string) {
  return (await db.execute(sql`SELECT r.country_code AS country, ${fr ? sql`co.name_fr` : sql`co.name_en`} AS name, co.currency_code AS currency,
      r.click_minor::float8 AS click, r.views_minor::float8 AS views, r.home_day_minor::float8 AS "homeDay"
    FROM ad_rates r JOIN countries co ON co.code = r.country_code
    WHERE r.active AND co.active ${country ? sql`AND r.country_code = ${country}` : sql``}
    ORDER BY (r.country_code = ${country ?? ""}) DESC, name`)) as unknown as Rate[];
}

async function audience(db: Database, country: string, cityIds: string[], interests: string[]) {
  const [{ n }] = (await db.execute(sql`SELECT count(*)::int AS n FROM users u
    WHERE u.status = 'active' AND u.deleted_at IS NULL AND u.country_code = ${country}
      ${cityIds.length ? sql`AND u.city_id = ANY (${pgArray(cityIds)}::uuid[])` : sql``}
      ${interests.length ? sql`AND u.ads_consent AND EXISTS (SELECT 1 FROM ad_user_interests i WHERE i.user_id = u.id AND NOT i.blocked
        AND i.interest = ANY (${pgArray(interests)}::text[]))` : sql``}`)) as unknown as { n: number }[];
  return n;
}

/** Smallest budget per day: 20 clicks in search, 2 000 views in the feed. A home banner costs its day price per city. */
function minDaily(placement: Placement, unit: number) {
  return placement === "search" ? unit * 20 : placement === "feed" ? unit * 2 : unit;
}

myAdsRoutes.get("/options", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const fr = lang(c) === "fr";
  const [{ handle }] = (await db.execute(sql`SELECT coalesce(handle, lower(member_id)) AS handle FROM users WHERE id = ${user.id}`)) as unknown as { handle: string }[];
  const wallets = (await db.execute(sql`SELECT currency_code AS currency, (balance_minor + bonus_minor + commission_minor + place_minor)::float8 AS balance FROM wallets WHERE user_id = ${user.id}`)) as unknown as { currency: string; balance: number }[];
  return c.json({
    rates: await rates(db, fr, user.countryCode),
    interests: await interestList(db, lang(c)),
    wallets,
    defaultLink: `/u/${handle}`,
    canAdvertise: !!user.emailVerifiedAt,
    minAudience: MIN_INTEREST_AUDIENCE,
  });
});

const targetSchema = z.object({
  country: z.string().trim().length(2).transform((s) => s.toUpperCase()),
  cityIds: z.array(uuid).max(10).default([]),
  interests: z.array(z.string().max(40)).max(5).default([]),
});

myAdsRoutes.post("/estimate", async (c) => {
  requireUser(c);
  const t = await parseBody(c, targetSchema);
  return c.json({ audience: await audience(c.var.db, t.country, t.cityIds, t.interests), minAudience: MIN_INTEREST_AUDIENCE });
});

const createSchema = targetSchema.extend({
  // "feed" ads ended with the news feed (2026-12-20): new ones go on the home page or in search.
  placement: z.enum(["home", "search"]),
  title: z.string().trim().min(3).max(70),
  body: z.string().trim().max(160).nullable().optional(),
  link: z.string().trim().max(300).nullable().optional(),
  keywords: z.array(z.string().trim().min(2).max(40)).max(10).default([]),
  dailyBudget: z.number().int().positive().optional(),
  days: z.number().int().min(1).max(90),
});

myAdsRoutes.post("/campaigns", async (c) => {
  const user = requireUser(c);
  if (!user.emailVerifiedAt) throw new ApiError(403, "email_not_verified");
  const db = c.var.db;
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ApiError(422, "invalid_body");
  let raw: unknown;
  try { raw = JSON.parse(String(form.get("data") ?? "")); } catch { throw new ApiError(422, "invalid_body"); }
  const parsed = createSchema.safeParse(raw);
  if (!parsed.success) throw new ApiError(422, "invalid_body");
  const b = parsed.data;

  const [rate] = await rates(db, true, b.country);
  if (!rate) throw new ApiError(422, "ads_country_closed");
  if (b.cityIds.length) {
    const [{ n }] = (await db.execute(sql`SELECT count(*)::int AS n FROM cities WHERE country_code = ${b.country} AND id = ANY (${pgArray(b.cityIds)}::uuid[])`)) as unknown as { n: number }[];
    if (n !== new Set(b.cityIds).size) throw new ApiError(422, "invalid_city");
  }
  if (b.placement === "home" && !b.cityIds.length) throw new ApiError(422, "city_required");
  const known = new Set((await interestList(db, "fr")).map((i) => i.code));
  const interests = [...new Set(b.interests)].filter((i) => known.has(i));
  const keywords = b.placement === "search" ? [...new Set(b.keywords.map((k) => normalize(k)).filter((k) => k.length >= 2))] : [];
  if (interests.length && (await audience(db, b.country, b.cityIds, interests)) < MIN_INTEREST_AUDIENCE) throw new ApiError(422, "audience_too_small");

  const [{ handle }] = (await db.execute(sql`SELECT coalesce(handle, lower(member_id)) AS handle FROM users WHERE id = ${user.id}`)) as unknown as { handle: string }[];
  const link = b.link?.trim() || `/u/${handle}`;
  if (!(LINK_RE.test(link) || (/^https:\/\/[^\s/]+\.[^\s]+$/.test(link) && URL.canParse(link)))) throw new ApiError(422, "invalid_link");

  const pricing = PRICING[b.placement];
  const unit = pricing === "click" ? rate.click : pricing === "views" ? rate.views : rate.homeDay;
  const daily = b.placement === "home" ? unit * b.cityIds.length : (b.dailyBudget ?? 0);
  if (daily < minDaily(b.placement, unit)) throw new ApiError(422, "budget_too_small");
  const total = daily * b.days;
  if (!Number.isSafeInteger(total)) throw new ApiError(422, "invalid_amount");

  let imageKey: string | null = null;
  const file = form.get("file");
  if (file && typeof file !== "string" && file.size > 0) {
    const img = await readImage(c, MAX_BANNER_BYTES);
    imageKey = `public/ads/${user.id}/${randomToken(12)}.${img.ext}`;
    await putObject(c.env, db, imageKey, img.file);
  }

  const id = await db.transaction(async (tx) => {
    const [row] = (await tx.execute(sql`INSERT INTO ad_campaigns (advertiser_id, placement, pricing, title, body, image_key, link, country_code,
        city_ids, interests, keywords, currency_code, unit_price_minor, daily_budget_minor, days, reserved_minor)
      VALUES (${user.id}, ${b.placement}, ${pricing}, ${b.title}, ${b.body || null}, ${imageKey}, ${link}, ${b.country},
        ${pgArray(b.cityIds)}::uuid[], ${pgArray(interests)}::text[], ${pgArray(keywords)}::text[], ${rate.currency}, ${unit}, ${daily}, ${b.days}, ${total})
      RETURNING id`)) as unknown as { id: string }[];
    const note = `NOHIVO ADS · ${b.title}`.slice(0, 140);
    await move(tx, await walletId(tx, user.id, rate.currency), -total, "ad_payment", { note, actorId: user.id });
    await move(tx, await platformWalletId(tx, rate.currency), total, "ad_payment", { note, counterpartyId: user.id });
    return row.id;
  });
  for (const a of await adminsWith(db, "ads.manage")) {
    await notify(db, a.id, "ads.pending", { fr: `Pub à valider : ${b.title}`, en: `Ad to review: ${b.title}` }, null, "/admin/publicites");
  }
  return c.json({ id }, 201);
});

const campaignColumns = sql`cp.id, cp.placement, cp.pricing, cp.status, cp.title, cp.body, cp.image_key AS "imageKey", cp.link,
  cp.country_code AS country, cp.currency_code AS currency, cp.unit_price_minor::float8 AS unit, cp.daily_budget_minor::float8 AS daily,
  cp.days, cp.reserved_minor::float8 AS reserved, ceil(cp.spent_minor)::float8 AS spent, cp.refunded_minor::float8 AS refunded,
  cp.impressions, cp.clicks, cp.starts_at AS "startsAt", cp.ends_at AS "endsAt", cp.reject_reason AS "rejectReason", cp.created_at AS "createdAt",
  cp.interests, cp.keywords,
  (SELECT coalesce(json_agg(ci.name ORDER BY ci.name), '[]'::json) FROM cities ci WHERE ci.id = ANY (cp.city_ids)) AS cities`;

myAdsRoutes.get("/campaigns", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT ${campaignColumns} FROM ad_campaigns cp WHERE cp.advertiser_id = ${user.id} ORDER BY cp.created_at DESC LIMIT 100`);
  return c.json({ campaigns: rows });
});

async function myCampaign(c: Ctx, id: string) {
  const user = requireUser(c);
  if (!uuid.safeParse(id).success) throw new ApiError(404, "ad_not_found");
  const [row] = (await c.var.db.execute(sql`SELECT ${campaignColumns} FROM ad_campaigns cp WHERE cp.id = ${id} AND cp.advertiser_id = ${user.id}`)) as unknown as Record<string, unknown>[];
  if (!row) throw new ApiError(404, "ad_not_found");
  return { user, row: row as Record<string, unknown> & { status: string; title: string; currency: string; daily: number; days: number } };
}

myAdsRoutes.get("/campaigns/:id", async (c) => {
  const { row } = await myCampaign(c, c.req.param("id"));
  const days = await c.var.db.execute(sql`SELECT day::text AS day, impressions, clicks, ceil(spent_minor)::float8 AS spent
    FROM ad_daily_stats WHERE campaign_id = ${row.id as string} ORDER BY day DESC LIMIT 90`);
  return c.json({ campaign: row, days });
});

myAdsRoutes.post("/campaigns/:id/pause", async (c) => {
  const { row } = await myCampaign(c, c.req.param("id"));
  if (row.status !== "active") throw new ApiError(409, "ad_not_active");
  await c.var.db.execute(sql`UPDATE ad_campaigns SET status = 'paused', updated_at = now() WHERE id = ${row.id as string} AND status = 'active'`);
  return c.json({ ok: true });
});

myAdsRoutes.post("/campaigns/:id/resume", async (c) => {
  const { row } = await myCampaign(c, c.req.param("id"));
  if (row.status !== "paused") throw new ApiError(409, "ad_not_paused");
  await c.var.db.execute(sql`UPDATE ad_campaigns SET status = 'active', updated_at = now() WHERE id = ${row.id as string} AND status = 'paused'`);
  return c.json({ ok: true });
});

/** Stops the ad for good; what was not spent goes back to the wallet (all of it while it waits for validation). */
myAdsRoutes.post("/campaigns/:id/stop", async (c) => {
  const { user, row } = await myCampaign(c, c.req.param("id"));
  if (!["pending", "active", "paused"].includes(row.status)) throw new ApiError(409, "ad_already_ended");
  const back = await endCampaign(c.var.db, row.id as string, "ended", null, user.id);
  return c.json({ ok: true, refunded: back });
});

/** Adds days to a running ad, paid now at the same budget per day. */
myAdsRoutes.post("/campaigns/:id/extend", async (c) => {
  const { user, row } = await myCampaign(c, c.req.param("id"));
  const { days } = await parseBody(c, z.object({ days: z.number().int().min(1).max(90) }));
  if (!["active", "paused"].includes(row.status)) throw new ApiError(409, "ad_not_active");
  if (row.days + days > 90) throw new ApiError(422, "too_many_days");
  const total = row.daily * days;
  await c.var.db.transaction(async (tx) => {
    const note = `NOHIVO ADS · ${row.title}`.slice(0, 140);
    await move(tx, await walletId(tx, user.id, row.currency), -total, "ad_payment", { note, actorId: user.id });
    await move(tx, await platformWalletId(tx, row.currency), total, "ad_payment", { note, counterpartyId: user.id });
    await tx.execute(sql`UPDATE ad_campaigns SET days = days + ${days}, reserved_minor = reserved_minor + ${total},
        ends_at = ends_at + make_interval(days => ${days}), updated_at = now() WHERE id = ${row.id as string}`);
  });
  return c.json({ ok: true });
});

/* ---------------- ADMIN › Régie publicitaire ---------------- */

adminAdsRoutes.get("/overview", async (c) => {
  requirePermission(c, "ads.manage");
  const db = c.var.db;
  const [k] = (await db.execute(sql`SELECT
      (SELECT count(*)::int FROM ad_campaigns WHERE status = 'active') AS active,
      (SELECT count(*)::int FROM ad_campaigns WHERE status = 'pending') AS pending,
      (SELECT count(*)::int FROM users WHERE ads_consent AND status = 'active') AS "consentYes",
      (SELECT count(*)::int FROM users WHERE ads_consent IS NOT NULL AND status = 'active') AS answered`)) as unknown as Record<string, number>[];
  const revenue = await db.execute(sql`SELECT cp.currency_code AS currency, ceil(sum(d.spent_minor))::float8 AS amount
    FROM ad_daily_stats d JOIN ad_campaigns cp ON cp.id = d.campaign_id
    WHERE d.day >= date_trunc('month', now())::date GROUP BY cp.currency_code ORDER BY amount DESC`);
  return c.json({ ...k, revenue, rules: { minAudience: MIN_INTEREST_AUDIENCE, historyDays: 90, feedEvery: 6 } });
});

adminAdsRoutes.get("/campaigns", async (c) => {
  requirePermission(c, "ads.manage");
  const q = parseQuery(c, z.object({ view: z.enum(["pending", "active", "reported", "all"]).default("pending") }));
  const where = q.view === "pending" ? sql`cp.status = 'pending'` : q.view === "active" ? sql`cp.status IN ('active', 'paused')`
    : q.view === "reported" ? sql`EXISTS (SELECT 1 FROM ad_reports r WHERE r.campaign_id = cp.id)` : sql`true`;
  const rows = await c.var.db.execute(sql`SELECT ${campaignColumns}, u.member_id AS "memberId", u.first_name || ' ' || u.last_name AS "advertiserName",
      (SELECT count(*)::int FROM ad_reports r WHERE r.campaign_id = cp.id) AS reports
    FROM ad_campaigns cp JOIN users u ON u.id = cp.advertiser_id WHERE ${where}
    ORDER BY (SELECT count(*) FROM ad_reports r WHERE r.campaign_id = cp.id) >= ${REPORTS_BEFORE_ALERT} DESC, cp.created_at DESC LIMIT 200`);
  return c.json({ campaigns: rows });
});

async function loadForAdmin(c: Ctx) {
  const id = c.req.param("id") ?? "";
  if (!uuid.safeParse(id).success) throw new ApiError(404, "ad_not_found");
  const [row] = (await c.var.db.execute(sql`SELECT id, status, title, advertiser_id AS "advertiserId", days FROM ad_campaigns WHERE id = ${id}`)) as unknown as
    { id: string; status: string; title: string; advertiserId: string; days: number }[];
  if (!row) throw new ApiError(404, "ad_not_found");
  return row;
}

adminAdsRoutes.post("/campaigns/:id/approve", async (c) => {
  requirePermission(c, "ads.manage");
  const ad = await loadForAdmin(c);
  if (ad.status !== "pending") throw new ApiError(409, "ad_not_pending");
  await c.var.db.execute(sql`UPDATE ad_campaigns SET status = 'active', starts_at = now(), ends_at = now() + make_interval(days => days),
      reviewed_by = ${c.var.user!.id}, reviewed_at = now(), updated_at = now() WHERE id = ${ad.id} AND status = 'pending'`);
  await audit(c, "ads.approve", "ad_campaign", ad.id);
  await notify(c.var.db, ad.advertiserId, "ads.approved", { fr: `Votre pub est en ligne : ${ad.title}`, en: `Your ad is live: ${ad.title}` }, null, `/ads/${ad.id}`);
  return c.json({ ok: true });
});

adminAdsRoutes.post("/campaigns/:id/reject", async (c) => {
  requirePermission(c, "ads.manage");
  const ad = await loadForAdmin(c);
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(300) }));
  if (!["pending", "active", "paused"].includes(ad.status)) throw new ApiError(409, "ad_already_ended");
  const back = await endCampaign(c.var.db, ad.id, ad.status === "pending" ? "rejected" : "ended", reason, c.var.user!.id);
  await audit(c, ad.status === "pending" ? "ads.reject" : "ads.stop", "ad_campaign", ad.id, { reason, refunded: back });
  await notify(c.var.db, ad.advertiserId, "ads.rejected",
    { fr: ad.status === "pending" ? `Pub refusée : ${ad.title}` : `Pub arrêtée par NOHIVO : ${ad.title}`, en: ad.status === "pending" ? `Ad refused: ${ad.title}` : `Ad stopped by NOHIVO: ${ad.title}` },
    { fr: `${reason}${back > 0 ? " · Le budget non utilisé est revenu dans votre portefeuille." : ""}`, en: `${reason}${back > 0 ? " · The unused budget is back in your wallet." : ""}` },
    `/ads/${ad.id}`);
  return c.json({ ok: true, refunded: back });
});

adminAdsRoutes.get("/rates", async (c) => {
  requirePermission(c, "ads.manage");
  const rows = await c.var.db.execute(sql`SELECT r.country_code AS country, co.name_fr AS name, co.currency_code AS currency,
      r.click_minor::float8 AS click, r.views_minor::float8 AS views, r.home_day_minor::float8 AS "homeDay", r.active
    FROM ad_rates r JOIN countries co ON co.code = r.country_code ORDER BY co.name_fr`);
  return c.json({ rates: rows });
});

adminAdsRoutes.put("/rates/:country", async (c) => {
  const admin = requirePermission(c, "ads.manage");
  const country = (c.req.param("country") ?? "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw new ApiError(422, "invalid_country");
  const b = await parseBody(c, z.object({
    click: z.number().int().positive(), views: z.number().int().positive(), homeDay: z.number().int().positive(), active: z.boolean().default(true),
  }));
  const done = await c.var.db.execute(sql`INSERT INTO ad_rates (country_code, click_minor, views_minor, home_day_minor, active, updated_by)
    SELECT code, ${b.click}, ${b.views}, ${b.homeDay}, ${b.active}, ${admin.id} FROM countries WHERE code = ${country}
    ON CONFLICT (country_code) DO UPDATE SET click_minor = EXCLUDED.click_minor, views_minor = EXCLUDED.views_minor,
      home_day_minor = EXCLUDED.home_day_minor, active = EXCLUDED.active, updated_by = EXCLUDED.updated_by, updated_at = now()
    RETURNING 1`);
  if (!done.length) throw new ApiError(404, "invalid_country");
  await audit(c, "ads.rates", "ad_rates", null, { country, ...b });
  return c.json({ ok: true });
});
