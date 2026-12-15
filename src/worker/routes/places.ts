import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission } from "../lib/session";
import { audit } from "../lib/audit";
import { searchProvider, type PlaceResult } from "../lib/geocoder";
import { readAddress } from "../../shared/addressQuery";
import { findCity } from "../lib/smartDomains";
import { proVocab } from "../lib/smartSearch";

/**
 * Place search for NOHIVO GO: NOHIVO's own places (popular and local names, points proposed by clients and
 * approved by the team), merged with the results of the map provider (lib/geocoder.ts) when one is configured.
 */
export const placesRoutes = new Hono<AppEnv>();
export const placesAdminRoutes = new Hono<AppEnv>();

const KINDS = ["carrefour", "marche", "quartier", "rue", "etablissement", "sante", "ecole", "residence", "transport", "autre"] as const;

/** Labels that only describe how a point was chosen: never proposed as a place. */
const GENERIC = new Set(["ma position actuelle", "my current location", "point choisi sur la carte", "point chosen on the map"]);

/** Haversine distance in metres. */
function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(h));
}

/** Fills the search text of a place: name, other names and district, lower case and without accents. */
const searchTextSql = (id: string) =>
  sql`UPDATE places SET search_text = lower(unaccent(name || ' ' || replace(aliases, ',', ' ') || ' ' || district)), updated_at = now() WHERE id = ${id}`;

/** NOHIVO's approved places matching the text, best first. */
export async function searchOwnPlaces(db: Database, q: string, country: string, near?: { lat: number; lng: number }): Promise<PlaceResult[]> {
  const rows = (await db.execute(sql`
    WITH t AS (SELECT lower(unaccent(${q})) AS q)
    SELECT p.id, p.name, p.district, p.area, p.kind, ci.name AS "cityName", p.lat::float8 AS lat, p.lng::float8 AS lng,
           word_similarity(t.q, p.search_text) AS score, (p.search_text LIKE t.q || '%') AS prefix, p.uses
    FROM places p CROSS JOIN t LEFT JOIN cities ci ON ci.id = p.city_id
    WHERE p.status = 'approved' AND p.country_code = ${country}
      AND (p.search_text LIKE '%' || t.q || '%' OR word_similarity(t.q, p.search_text) > 0.4)
    ORDER BY prefix DESC, score DESC, p.uses DESC
    LIMIT 20`)) as unknown as { id: string; name: string; district: string; area: string; kind: string; cityName: string | null; lat: number; lng: number; score: number; prefix: boolean; uses: number }[];
  const out = rows.map((r) => ({
    id: `nohivo:${r.id}`, source: "nohivo" as const, name: r.name, district: r.district || null, area: r.area || null,
    city: r.cityName, kind: r.kind, lat: r.lat, lng: r.lng,
    rank: Number(r.score) + (r.prefix ? 0.5 : 0) + Math.min(r.uses, 50) / 500 - (near ? Math.min(distanceM(near, r) / 200_000, 0.3) : 0),
  }));
  return out.sort((a, b) => b.rank - a.rank).slice(0, 8).map(({ rank: _rank, ...p }) => p);
}

