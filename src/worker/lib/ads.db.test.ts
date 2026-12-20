import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client";
import type { AppEnv, Env, SessionUser } from "../env";
import { adminAdsRoutes, adsRoutes, myAdsRoutes } from "../routes/ads";
import { computeInterests, runAdJobs } from "./ads";
import { ApiError } from "./http";
import { walletId } from "./wallet";

/** Runs against a test database only (TEST_DATABASE_URL): test accounts and ads, removed at the end. */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("NOHIVO ADS", () => {
  const { db, client } = createDb(url ?? "postgres://x", false);
  const tag = `za${String(Date.now()).slice(-8)}`;
  const ids: Record<string, string> = {};
  let cityId = "";
  let otherCityId = "";
  let as: SessionUser | null = null;
  const app = new Hono<AppEnv>();
  app.onError((e, c) => (e instanceof ApiError ? c.json({ error: e.code }, e.status as 403) : c.json({ error: String(e) }, 500)));
  app.use("*", async (c, next) => {
    c.set("db", db);
    c.set("user", as);
    c.set("sessionId", null);
    await next();
  });
  app.route("/ads", adsRoutes);
  app.route("/me/ads", myAdsRoutes);
  app.route("/admin/ads", adminAdsRoutes);

  const user = (key: string, extra: Partial<SessionUser> = {}) => ({
    id: ids[key], countryCode: "CM", cityId, language: "fr", emailVerifiedAt: new Date(), permissions: [] as string[], roles: [], ...extra,
  }) as unknown as SessionUser;
  const call = async (who: SessionUser | null, path: string, init?: RequestInit) => {
    as = who;
    const r = await app.request(path, init, {} as Env);
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  };
  const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const create = (who: SessionUser, data: Record<string, unknown>) => {
    const form = new FormData();
    form.set("data", JSON.stringify(data));
    return call(who, "/me/ads/campaigns", { method: "POST", body: form });
  };
  const balance = async (key: string) => {
    const [w] = await db.execute<{ b: number }>(sql`SELECT balance_minor::float8 AS b FROM wallets WHERE user_id = ${ids[key]} AND currency_code = 'XAF'`);
    return Number(w?.b ?? 0);
  };
  const campaign = async (id: string) => {
    const [c] = await db.execute<{ status: string; impressions: number; clicks: number; spent: number; refunded: number }>(sql`SELECT status, impressions, clicks,
      spent_minor::float8 AS spent, refunded_minor::float8 AS refunded FROM ad_campaigns WHERE id = ${id}`);
    return c;
  };

  beforeAll(async () => {
    const cities = await db.execute<{ id: string }>(sql`SELECT id FROM cities WHERE country_code = 'CM' ORDER BY name LIMIT 2`);
    cityId = cities[0].id;
    otherCityId = cities[1].id;
    for (const [i, key] of ["advertiser", "viewer", "admin", "other"].entries()) {
      const [u] = await db.execute<{ id: string }>(sql`INSERT INTO users (password_hash, first_name, last_name, country_code, city_id, language, member_id, email, email_verified_at)
        VALUES ('x', ${key}, 'Test', 'CM', ${key === "other" ? otherCityId : cityId}, 'fr', ${`${tag}${i}`}, ${`${tag}${i}@test.local`}, now()) RETURNING id`);
      ids[key] = u.id;
    }
    await walletId(db, ids.advertiser, "XAF");
    await db.execute(sql`UPDATE wallets SET balance_minor = 100000 WHERE user_id = ${ids.advertiser}`);
  });

  afterAll(async () => {
    await db.execute(sql`DELETE FROM ad_campaigns WHERE advertiser_id = ${ids.advertiser}`);
    await client.end();
  });

  it("takes a search ad's budget from the wallet and keeps it off screen until NOHIVO approves it", async () => {
    const r = await create(user("advertiser"), { placement: "search", title: `Plomberie ${tag}`, country: "CM", keywords: ["Plombier"], dailyBudget: 2000, days: 2 });
    expect(r.status).toBe(201);
    ids.search = r.body.id;
    expect(await balance("advertiser")).toBe(96000);
    const off = await call(user("viewer"), "/ads/serve?placement=search&q=plombier%20akwa");
    expect(off.body.ads.find((a: { id: string }) => a.id === ids.search)).toBeUndefined();
    const denied = await call(user("viewer"), `/admin/ads/campaigns/${ids.search}/approve`, { method: "POST" });
    expect(denied.status).toBe(403);
    const ok = await call(user("admin", { permissions: ["ads.manage"] }), `/admin/ads/campaigns/${ids.search}/approve`, { method: "POST" });
    expect(ok.status).toBe(200);
  });

  it("shows a search ad for its words, counts one view per person per day and charges each person's first click", async () => {
    const shown = await call(user("viewer"), "/ads/serve?placement=search&q=Plombier%20Akwa");
    const ad = shown.body.ads.find((a: { id: string }) => a.id === ids.search);
    expect(ad.why[0]).toContain("plombier");
    const none = await call(user("viewer"), "/ads/serve?placement=search&q=coiffeur");
    expect(none.body.ads.find((a: { id: string }) => a.id === ids.search)).toBeUndefined();
    await call(user("viewer"), "/ads/serve?placement=search&q=plombier");
    expect((await campaign(ids.search)).impressions).toBe(1);
    await call(user("advertiser"), "/ads/serve?placement=search&q=plombier");
    expect((await campaign(ids.search)).impressions).toBe(1);
    await call(user("viewer"), `/ads/${ids.search}/click`, { method: "POST" });
    await call(user("viewer"), `/ads/${ids.search}/click`, { method: "POST" });
    await call(user("advertiser"), `/ads/${ids.search}/click`, { method: "POST" });
    const c = await campaign(ids.search);
    expect(c.clicks).toBe(1);
    expect(c.spent).toBe(50);
  });

  it("refuses an ad aimed at interests that too few people share", async () => {
    const r = await create(user("advertiser"), { placement: "search", title: `Audience ${tag}`, country: "CM", interests: ["plomberie-sanitaires"], dailyBudget: 1000, days: 1 });
    expect(r.status).toBe(422);
    expect(r.body.error).toBe("audience_too_small");
    expect(await balance("advertiser")).toBe(96000);
  });

  it("builds interests only for people who said yes, from the sources they left on", async () => {
    await db.execute(sql`INSERT INTO search_logs (domain, query, normalized, criteria, understood_by, result_count, duration_ms, ai_neurons, user_id)
      SELECT 'pro', ${`plombier ${tag}`}, ${`plombier ${tag}`}, jsonb_build_object('trades', jsonb_build_array(t.slug)), 'rules', 1, 10, 0, ${ids.viewer}
      FROM trades t JOIN categories c ON c.id = t.category_id WHERE c.slug = 'plomberie-sanitaires' LIMIT 1`);
    await computeInterests(db, ids.viewer);
    let s = await call(user("viewer"), "/me/ads/settings");
    expect(s.body.consent).toBeNull();
    expect(s.body.interests).toHaveLength(0);
    s = await call(user("viewer"), "/me/ads/consent", json("PUT", { consent: true }));
    expect(s.body.interests.map((i: { code: string }) => i.code)).toContain("plomberie-sanitaires");
    s = await call(user("viewer"), "/me/ads/sources", json("PUT", { search: false }));
    expect(s.body.sources.search).toBe(false);
    expect(s.body.interests).toHaveLength(0);
    s = await call(user("viewer"), "/me/ads/sources", json("PUT", { search: true }));
    s = await call(user("viewer"), "/me/ads/interests/plomberie-sanitaires/remove", { method: "POST" });
    expect(s.body.interests[0]).toMatchObject({ code: "plomberie-sanitaires", blocked: true });
    await computeInterests(db, ids.viewer);
    s = await call(user("viewer"), "/me/ads/settings");
    expect(s.body.interests.filter((i: { blocked: boolean }) => !i.blocked)).toHaveLength(0);
    s = await call(user("viewer"), "/me/ads/consent", json("PUT", { consent: false }));
    expect(s.body.consent).toBe(false);
    await db.execute(sql`DELETE FROM search_logs WHERE normalized = ${`plombier ${tag}`}`);
  });

  it("charges a home banner its day price at the first view of the day, only in its cities", async () => {
    const r = await create(user("advertiser"), { placement: "home", title: `Accueil ${tag}`, country: "CM", cityIds: [cityId], days: 3 });
    expect(r.status).toBe(201);
    ids.home = r.body.id;
    expect(await balance("advertiser")).toBe(96000 - 15000);
    await call(user("admin", { permissions: ["ads.manage"] }), `/admin/ads/campaigns/${ids.home}/approve`, { method: "POST" });
    const elsewhere = await call(user("other", { cityId: otherCityId }), "/ads/serve?placement=home&n=3");
    expect(elsewhere.body.ads.find((a: { id: string }) => a.id === ids.home)).toBeUndefined();
    await call(user("viewer"), "/ads/serve?placement=home&n=3");
    await call(null, "/ads/serve?placement=home&n=3");
    const c = await campaign(ids.home);
    expect(c.spent).toBe(5000);
    // The day's budget is used: no more showing today.
    const later = await call(user("viewer"), "/ads/serve?placement=home&n=3");
    expect(later.body.ads.find((a: { id: string }) => a.id === ids.home)).toBeUndefined();
  });

  it("gives back what was not spent when the advertiser stops, and everything when NOHIVO refuses", async () => {
    const stop = await call(user("advertiser"), `/me/ads/campaigns/${ids.search}/stop`, { method: "POST" });
    expect(stop.body.refunded).toBe(3950);
    expect(await balance("advertiser")).toBe(81000 + 3950);
    const r = await create(user("advertiser"), { placement: "search", title: `Refus ${tag}`, country: "CM", dailyBudget: 1000, days: 2 });
    const reject = await call(user("admin", { permissions: ["ads.manage"] }), `/admin/ads/campaigns/${r.body.id}/reject`, json("POST", { reason: "Image floue" }));
    expect(reject.body.refunded).toBe(2000);
    expect((await campaign(r.body.id)).status).toBe("rejected");
    expect(await balance("advertiser")).toBe(84950);
  });

  it("ends an ad whose days are over and returns the rest", async () => {
    await db.execute(sql`UPDATE ad_campaigns SET ends_at = now() - interval '1 minute' WHERE id = ${ids.home}`);
    await runAdJobs(db, false);
    const c = await campaign(ids.home);
    expect(c.status).toBe("ended");
    expect(c.refunded).toBe(10000);
    expect(await balance("advertiser")).toBe(94950);
  });
});
