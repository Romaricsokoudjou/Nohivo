import { afterAll, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client";
import type { AppEnv, Env } from "../env";
import { searchRoutes } from "../routes/search";
import { ApiError } from "./http";
import { indexShop } from "./smartSearch";

/** Runs against a test database only (TEST_DATABASE_URL), with a fake Workers AI that "sees" a Samsung phone. */
const url = process.env.TEST_DATABASE_URL;

function fakeVector(text: string): number[] {
  const v = new Array(768).fill(0);
  for (const w of text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter((x) => x.length > 2)) {
    let h = 0;
    for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    v[h % 768] += 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

let seen = '{"product":true,"category":"samsung","brand":"samsung","model":"galaxy a17","color":"noir","query":"samsung galaxy a17 noir"}';
let visionDown = false;
let lastVisionInput: unknown = null;
const fakeAi = {
  async run(model: string, input: { input?: string[]; messages?: unknown[] }) {
    if (model.includes("embedding")) {
      // A photo comes as messages: its vector looks like the words « samsung galaxy smartphone ».
      if (input.messages) return { data: [{ embedding: fakeVector("samsung galaxy smartphone telephone") }], usage: { prompt_tokens: 260 } };
      return { data: (input.input ?? []).map((t) => ({ embedding: fakeVector(t) })), usage: { prompt_tokens: 10 } };
    }
    if (visionDown) throw new Error("3040: capacity");
    lastVisionInput = input;
    return { choices: [{ message: { content: seen } }], usage: { prompt_tokens: 600, completion_tokens: 40 } };
  },
};

describe.skipIf(!url)("search by photo", () => {
  const { db, client } = createDb(url ?? "postgres://x", false);
  const env = { AI: fakeAi } as unknown as Env;
  const app = new Hono<AppEnv>();
  app.onError((e, c) => (e instanceof ApiError ? c.json({ error: e.code }, e.status as 422) : c.json({ error: String(e) }, 500)));
  app.use("*", async (c, next) => { c.set("db", db); c.set("user", null); c.set("sessionId", null); await next(); });
  app.route("/search", searchRoutes);
  const photo = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQ==";
  const post = async (body: unknown) => {
    const r = await app.request("/search/shop/photo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, env,
      { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext);
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  };
  afterAll(async () => {
    await db.execute(sql`DELETE FROM search_logs WHERE criteria ? '_photo'`);
    await client.end();
  });

  it("finds the phone seen on the photo, sends the photo to the vision model with thinking off, and keeps no image", async () => {
    await indexShop(env, db, 500);
    const r = await post({ image: photo });
    expect(r.status).toBe(200);
    expect(r.body.photo.read).toBe("samsung galaxy a17 noir");
    expect(r.body.products[0].name).toBe("Samsung Galaxy A17 5G");
    expect(JSON.stringify(lastVisionInput)).toContain("enable_thinking");
    const [log] = await db.execute<{ query: string; criteria: string }>(sql`SELECT query, criteria::text FROM search_logs WHERE id = ${r.body.logId}`);
    expect(log.query).toBe("photo : samsung galaxy a17 noir");
    expect(log.criteria).not.toContain("base64");
  });

  it("shows the closest products when the exact model is not sold", async () => {
    seen = '{"product":true,"category":"iphone","brand":"apple","model":"iphone 13","query":"iphone 13"}';
    const r = await post({ image: photo });
    expect(r.body.products).toHaveLength(0);
    expect(r.body.alternatives.length).toBeGreaterThan(0);
    expect(r.body.alternatives[0].differences[0]).toContain("au lieu de");
  });

  it("says when the photo shows no device, still works on the vector alone, and refuses other files", async () => {
    seen = '{"product":false}';
    expect((await post({ image: photo })).body.photo.product).toBe(false);
    visionDown = true;
    const vectorOnly = await post({ image: photo });
    expect(vectorOnly.status).toBe(200);
    expect(vectorOnly.body.products.length + vectorOnly.body.alternatives.length).toBeGreaterThan(0);
    visionDown = false;
    expect((await post({ image: "data:image/svg+xml;base64,PHN2Zz4=" })).status).toBe(422);
  });
});