placesRoutes.get("/search", async (c) => {
  const p = parseQuery(c, z.object({
    q: z.string().trim().min(2).max(100),
    country: z.string().length(2).toUpperCase(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    wide: z.enum(["0", "1"]).default("0"),
  }));
  const db = c.var.db;
  // NOHIVO SMART SEARCH: « en face de la pharmacie du centre, akwa » is looked for as « pharmacie du centre akwa »;
  // a city written in the phrase centres the search on it.
  const reading = readAddress(p.q);
  const cities = await proVocab(db).then((v) => v.cities.filter((ci) => ci.country === p.country)).catch(() => []);
  const city = findCity(reading.core, cities, p.country);
  let near = p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : undefined;
  if (city && !near) {
    const [centre] = await db.execute<{ lat: number; lng: number }>(sql`SELECT ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng FROM cities WHERE id = ${city.id}`).catch(() => []);
    if (centre) near = centre;
  }
  const term = reading.core.length >= 2 ? reading.core : p.q;
  const [own, provider] = await Promise.all([
    searchOwnPlaces(db, term, p.country, near).then(async (r) => (r.length || term === p.q ? r : searchOwnPlaces(db, p.q, p.country, near))),
    searchProvider(c.env, { q: term, country: p.country, near: p.wide === "1" ? undefined : near }).catch(() => [] as PlaceResult[]),
  ]);
  // NOHIVO's places first; a provider result at the same spot with the same name is dropped.
  const seen = own.map((o) => ({ name: o.name.toLowerCase(), lat: o.lat, lng: o.lng }));
  const merged = [...own, ...provider.filter((r) => !seen.some((s) => s.name === r.name.toLowerCase() && distanceM(s, r) < 150))];
  return c.json({
    results: merged.slice(0, 10),
    // What was looked for, shown under the box when it differs from what was typed.
    understood: reading.changed || reading.relation ? { core: reading.core, relation: reading.relation, city: city?.name ?? null } : null,
  });
});

/**
 * After an order: the names typed by the client for points chosen on the map become proposals for the team.
 * A name already known nearby, a generic label or a point that came from the search is skipped.
 */
export async function proposeFromRide(db: Database, input: {
  userId: string; countryCode: string; cityId: string;
  points: { address: string; lat: number; lng: number; place?: string }[];
}) {
  const [pending] = (await db.execute(sql`SELECT count(*)::int AS n FROM places WHERE proposed_by = ${input.userId} AND status = 'pending'`)) as unknown as { n: number }[];
  if (Number(pending?.n ?? 0) >= 20) return;
  for (const p of input.points) {
    if (p.place?.startsWith("nohivo:")) {
      const id = p.place.slice(7);
      if (z.string().uuid().safeParse(id).success) await db.execute(sql`UPDATE places SET uses = uses + 1 WHERE id = ${id} AND status = 'approved'`);
      continue;
    }
    const name = p.address.trim();
    if (p.place || name.length < 3 || GENERIC.has(name.toLowerCase())) continue;
    const near = await db.execute(sql`
      SELECT 1 FROM places
      WHERE country_code = ${input.countryCode} AND status <> 'rejected'
        AND abs(lat - ${p.lat}) < 0.002 AND abs(lng - ${p.lng}) < 0.002
        AND similarity(search_text, lower(unaccent(${name}))) > 0.4
      LIMIT 1`);
    if (near.length) continue;
    const [row] = (await db.execute(sql`
      INSERT INTO places (country_code, city_id, name, lat, lng, status, source, proposed_by)
      VALUES (${input.countryCode}, ${input.cityId}, ${name.slice(0, 160)}, ${p.lat}, ${p.lng}, 'pending', 'ride', ${input.userId})
      RETURNING id`)) as unknown as { id: string }[];
    await db.execute(searchTextSql(row.id));
  }
}

/* ------------------------------------------------------------------ */
/* Administration                                                      */
/* ------------------------------------------------------------------ */

placesAdminRoutes.get("/", async (c) => {
  requirePermission(c, "geo.manage");
  const p = parseQuery(c, z.object({
    status: z.enum(["pending", "approved", "rejected"]).default("pending"),
    country: z.string().length(2).toUpperCase().default("CM"),
    q: z.string().trim().max(100).optional(),
  }));
  const filter = p.q ? sql`AND p.search_text LIKE '%' || lower(unaccent(${p.q})) || '%'` : sql``;
  const rows = await c.var.db.execute(sql`
    SELECT p.id, p.name, p.aliases, p.district, p.area, p.kind, p.city_id AS "cityId", ci.name AS "cityName",
           p.lat::float8 AS lat, p.lng::float8 AS lng, p.status, p.source, p.uses, p.created_at AS "createdAt",
           u.first_name || ' ' || u.last_name AS "proposedBy"
    FROM places p LEFT JOIN cities ci ON ci.id = p.city_id LEFT JOIN users u ON u.id = p.proposed_by
    WHERE p.status = ${p.status} AND p.country_code = ${p.country} ${filter}
    ORDER BY p.created_at DESC LIMIT 200`);
  return c.json({ places: rows });
});

const placeFields = z.object({
  name: z.string().trim().min(2).max(160),
  aliases: z.string().trim().max(500).default(""),
  district: z.string().trim().max(120).default(""),
  area: z.string().trim().max(120).default(""),
  kind: z.enum(KINDS).default("autre"),
  cityId: z.string().uuid().nullable().optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

placesAdminRoutes.post("/", async (c) => {
  const admin = requirePermission(c, "geo.manage");
  const input = await parseBody(c, placeFields.extend({ countryCode: z.string().length(2).toUpperCase() }));
  const db = c.var.db;
  const [row] = (await db.execute(sql`
    INSERT INTO places (country_code, city_id, name, aliases, district, area, kind, lat, lng, status, source, reviewed_by, reviewed_at)
    VALUES (${input.countryCode}, ${input.cityId ?? null}, ${input.name}, ${input.aliases}, ${input.district}, ${input.area}, ${input.kind},
            ${input.lat}, ${input.lng}, 'approved', 'team', ${admin.id}, now())
    RETURNING id`)) as unknown as { id: string }[];
  await db.execute(searchTextSql(row.id));
  await audit(c, "place.created", "place", row.id, input);
  return c.json({ place: row }, 201);
});

placesAdminRoutes.patch("/:id", async (c) => {
  const admin = requirePermission(c, "geo.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "place_not_found");
  const input = await parseBody(c, placeFields.partial().extend({ status: z.enum(["pending", "approved", "rejected"]).optional() }));
  const db = c.var.db;
  const [cur] = (await db.execute(sql`SELECT id FROM places WHERE id = ${id}`)) as unknown as { id: string }[];
  if (!cur) throw new ApiError(404, "place_not_found");
  await db.execute(sql`UPDATE places SET
      name = coalesce(${input.name ?? null}, name), aliases = coalesce(${input.aliases ?? null}, aliases),
      district = coalesce(${input.district ?? null}, district), area = coalesce(${input.area ?? null}, area),
      kind = coalesce(${input.kind ?? null}, kind),
      city_id = ${input.cityId === undefined ? sql`city_id` : sql`${input.cityId}`},
      lat = coalesce(${input.lat ?? null}::numeric, lat), lng = coalesce(${input.lng ?? null}::numeric, lng),
      status = coalesce(${input.status ?? null}, status),
      reviewed_by = ${input.status ? admin.id : sql`reviewed_by`}, reviewed_at = ${input.status ? sql`now()` : sql`reviewed_at`}
    WHERE id = ${id}`);
  await db.execute(searchTextSql(id));
  await audit(c, "place.updated", "place", id, input);
  return c.json({ ok: true });
});
