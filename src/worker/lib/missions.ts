import { sql, type SQL } from "drizzle-orm";
import type { Env } from "../env";
import type { Database } from "../db/client";
import { notify } from "./notify";
import { sendPushToUser } from "./webpush";
import { proPubliclyVisibleSql } from "./proAccount";

/**
 * NOHIVO WORKERS missions (Romaric, 2026-12-22): the client picks a service and "à domicile" or "à l'atelier", sees one
 * price (starting price of the service in the country + the Workers' travel), and the nearest Workers "peu importe leurs
 * distance" receive a ringing call; the first who accepts takes the mission at that price. Calls go out in waves: the 5
 * nearest at once, then 5 more every 30 seconds, until one accepts, the client cancels or the mission expires.
 */
export const MISSION_WAVE_SIZE = 5;
export const MISSION_WAVE_SECONDS = 30;
/** A mission nobody has taken after this long is closed and the client told. */
export const MISSION_EXPIRES_MINUTES = 30;

export type MissionMode = "at_home" | "at_workshop";

/** Workers who can take a mission of this service and mode in this country (not the client). */
export function eligibleProsSql(o: { tradeId: string; mode: MissionMode; countryCode: string; clientId: string }): SQL {
  return sql`${proPubliclyVisibleSql}
    AND pp.user_id <> ${o.clientId}
    AND ${o.mode === "at_home" ? sql`pp.offers_home_service` : sql`pp.offers_workshop_service`}
    AND pci.country_code = ${o.countryCode}
    AND EXISTS (SELECT 1 FROM pro_trades pt WHERE pt.pro_id = pp.id AND pt.trade_id = ${o.tradeId})`;
}

/** Distance in metres from a Workers (their address, else their city) to a point. */
function distanceSql(lat: number, lng: number): SQL {
  return sql`ST_Distance(coalesce(pp.location, pci.location), ST_SetSRID(ST_MakePoint(${lng}::float8, ${lat}::float8), 4326)::geography)`;
}

/** Nearest active city to a point. */
export async function nearestCity(db: Database, lat: number, lng: number) {
  const [row] = (await db.execute(sql`
    SELECT ci.id, ci.name, ci.country_code AS "countryCode"
    FROM cities ci JOIN countries co ON co.code = ci.country_code
    WHERE ci.active AND co.active AND ci.location IS NOT NULL
    ORDER BY ST_Distance(ci.location, ST_SetSRID(ST_MakePoint(${lng}::float8, ${lat}::float8), 4326)::geography)
    LIMIT 1`)) as unknown as { id: string; name: string; countryCode: string }[];
  return row ?? null;
}

/** Centre of a city, used when the client shares no position. */
export async function cityPoint(db: Database, cityId: string) {
  const [row] = (await db.execute(sql`
    SELECT ci.id, ci.name, ci.country_code AS "countryCode", ST_Y(ci.location::geometry) AS lat, ST_X(ci.location::geometry) AS lng
    FROM cities ci WHERE ci.id = ${cityId} AND ci.location IS NOT NULL`)) as unknown as
    { id: string; name: string; countryCode: string; lat: number; lng: number }[];
  return row ?? null;
}

export interface MissionQuote {
  tradeId: string;
  tradeName: string;
  mode: MissionMode;
  cityId: string;
  cityName: string;
  countryCode: string;
  currency: string;
  /** Null: no starting price is set for this service in this country yet. */
  baseMinor: number | null;
  travelMinor: number;
  travelKm: number | null;
  priceMinor: number | null;
  /** Workers who would receive the call. */
  available: number;
}

