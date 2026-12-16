import { sql, type SQL } from "drizzle-orm";
import type { Database } from "../db/client";
import { move, platformWalletId, walletId, type Executor } from "./wallet";
import { notify } from "./notify";

/**
 * NOHIVO ADS, the advertising network (Romaric, 2026-12-16: « une technologie qui collecte les informations en ordre comme
 * le système de Facebook, qui pourra nous servir à facturer les publicités », mock-up approved « Oui, code comme ça »).
 *
 * - What a person does on NOHIVO (searches, products seen and bought, services ordered, rides, stays, profiles followed)
 *   becomes, every night, a short list of interests. Only for people who said yes in Paramètres › Publicités, from the
 *   sources they left on, over the last 90 days. Without that yes, ads follow only the country, the city and the words
 *   being searched right now.
 * - Interests are NOHIVO's service categories and a few activities: never health, religion, politics, origin, sex life
 *   or anything about children, and the data is never sold. An advertiser only ever sees totals.
 * - Advertisers pay in advance from their wallet: the money waits in NOHIVO's wallet, is counted as spent view by view,
 *   click by click or day by day, and what is left goes back to them when the ad ends or is refused.
 * - A view or a click is counted and paid once per person, per ad and per day; the advertiser's own views never count.
 */

export type Placement = "home" | "feed" | "search";
export type Pricing = "day" | "views" | "click";
export const PRICING: Record<Placement, Pricing> = { home: "day", feed: "views", search: "click" };

/** Interests on top of the service categories (their slugs come from the categories table). */
export const EXTRA_INTERESTS: Record<string, { fr: string; en: string }> = {
  transport: { fr: "Courses et livraisons", en: "Rides and deliveries" },
  restaurants: { fr: "Restaurants", en: "Restaurants" },
  hebergement: { fr: "Hébergement", en: "Lodging" },
  boutique: { fr: "Boutique", en: "Shop" },
};

/** Audience below which an ad aimed at interests is refused, so that no ad can single out a few people. */
export const MIN_INTEREST_AUDIENCE = 100;
/** Days of activity read to compute interests. */
export const HISTORY_DAYS = 90;
/** Interests kept per person. */
export const MAX_INTERESTS = 8;
/** One sponsored post after this many posts in the feed. */
export const FEED_EVERY = 6;

export const SOURCES = ["place", "search", "shop", "services", "follows"] as const;
export type Source = (typeof SOURCES)[number];

/** Postgres array literal of codes, keywords or ids that were checked before (no braces, quotes or commas inside). */
export function pgArray(items: string[]): string {
  return `{${items.map((x) => `"${x.replace(/["\\{},]/g, "")}"`).join(",")}}`;
}

/** Every interest an advertiser can choose and a person can see, with its name in their language. */
export async function interestList(db: Executor, lang: "fr" | "en") {
  const rows = (await db.execute(sql`SELECT c.slug AS code, coalesce(t.name, c.slug) AS label
    FROM categories c LEFT JOIN category_translations t ON t.category_id = c.id AND t.language = ${lang}
    WHERE c.active AND c.slug <> 'autres-services' ORDER BY c.sort_order, c.slug`)) as unknown as { code: string; label: string }[];
  return [...rows, ...Object.entries(EXTRA_INTERESTS).map(([code, l]) => ({ code, label: l[lang] }))];
}

const sourceOn = (s: Source): SQL => sql`coalesce(u.ads_sources ->> ${s}, 'true') <> 'false'`;
const recent = (col: SQL): SQL => sql`${col} > now() - make_interval(days => ${HISTORY_DAYS})`;
const storeInterest = sql`CASE sc.kind WHEN 'computer' THEN 'informatique-technologies' ELSE 'telephonie-electronique' END`;

/**
 * Rebuilds everybody's interests (or one person's) from the last 90 days. Interests a person removed stay removed; people who said no,
 * or who never answered, keep none.
 */
