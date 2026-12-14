import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client";
import type { AppEnv, Env } from "../env";
import { proRoutes } from "../routes/pros";
import { placeRoutes } from "../routes/place";

/** Runs against a test database only (TEST_DATABASE_URL): one test pro and one test lodging, removed at the end. */
const url = process.env.TEST_DATABASE_URL;

let aiCalls = 0;
const fakeAi = {
  async run(_model: string, input: { messages?: { content: string }[] }) {
    aiCalls++;
    const phrase = input.messages?.at(-1)?.content ?? "";
    const content = phrase.includes("véhicule")
      ? '{"trades":["mecanicien-automobile"],"city":"Douala"}'
      : '{"type":"hotel","amenities":["pool"],"guests":2}';
    return { choices: [{ message: { content } }], usage: { prompt_tokens: 400, completion_tokens: 20 } };
  },
};

describe.skipIf(!url)("smart search for pros and lodgings", () => {
  const { db, client } = createDb(url ?? "postgres://x", false);
  const env = { AI: fakeAi } as unknown as Env;
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => { c.set("db", db); c.set("user", null); c.set("sessionId", null); await next(); });
  app.route("/pros", proRoutes);
  app.route("/place", placeRoutes);
  const get = async (path: string) => (await app.request(path, {}, env)).json() as Promise<Record<string, any>>;
  const tag = `t${String(Date.now()).slice(-9)}`;
  let ids: { user: string; pro: string; place: string; kribi: string; douala: string };

  beforeAll(async () => {
    const [city] = await db.execute<{ kribi: string; douala: string }>(sql`SELECT
      (SELECT id FROM cities WHERE name = 'Kribi' AND country_code = 'CM') AS kribi, (SELECT id FROM cities WHERE name = 'Douala' AND country_code = 'CM') AS douala`);
    const [u] = await db.execute<{ id: string }>(sql`INSERT INTO users (password_hash, first_name, last_name, country_code, language, member_id)
      VALUES ('x', 'Test', 'Smart', 'CM', 'fr', ${tag}) RETURNING id`);
    const [pro] = await db.execute<{ id: string }>(sql`INSERT INTO pro_profiles (user_id, kind, display_name, slug, country_code, city_id, published, verification_status, location)
      VALUES (${u.id}, 'independent', 'Jean Plomberie Express', ${tag}, 'CM', ${city.douala}, true, 'approved', (SELECT location FROM cities WHERE id = ${city.douala})) RETURNING id`);
    await db.execute(sql`INSERT INTO pro_trades (pro_id, trade_id, is_primary) SELECT ${pro.id}, id, true FROM trades WHERE slug = 'plombier'`);
    const [pl] = await db.execute<{ id: string }>(sql`INSERT INTO lodging_establishments (owner_id, trade_name, slug, type, country_code, city_id, address, phone, amenities, currency_code, status, description)
      VALUES (${u.id}, 'Résidence Les Cocotiers', ${tag}, 'apartment', 'CM', ${city.kribi}, 'Bord de mer', '+237600000000', '{air_conditioning,pool,wifi}', 'XAF', 'verified', 'Appartements meublés face à la plage') RETURNING id`);
    await db.execute(sql`INSERT INTO lodging_units (establishment_id, name, max_guests, price_night_minor, amenities) VALUES (${pl.id}, 'Appartement 2 chambres', 4, 25000, '{kitchen}')`);
    ids = { user: u.id, pro: pro.id, place: pl.id, kribi: city.kribi, douala: city.douala };
  });

  afterAll(async () => {
    if (!ids) return client.end();
    await db.execute(sql`DELETE FROM lodging_units WHERE establishment_id = ${ids.place}`);
    await db.execute(sql`DELETE FROM lodging_establishments WHERE id = ${ids.place}`);
    await db.execute(sql`DELETE FROM pro_trades WHERE pro_id = ${ids.pro}`);
    await db.execute(sql`DELETE FROM pro_profiles WHERE id = ${ids.pro}`);
    await db.execute(sql`DELETE FROM users WHERE id = ${ids.user}`);
    await client.end();
  });

  it("finds the plumber from a phrase with the city, and from a need", async () => {
    const r = await get(`/pros/search?q=${encodeURIComponent("plombier à Douala")}`);
    expect(r.results.map((x: { id: string }) => x.id)).toContain(ids.pro);
    expect(r.understood.trades[0].slug).toBe("plombier");
    expect(r.understood.city.id).toBe(ids.douala);
    const need = await get(`/pros/search?q=${encodeURIComponent("une fuite sous mon évier")}`);
    expect(need.results.map((x: { id: string }) => x.id)).toContain(ids.pro);
    const typo = await get(`/pros/search?q=plonbier`);
    expect(typo.understood.corrected).toBe("plombier");
    expect(typo.results.map((x: { id: string }) => x.id)).toContain(ids.pro);
  });

  it("finds a pro by name, lets the client remove the city, and logs only finished searches", async () => {
    const byName = await get(`/pros/search?q=${encodeURIComponent("plomberie express")}`);
    expect(byName.results.map((x: { id: string }) => x.id)).toContain(ids.pro);
    const kribi = await get(`/pros/search?q=${encodeURIComponent("plombier à Kribi")}`);
    expect(kribi.results.map((x: { id: string }) => x.id)).not.toContain(ids.pro);
    const freed = await get(`/pros/search?q=${encodeURIComponent("plombier à Kribi")}&ignore=city`);
    expect(freed.results.map((x: { id: string }) => x.id)).toContain(ids.pro);
    const live = await get(`/pros/search?q=${encodeURIComponent("plombier live")}&live=1`);
    expect(live.logId).toBeNull();
    expect(byName.logId).toBeTruthy();
  });

  it("reads a lodging phrase into filters", async () => {
    const r = await get(`/place/search?country=CM&guests=2&q=${encodeURIComponent("appart climatisé avec piscine à Kribi pour 4 personnes moins de 30 000")}`);
    expect(r.results.map((x: { id: string }) => x.id)).toContain(ids.place);
    expect(r.understood).toMatchObject({ type: "apartment", guests: 4, maxPrice: 30000, city: { id: ids.kribi } });
    expect(r.understood.amenities).toEqual(expect.arrayContaining(["air_conditioning", "pool"]));
    const tooCheap = await get(`/place/search?q=${encodeURIComponent("appart à Kribi moins de 20 000")}`);
    expect(tooCheap.results.map((x: { id: string }) => x.id)).not.toContain(ids.place);
    const tooBig = await get(`/place/search?q=${encodeURIComponent("appart à Kribi pour 6 personnes")}`);
    expect(tooBig.results.map((x: { id: string }) => x.id)).not.toContain(ids.place);
  });

  it("orders cheapest first for « pas chère », finds a name with a typo, and asks the AI for a vague phrase", async () => {
    const cheap = await get(`/place/search?q=${encodeURIComponent("chambre pas chère à Kribi")}`);
    expect(cheap.understood.cheap).toBe(true);
    const name = await get(`/place/search?q=${encodeURIComponent("cocotier")}`);
    expect(name.results.map((x: { id: string }) => x.id)).toContain(ids.place);
    // In SEARCH, a product next to a city does not list the city's lodgings; the city alone does.
    const product = await get(`/place/search?live=1&q=${encodeURIComponent("iphone à Kribi")}`);
    expect(product.results.map((x: { id: string }) => x.id)).not.toContain(ids.place);
    const city = await get(`/place/search?live=1&q=Kribi`);
    expect(city.results.map((x: { id: string }) => x.id)).toContain(ids.place);
    const guesthouse = await get(`/place/search?live=1&q=${encodeURIComponent("maison d'hôtes à Kribi")}`);
    expect(guesthouse.understood.type).toBe("guesthouse");
    const before = aiCalls;
    const vague = await get(`/place/search?q=${encodeURIComponent(`un endroit calme pour se reposer ${tag}`)}`);
    expect(aiCalls).toBe(before + 1);
    expect(vague.understood?.amenities ?? []).not.toContain("pool");
  });
});