/** Price shown to the client before ordering, from the point where the job happens (or where the client is). */
export async function quoteMission(db: Database, o: {
  tradeId: string; mode: MissionMode; lat: number; lng: number; cityId: string; clientId: string; lang: "fr" | "en";
}): Promise<MissionQuote | null> {
  const [row] = (await db.execute(sql`
    SELECT t.id AS "tradeId", coalesce(tt.name, ttf.name) AS "tradeName", ci.id AS "cityId", ci.name AS "cityName",
           ci.country_code AS "countryCode", co.currency_code AS currency,
           coalesce(tbp.amount_minor, wcr.base_minor)::float8 AS "baseMinor",
           coalesce(wcr.per_km_minor, 0)::float8 AS "perKm", coalesce(wcr.travel_cap_minor, 0)::float8 AS cap
    FROM trades t
    JOIN cities ci ON ci.id = ${o.cityId}
    JOIN countries co ON co.code = ci.country_code
    LEFT JOIN trade_translations tt ON tt.trade_id = t.id AND tt.language = ${o.lang}
    LEFT JOIN trade_translations ttf ON ttf.trade_id = t.id AND ttf.language = 'fr'
    LEFT JOIN trade_base_prices tbp ON tbp.trade_id = t.id AND tbp.country_code = ci.country_code
    LEFT JOIN workers_country_rates wcr ON wcr.country_code = ci.country_code
    WHERE t.id = ${o.tradeId} AND t.active`)) as unknown as {
      tradeId: string; tradeName: string; cityId: string; cityName: string; countryCode: string; currency: string;
      baseMinor: number | null; perKm: number; cap: number;
    }[];
  if (!row) return null;
  const [near] = (await db.execute(sql`
    SELECT count(*)::int AS n, min(${distanceSql(o.lat, o.lng)})::float8 AS metres
    FROM pro_profiles pp JOIN users u ON u.id = pp.user_id JOIN cities pci ON pci.id = pp.city_id
    WHERE ${eligibleProsSql({ tradeId: o.tradeId, mode: o.mode, countryCode: row.countryCode, clientId: o.clientId })}`)) as unknown as
    { n: number; metres: number | null }[];
  const km = near?.metres != null ? Math.round(near.metres / 100) / 10 : null;
  // Travel only when the Workers comes to the client; at the workshop the client travels.
  let travel = 0;
  if (o.mode === "at_home" && row.perKm > 0) {
    travel = km == null ? row.cap : Math.round(Math.max(1, km) * row.perKm);
    // FCFA amounts to the nearest 50, as prices are said aloud.
    if (row.currency === "XAF" || row.currency === "XOF") travel = Math.max(50, Math.round(travel / 50) * 50);
    if (row.cap > 0) travel = Math.min(travel, row.cap);
  }
  const base = row.baseMinor != null ? Number(row.baseMinor) : null;
  return {
    tradeId: row.tradeId, tradeName: row.tradeName, mode: o.mode, cityId: row.cityId, cityName: row.cityName,
    countryCode: row.countryCode, currency: row.currency, baseMinor: base, travelMinor: travel,
    travelKm: o.mode === "at_home" ? km : null, priceMinor: base == null ? null : base + travel, available: Number(near?.n ?? 0),
  };
}

const money = (minor: number, currency: string) =>
  `${Number(minor).toLocaleString("fr-FR")} ${currency === "XAF" || currency === "XOF" ? "FCFA" : currency}`;

/**
 * Calls the next wave of Workers for an open mission: the nearest not called yet, by distance. Each one gets an in-app
 * notification and a ringing push. Returns how many were called (0 when everyone eligible has been called).
 */