export async function computeInterests(db: Database, onlyUser?: string) {
  const one = onlyUser ? sql`AND user_id = ${onlyUser}` : sql``;
  await db.transaction(async (tx) => {
    await tx.execute(sql`DELETE FROM ad_user_interests WHERE NOT blocked ${one}`);
    await tx.execute(sql`
      WITH u AS (SELECT id, ads_sources FROM users WHERE ads_consent AND status = 'active' AND deleted_at IS NULL
        ${onlyUser ? sql`AND id = ${onlyUser}` : sql``}),
      sig AS (
        SELECT l.user_id, cat.slug AS interest, 2 AS w FROM search_logs l JOIN u ON u.id = l.user_id AND ${sourceOn("search")}
          CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(l.criteria -> 'trades') = 'array' THEN l.criteria -> 'trades' ELSE '[]'::jsonb END) t(slug)
          JOIN trades tr ON tr.slug = t.slug JOIN categories cat ON cat.id = tr.category_id
          WHERE l.domain = 'pro' AND ${recent(sql`l.created_at`)}
        UNION ALL
        SELECT l.user_id, ${storeInterest}, 2 FROM search_logs l JOIN u ON u.id = l.user_id AND ${sourceOn("search")}
          CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(l.criteria -> 'categories') = 'array' THEN l.criteria -> 'categories' ELSE '[]'::jsonb END) t(code)
          JOIN store_categories sc ON sc.code = t.code
          WHERE l.domain = 'shop' AND ${recent(sql`l.created_at`)}
        UNION ALL
        SELECT l.user_id, 'hebergement', 2 FROM search_logs l JOIN u ON u.id = l.user_id AND ${sourceOn("search")}
          WHERE l.domain = 'place' AND ${recent(sql`l.created_at`)}
        UNION ALL
        SELECT v.user_id, ${storeInterest}, 1 FROM store_recent_views v JOIN u ON u.id = v.user_id AND ${sourceOn("shop")}
          JOIN store_products p ON p.id = v.product_id JOIN store_categories sc ON sc.code = p.category_code
          WHERE ${recent(sql`v.viewed_at`)}
        UNION ALL
        SELECT o.client_id, ${storeInterest}, 3 FROM store_orders o JOIN u ON u.id = o.client_id AND ${sourceOn("shop")}
          JOIN store_products p ON p.id = o.product_id JOIN store_categories sc ON sc.code = p.category_code
          WHERE ${recent(sql`o.created_at`)}
        UNION ALL
        SELECT o.client_id, 'boutique', 3 FROM shop_orders o JOIN u ON u.id = o.client_id AND ${sourceOn("shop")}
          WHERE ${recent(sql`o.created_at`)}
        UNION ALL
        SELECT b.client_id, cat.slug, 3 FROM bookings b JOIN u ON u.id = b.client_id AND ${sourceOn("services")}
          JOIN trades tr ON tr.id = b.trade_id JOIN categories cat ON cat.id = tr.category_id
          WHERE ${recent(sql`b.created_at`)}
        UNION ALL
        SELECT r.client_id, 'transport', 1 FROM rides r JOIN u ON u.id = r.client_id AND ${sourceOn("services")}
          WHERE ${recent(sql`r.created_at`)}
        UNION ALL
        SELECT f.client_id, 'restaurants', 2 FROM food_orders f JOIN u ON u.id = f.client_id AND ${sourceOn("services")}
          WHERE ${recent(sql`f.created_at`)}
        UNION ALL
        SELECT lb.client_id, 'hebergement', 3 FROM lodging_bookings lb JOIN u ON u.id = lb.client_id AND ${sourceOn("services")}
          WHERE ${recent(sql`lb.created_at`)}
        UNION ALL
        SELECT f.follower_id, cat.slug, 1 FROM social_follows f JOIN u ON u.id = f.follower_id AND ${sourceOn("follows")}
          JOIN pro_profiles pp ON pp.user_id = f.followee_id JOIN pro_trades pt ON pt.pro_id = pp.id
          JOIN trades tr ON tr.id = pt.trade_id JOIN categories cat ON cat.id = tr.category_id
      ),
      scored AS (
        SELECT user_id, interest, sum(w)::real AS score,
               row_number() OVER (PARTITION BY user_id ORDER BY sum(w) DESC, interest) AS rank
        FROM sig WHERE interest <> 'autres-services' GROUP BY user_id, interest HAVING sum(w) >= 2
      )
      INSERT INTO ad_user_interests (user_id, interest, score)
      SELECT user_id, interest, score FROM scored WHERE rank <= ${MAX_INTERESTS}
      ON CONFLICT (user_id, interest) DO NOTHING`);
  });
}

/** Ends a campaign and gives the advertiser back what was not spent (all of it when it never ran). */
export async function endCampaign(db: Database, id: string, status: "ended" | "rejected", reason: string | null, actorId: string | null) {
  return db.transaction(async (tx) => {
    const [cp] = (await tx.execute(sql`SELECT id, advertiser_id AS "advertiserId", title, currency_code AS currency, status,
        reserved_minor::float8 AS reserved, ceil(spent_minor)::float8 AS spent, refunded_minor::float8 AS refunded
      FROM ad_campaigns WHERE id = ${id} FOR UPDATE`)) as unknown as { advertiserId: string; title: string; currency: string; status: string; reserved: number; spent: number; refunded: number }[];
    if (!cp || cp.status === "ended" || cp.status === "rejected") return 0;
    const back = Math.max(0, Math.floor(cp.reserved - Math.min(cp.spent, cp.reserved) - cp.refunded));
    if (back > 0) {
      const note = `NOHIVO ADS · ${cp.title}`.slice(0, 140);
      await move(tx, await platformWalletId(tx, cp.currency), -back, "ad_refund", { note, counterpartyId: cp.advertiserId });
      await move(tx, await walletId(tx, cp.advertiserId, cp.currency), back, "ad_refund", { note, actorId });
    }
    await tx.execute(sql`UPDATE ad_campaigns SET status = ${status}, ended_at = now(), refunded_minor = refunded_minor + ${back},
        reject_reason = coalesce(${reason}, reject_reason), updated_at = now() WHERE id = ${id}`);
    return back;
  });
}

/** Every 10 minutes: ads whose days are over, or whose budget is used up, end and their remaining budget goes back. */
export async function runAdJobs(db: Database, daily: boolean) {
  const due = (await db.execute(sql`SELECT id, advertiser_id AS "advertiserId", title FROM ad_campaigns
    WHERE (status IN ('active', 'paused') AND ends_at <= now())
       OR (status = 'active' AND spent_minor + unit_price_minor / CASE pricing WHEN 'views' THEN 1000.0 ELSE 1 END > reserved_minor)
    LIMIT 200`)) as unknown as { id: string; advertiserId: string; title: string }[];
  for (const cp of due) {
    const back = await endCampaign(db, cp.id, "ended", null, null);
    await notify(db, cp.advertiserId, "ads.ended",
      { fr: `Pub terminée : ${cp.title}`, en: `Ad finished: ${cp.title}` },
      back > 0 ? { fr: "Le budget non utilisé est revenu dans votre portefeuille.", en: "The unused budget is back in your wallet." } : null,
      `/ads/${cp.id}`);
  }
  if (daily) {
    await computeInterests(db);
    await db.execute(sql`DELETE FROM ad_events WHERE day < current_date - 2`);
  }
}
