import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client";
import type { AppEnv, Env, SessionUser } from "../env";
import { adminSearchRoutes } from "../routes/searchAdmin";
import { ApiError } from "./http";

/** Runs against a test database only (TEST_DATABASE_URL): a few test searches and clicks, removed at the end. */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("ADMIN NOHIVO SMART SEARCH", () => {
  const { db, client } = createDb(url ?? "postgres://x", false);
  const tag = `zz${String(Date.now()).slice(-8)}`;
  let userId = "";
  let permissions: string[] = ["stats.read"];
  const app = new Hono<AppEnv>();
  app.onError((e, c) => (e instanceof ApiError ? c.json({ error: e.code }, e.status as 403) : c.json({ error: String(e) }, 500)));
  app.use("*", async (c, next) => {
    c.set("db", db);
    c.set("user", { id: userId, permissions, adminRole: "super_admin" } as unknown as SessionUser);
    c.set("sessionId", null);
    await next();
  });
  app.route("/admin/search", adminSearchRoutes);
  const call = async (path: string, init?: RequestInit) => {
    const r = await app.request(path, init, {} as Env);
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  };

  beforeAll(async () => {
    const [u] = await db.execute<{ id: string }>(sql`INSERT INTO users (password_hash, first_name, last_name, country_code, language, member_id)
      VALUES ('x', 'Admin', 'Search', 'CM', 'fr', ${tag}) RETURNING id`);
    userId = u.id;
    // Three searches: one found and opened, one found nothing (twice, by the AI once).
    const [found] = await db.execute<{ id: string }>(sql`INSERT INTO search_logs (domain, query, normalized, understood_by, result_count, duration_ms, ai_neurons)
      VALUES ('shop', ${`iphone ${tag}`}, ${`iphone ${tag}`}, 'rules', 5, 300, 0) RETURNING id`);
    await db.execute(sql`INSERT INTO search_clicks (log_id, ref_id, position) VALUES (${found.id}, gen_random_uuid(), 0)`);
    await db.execute(sql`INSERT INTO search_logs (domain, query, normalized, criteria, understood_by, result_count, duration_ms, ai_neurons, user_id) VALUES
      ('pro', ${`soudeur ${tag}`}, ${`soudeur ${tag}`}, '{"trades":["soudeur"],"_diag":{"aiError":"5035"}}', 'ai', 0, 2400, 7.5, ${userId}),
      ('pro', ${`Soudeur ${tag}`}, ${`soudeur ${tag}`}, '{"trades":["soudeur"]}', 'cache', 0, 200, 0, NULL)`);
  });

  afterAll(async () => {
    await db.execute(sql`DELETE FROM search_logs WHERE normalized LIKE ${`%${tag}`}`);
    await db.execute(sql`DELETE FROM search_synonyms WHERE term = ${tag}`);
    // The audit journal cannot be erased, so the test account stays with its audit lines.
    await client.end();
  });

  it("counts searches, searches without result, opened results and the AI", async () => {
    const { body } = await call("/admin/search/overview?days=1");
    const pro = body.domains.find((d: { domain: string }) => d.domain === "pro");
    expect(pro.searches).toBeGreaterThanOrEqual(2);
    expect(pro.noResult).toBeGreaterThanOrEqual(2);
    expect(pro.readByAi).toBeGreaterThanOrEqual(1);
    expect(pro.aiErrors).toBeGreaterThanOrEqual(1);
    const shop = body.domains.find((d: { domain: string }) => d.domain === "shop");
    expect(shop.withClick).toBeGreaterThanOrEqual(1);
    expect(body.today.aiLimit).toBe(700);
    expect(body.cost.paidUsd).toBeGreaterThanOrEqual(0);
  });

  it("groups searches without result and keeps the latest understanding", async () => {
    const { body } = await call("/admin/search/no-results?days=1&domain=pro");
    const row = body.searches.find((s: { normalized: string }) => s.normalized === `soudeur ${tag}`);
    expect(row.searches).toBe(2);
    expect(row.criteria._diag).toBeUndefined();
    const top = await call("/admin/search/top?days=1&domain=shop");
    expect(top.body.searches.find((s: { normalized: string }) => s.normalized === `iphone ${tag}`).withClick).toBe(1);
    const recent = await call("/admin/search/recent?days=1&domain=pro");
    expect(recent.body.searches.some((s: { aiError: string | null }) => s.aiError === "5035")).toBe(true);
  });

  it("lets only catalog managers add and switch off a shop synonym", async () => {
    const denied = await call("/admin/search/synonyms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ term: tag, expandsTo: "enceinte" }) });
    expect(denied.status).toBe(403);
    permissions = ["stats.read", "catalog.manage"];
    const added = await call("/admin/search/synonyms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ term: tag, expandsTo: "Enceinte" }) });
    expect(added.status).toBe(201);
    expect(added.body.expandsTo).toBe("enceinte");
    const off = await call(`/admin/search/synonyms/${added.body.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ active: false }) });
    expect(off.status).toBe(200);
    const list = await call("/admin/search/synonyms");
    expect(list.body.synonyms.find((s: { id: string }) => s.id === added.body.id).active).toBe(false);
  });
});
