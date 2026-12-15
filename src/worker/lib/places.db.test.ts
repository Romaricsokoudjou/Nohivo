import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client";
import type { AppEnv, Env } from "../env";
import { placesRoutes } from "../routes/places";

/** Runs against a test database only (TEST_DATABASE_URL): two NOHIVO places in Douala, removed at the end. */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("addresses for GO and DELIVERY", () => {
  const { db, client } = createDb(url ?? "postgres://x", false);
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => { c.set("db", db); c.set("user", null); c.set("sessionId", null); await next(); });
  app.route("/places", placesRoutes);
  const get = async (q: string) => (await app.request(`/places/search?country=CM&q=${encodeURIComponent(q)}`, {}, {} as Env)).json() as Promise<Record<string, any>>;
  const tag = `zz${String(Date.now()).slice(-6)}`;

  beforeAll(async () => {
    const [ci] = await db.execute<{ id: string }>(sql`SELECT id FROM cities WHERE name = 'Douala' AND country_code = 'CM'`);
    await db.execute(sql`INSERT INTO places (country_code, city_id, name, aliases, district, kind, lat, lng, status, source, search_text) VALUES
      ('CM', ${ci.id}, ${`Pharmacie du Centre ${tag}`}, '', 'Akwa', 'sante', 4.0480, 9.7020, 'approved', 'team', lower(unaccent(${`Pharmacie du Centre ${tag} Akwa`}))),
      ('CM', ${ci.id}, ${`Carrefour Ndokoti ${tag}`}, 'ndokoti', 'Ndokoti', 'carrefour', 4.0450, 9.7400, 'approved', 'team', lower(unaccent(${`Carrefour Ndokoti ${tag} ndokoti Ndokoti`})))`);
  });
  afterAll(async () => {
    await db.execute(sql`DELETE FROM places WHERE name LIKE ${`%${tag}`}`);
    await client.end();
  });

  it("finds the landmark in a phrase and keeps how the client placed themselves", async () => {
    const r = await get(`en face de la pharma du centre ${tag}, akwa`);
    expect(r.results[0].name).toBe(`Pharmacie du Centre ${tag}`);
    expect(r.understood).toMatchObject({ core: `pharmacie du centre ${tag} akwa`, relation: "En face de" });
  });

  it("spells out short forms, reads a city written in the phrase, and leaves a plain name as it is", async () => {
    const r = await get(`carref ndokoti ${tag} douala`);
    expect(r.results[0].name).toBe(`Carrefour Ndokoti ${tag}`);
    expect(r.understood.city).toBe("Douala");
    const plain = await get(`Carrefour Ndokoti ${tag}`);
    expect(plain.understood).toBeNull();
    expect(plain.results[0].name).toBe(`Carrefour Ndokoti ${tag}`);
  });
});
