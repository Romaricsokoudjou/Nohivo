import { afterAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client";
import type { Env } from "../env";
import { AI_DAILY_LIMIT, indexShop, searchShop, understandShop } from "./smartSearch";

/**
 * Runs against a test database only (TEST_DATABASE_URL), with a fake Workers AI:
 * - the reader answers a fixed JSON (including values the phrase does not support, which must be dropped);
 * - the vectors are word counts hashed into 768 numbers, enough to check the meaning search path.
 */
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

let chatCalls = 0;
let firstReaderDown = false;
const fakeAi = {
  async run(model: string, input: { input?: string[]; messages?: { content: string }[] }) {
    if (model.includes("embedding")) return { data: (input.input ?? []).map((t) => ({ embedding: fakeVector(t) })), usage: { prompt_tokens: 10 } };
    if (firstReaderDown && model.includes("fp8-fast")) throw new Error("5035: model not available");
    chatCalls++;
    return {
      choices: [{ message: { content: 'Voici {"categories":["earbuds","nope"],"brand":"apple","maxPrice":90000,"color":"blanc","features":["musique"],"keywords":["ecouteurs"]}' } }],
      usage: { prompt_tokens: 600, completion_tokens: 60 },
    };
  },
};

describe.skipIf(!url)("smart search with the database", () => {
  const { db, client } = createDb(url ?? "postgres://x", false);
  const env = { AI: fakeAi } as unknown as Env;
  afterAll(() => client.end());

  it("indexes the visible products with a vector", async () => {
    await indexShop(env, db, 500);
    const [r] = await db.execute<{ n: number; v: number }>(sql`SELECT count(*)::int AS n, count(embedding)::int AS v FROM search_documents WHERE domain = 'shop'`);
    expect(r.n).toBeGreaterThan(0);
    expect(r.v).toBe(r.n);
  });

  it("asks the AI once for a long phrase, then uses the cache, and drops what the phrase does not say", async () => {
    const phrase = `un truc pour ecouter la musique sans fil ${Date.now()}`;
    const before = chatCalls;
    const first = await understandShop(env, db, phrase);
    expect(first.by).toBe("ai");
    expect(first.neurons).toBeGreaterThan(0);
    expect(first.criteria.categories).toEqual(["earbuds"]);
    expect(first.criteria.brand).toBeUndefined();
    expect(first.criteria.color).toBeUndefined();
    expect(first.criteria.maxPrice).toBeUndefined();
    const second = await understandShop(env, db, phrase);
    expect(second.by).toBe("cache");
    expect(chatCalls).toBe(before + 1);
  });

  it("falls back to the next reader and keeps why the first did not answer", async () => {
    firstReaderDown = true;
    try {
      const r = await understandShop(env, db, `un truc pour ecouter la musique sans fil encore ${Date.now()}`);
      expect(r.by).toBe("ai");
      expect(r.error).toContain("5035");
      expect(r.criteria.categories).toEqual(["earbuds"]);
    } finally {
      firstReaderDown = false;
    }
  });

  it("does not ask the AI for a short search", async () => {
    const before = chatCalls;
    const r = await understandShop(env, db, "iphone 16");
    expect(r.by).toBe("rules");
    expect(chatCalls).toBe(before);
  });

  it("stops asking the AI past the daily allowance", async () => {
    expect(AI_DAILY_LIMIT).toBeGreaterThan(0);
    await db.execute(sql`INSERT INTO search_logs (domain, query, normalized, understood_by) SELECT 'shop', 'x', 'x', 'ai' FROM generate_series(1, ${AI_DAILY_LIMIT})`);
    try {
      const r = await understandShop(env, db, `je cherche quelque chose pour charger vite ${Date.now()}`);
      expect(r.by).toBe("rules");
    } finally {
      await db.execute(sql`DELETE FROM search_logs WHERE query = 'x' AND normalized = 'x'`);
    }
  });

  it("finds by meaning and never shows an alternative as the product asked for", async () => {
    const { cardSelect, cardFrom, visible } = await import("../routes/storeCatalog");
    const u = await understandShop(env, db, "iphone 15 pro max");
    const r = await searchShop(env, db, { text: "iphone 15 pro max", criteria: u.criteria, cardSelect, cardFrom, visible, overrides: {}, page: 1, lang: "fr" });
    expect(r.results.map((h) => h.product.name)).not.toContain("iPhone 15 Pro Max");
    expect(r.alternatives.length).toBeGreaterThan(0);
    for (const a of r.alternatives) expect(a.differences.length).toBeGreaterThan(0);
  });

  it("keeps prices from the catalogue", async () => {
    const { cardSelect, cardFrom, visible } = await import("../routes/storeCatalog");
    const u = await understandShop(env, db, "samsung moins de 200k");
    const r = await searchShop(env, db, { text: "samsung moins de 200k", criteria: u.criteria, cardSelect, cardFrom, visible, overrides: {}, page: 1, lang: "fr" });
    expect(r.results.length).toBeGreaterThan(0);
    for (const h of r.results) expect(Number(h.product.priceMinor)).toBeLessThanOrEqual(200000);
  });
});