export async function callNextWave(db: Database, env: Env | null, requestId: string): Promise<number> {
  const [m] = (await db.execute(sql`
    SELECT r.id, r.client_id AS "clientId", r.trade_id AS "tradeId", r.location AS mode, r.wave, r.client_lat AS lat, r.client_lng AS lng,
           r.price_minor::float8 AS "priceMinor", r.currency_code AS currency, ci.country_code AS "countryCode", ci.name AS city,
           coalesce(tt.name, '') AS trade
    FROM service_requests r JOIN cities ci ON ci.id = r.city_id
    LEFT JOIN trade_translations tt ON tt.trade_id = r.trade_id AND tt.language = 'fr'
    WHERE r.id = ${requestId} AND r.dispatch AND r.status = 'open' AND r.pro_id IS NULL`)) as unknown as {
      id: string; clientId: string; tradeId: string; mode: MissionMode; wave: number; lat: number | null; lng: number | null;
      priceMinor: number; currency: string; countryCode: string; city: string; trade: string;
    }[];
  if (!m || m.lat == null || m.lng == null) return 0;
  const wave = Number(m.wave) + 1;
  const called = (await db.execute(sql`
    INSERT INTO mission_alerts (request_id, pro_id, wave, distance_km)
    SELECT ${m.id}, pp.id, ${wave}, round((${distanceSql(m.lat, m.lng)} / 1000)::numeric, 1)
    FROM pro_profiles pp JOIN users u ON u.id = pp.user_id JOIN cities pci ON pci.id = pp.city_id
    WHERE ${eligibleProsSql({ tradeId: m.tradeId, mode: m.mode, countryCode: m.countryCode, clientId: m.clientId })}
      AND NOT EXISTS (SELECT 1 FROM mission_alerts a WHERE a.request_id = ${m.id} AND a.pro_id = pp.id)
    ORDER BY ${distanceSql(m.lat, m.lng)} ASC NULLS LAST, random()
    LIMIT ${MISSION_WAVE_SIZE}
    ON CONFLICT DO NOTHING
    RETURNING pro_id AS "proId", distance_km::float8 AS km`)) as unknown as { proId: string; km: number | null }[];
  await db.execute(sql`UPDATE service_requests SET wave = ${wave},
    next_wave_at = ${called.length ? sql`now() + make_interval(secs => ${MISSION_WAVE_SECONDS})` : sql`NULL`}, updated_at = now()
    WHERE id = ${m.id} AND status = 'open'`);
  if (!called.length) return 0;
  const users = (await db.execute(sql`SELECT id AS "proId", user_id AS "userId" FROM pro_profiles
    WHERE id IN (${sql.join(called.map((x) => sql`${x.proId}`), sql`, `)})`)) as unknown as { proId: string; userId: string }[];
  const place = m.mode === "at_home" ? "À domicile" : "À l'atelier";
  const placeEn = m.mode === "at_home" ? "At home" : "At the workshop";
  for (const u of users) {
    const km = called.find((x) => x.proId === u.proId)?.km;
    const where = km != null ? ` · ${km} km` : "";
    const title = { fr: `Nouvelle mission : ${m.trade}`, en: `New job: ${m.trade}` };
    const body = { fr: `${place}${where} · ${money(m.priceMinor, m.currency)}`, en: `${placeEn}${where} · ${money(m.priceMinor, m.currency)}` };
    await notify(db, u.userId, "mission.offer", title, body, missionLink(m.id));
    if (env) {
      await sendPushToUser(env, db, u.userId, { kind: "mission", title: title.fr, body: body.fr, tag: `mission-${m.id}`, url: missionLink(m.id) },
        { ttl: 120, urgency: "high" }).catch(() => 0);
    }
  }
  return called.length;
}

export const missionLink = (id: string) => `/pro/missions/${id}`;

/**
 * Keeps missions moving even when nobody looks at them: calls the next wave when it is due and closes missions nobody
 * took in time. Runs on every look at a mission and from the 10-minute schedule.
 */
export async function runDueMissions(db: Database, env: Env | null, onlyId?: string) {
  const scope = onlyId ? sql`AND id = ${onlyId}` : sql``;
  const expired = (await db.execute(sql`
    UPDATE service_requests SET status = 'expired', next_wave_at = NULL, updated_at = now()
    WHERE dispatch AND status = 'open' AND pro_id IS NULL AND created_at < now() - make_interval(mins => ${MISSION_EXPIRES_MINUTES}) ${scope}
    RETURNING id, client_id AS "clientId"`)) as unknown as { id: string; clientId: string }[];
  for (const e of expired) {
    await notify(db, e.clientId, "mission.expired", { fr: "Aucun Workers n'a pris votre mission", en: "No Workers took your job" },
      { fr: "Vous pouvez la commander à nouveau.", en: "You can order it again." }, `/workers/mission/${e.id}`);
  }
  const due = (await db.execute(sql`
    SELECT id FROM service_requests
    WHERE dispatch AND status = 'open' AND pro_id IS NULL AND next_wave_at IS NOT NULL AND next_wave_at <= now() ${scope}
    ORDER BY next_wave_at LIMIT 50`)) as unknown as { id: string }[];
  for (const d of due) {
    // Claims the wave first, so that two looks at the same moment do not call it twice.
    const [claimed] = await db.execute(sql`UPDATE service_requests SET next_wave_at = now() + interval '1 minute'
      WHERE id = ${d.id} AND next_wave_at <= now() RETURNING id`);
    if (claimed) await callNextWave(db, env, d.id);
  }
}
