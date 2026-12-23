import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client";
import type { AppEnv, SessionUser } from "../env";
import { ApiError } from "../lib/http";
import { lingerieRoutes, lingerieSupplierRoutes, myLingerieRoutes, adminLingerieRoutes } from "./lingerie";
import { adminPromotionRoutes, promotionRoutes, runBlackFriday } from "./promotions";
import { storeCatalogRoutes } from "./storeCatalog";
import { mySupplierRoutes } from "./storeSuppliers";

/**
 * NOHIVO LINGERIE and promotions against a test database only (TEST_DATABASE_URL, every migration applied).
 * Checks the rules Romaric gave: lingerie never mixed into the Boutique, adult categories behind the 18+ door and the
 * countries opened, coffees and sweets only with an authorization number, a supplier's article on sale at once,
 * the admin promotion in a zone and the Friday Black Friday.
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("NOHIVO LINGERIE with the database", () => {
  const { db, client } = createDb(url ?? "postgres://x", false);
  let current: Partial<SessionUser> | null = null;
  const app = new Hono<AppEnv>();
  app.use(async (c, next) => {
    c.set("db", db);
    c.set("user", current as SessionUser | null);
    await next();
  });
  app.route("/me/lingerie/supplier", lingerieSupplierRoutes);
  app.route("/me/lingerie", myLingerieRoutes);
  app.route("/lingerie", lingerieRoutes);
  app.route("/admin/lingerie", adminLingerieRoutes);
  app.route("/store/promotions", promotionRoutes);
  app.route("/admin/promotions", adminPromotionRoutes);
  app.route("/store/catalog", storeCatalogRoutes);
  app.route("/me/store/supplier", mySupplierRoutes);
  app.onError((err, c) => (err instanceof ApiError ? c.json({ error: err.code }, err.status) : c.json({ error: String(err) }, 500)));
  const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined, props: {} } as unknown as ExecutionContext;
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.fetch(new Request(`http://t${path}`, {
      method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
    }), {} as never, ctx);
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const ids: Record<string, string> = {};
  const as = (who: "client" | "supplier" | "admin" | null, extra: Partial<SessionUser> = {}) => {
    current = who ? { id: ids[who], countryCode: "CM", cityId: null, language: "fr", permissions: who === "admin" ? ["store.read", "store.products"] : [], adminZones: [], firstName: who, lastName: "T", ...extra } : null;
  };

  beforeAll(async () => {
    const mk = async (k: string) => {
      const [u] = (await db.execute(sql`INSERT INTO users (password_hash, first_name, last_name, country_code, language, member_id)
        VALUES ('x', ${k}, 'T', 'CM', 'fr', ${`LG${Math.floor(Math.random() * 1e8)}`}) RETURNING id`)) as unknown as { id: string }[];
      ids[k] = u.id;
    };
    await mk("client"); await mk("supplier"); await mk("admin");
    const house = await db.execute(sql`SELECT id FROM store_shops WHERE is_house`);
    if (!house.length) {
      await db.execute(sql`INSERT INTO store_shops (owner_id, status, trade_name, company_name, slug, city, country_code, commission_bp, is_house, activated_at)
        VALUES (${ids.admin}, 'active', 'NOHIVO', 'NOHIVO', ${`nohivo-${Date.now()}`}, 'Douala', 'CM', 1000, true, now())`);
    }
    await db.execute(sql`INSERT INTO store_suppliers (user_id, nif) VALUES (${ids.supplier}, 'M0123456789') ON CONFLICT DO NOTHING`);
  });
  afterAll(() => client.end());

  it("asks the supplier to confirm 18+, then publishes an article on sale at once", async () => {
    as("supplier");
    expect((await call("POST", "/me/lingerie/supplier/products", { categoryCode: "lingerie-femme", name: "Ensemble dentelle", variants: [{ color: "Noir", size: "M", priceMinor: 15000 }] })).json.error).toBe("lingerie_adult_required");
    expect((await call("POST", "/me/lingerie/age", { birthDate: "2010-01-01" })).json.error).toBe("lingerie_under_18");
    expect((await call("POST", "/me/lingerie/age", { birthDate: "1990-02-30" })).json.error).toBe("birth_date_invalid");
    expect((await call("POST", "/me/lingerie/age", { birthDate: "1990-05-12" })).status).toBe(200);
    const r = await call("POST", "/me/lingerie/supplier/products", { categoryCode: "lingerie-femme", name: "Ensemble dentelle", brand: "Rosa", variants: [{ color: "Noir", size: "M", priceMinor: 15000 }] });
    expect(r.status).toBe(201);
    ids.lace = r.json.id as string;
    const toy = await call("POST", "/me/lingerie/supplier/products", { categoryCode: "lingerie-sextoys", name: "Article 18", variants: [{ priceMinor: 20000 }] });
    ids.toy = toy.json.id as string;
    expect((await call("POST", "/me/lingerie/supplier/products", { categoryCode: "lingerie-gourmandises", name: "Café", variants: [{ priceMinor: 3000 }] })).json.error).toBe("lingerie_authorization_missing");
    const cat = await call("POST", "/me/lingerie/supplier/categories", { name: "Bodys", adult: false });
    expect(cat.status).toBe(201);
    const mine = await call("GET", "/me/lingerie/supplier/products");
    expect((mine.json.products as unknown[]).length).toBe(2);
  });

  it("never mixes lingerie into the Boutique, and shows it in its own department", async () => {
    as("client");
    const boutique = await call("GET", "/store/catalog/products?q=dentelle");
    expect((boutique.json.products as { id: string }[]).some((p) => p.id === ids.lace)).toBe(false);
    const meta = await call("GET", "/store/catalog/meta");
    expect((meta.json.categories as { code: string }[]).some((c) => c.code.startsWith("lingerie"))).toBe(false);
    const home = await call("GET", "/lingerie/home");
    const cats = home.json.categories as { code: string; locked: boolean }[];
    expect(cats.find((c) => c.code === "lingerie-sextoys")?.locked).toBe(true);
    expect(cats.find((c) => c.code === "lingerie-femme")?.locked).toBe(false);
    expect((home.json.products as { id: string }[]).map((p) => p.id)).toContain(ids.lace);
    expect((home.json.products as { id: string }[]).map((p) => p.id)).not.toContain(ids.toy);
    const search = await call("GET", "/lingerie/products?q=dentelle");
    expect((search.json.products as { id: string }[]).map((p) => p.id)).toContain(ids.lace);
  });

  it("opens adult articles after the 18+ door, and only in an opened country", async () => {
    as("client");
    expect((await call("GET", `/store/catalog/products/${ids.toy}`)).json.error).toBe("lingerie_adult_required");
    expect((await call("GET", `/store/catalog/products/${ids.lace}`)).status).toBe(200);
    await call("POST", "/me/lingerie/age", { birthDate: "1995-03-03" });
    expect((await call("GET", `/store/catalog/products/${ids.toy}`)).status).toBe(200);
    expect((await call("GET", `/store/catalog/products/${ids.toy}?country=GA`)).json.error).toBe("lingerie_closed_here");
    const list = await call("GET", "/lingerie/products?category=lingerie-sextoys");
    expect((list.json.products as { id: string }[]).map((p) => p.id)).toContain(ids.toy);
  });

  it("keeps each supplier application's ticks apart", async () => {
    as("supplier");
    const store = await call("GET", "/me/store/supplier");
    expect((store.json.products as { id: string }[]).some((p) => p.id === ids.lace)).toBe(false);
    const lingerie = await call("GET", "/me/store/supplier?app=lingerie");
    expect((lingerie.json.products as { id: string; offered: boolean }[]).find((p) => p.id === ids.lace)?.offered).toBe(true);
    await call("PUT", "/me/store/supplier/offers", { productIds: [] });
    const after = await call("GET", "/me/store/supplier?app=lingerie");
    expect((after.json.products as { id: string; offered: boolean }[]).find((p) => p.id === ids.lace)?.offered).toBe(true);
  });

  it("lets the administrator close a country and run a promotion in a zone", async () => {
    as("admin");
    expect((await call("PUT", "/admin/lingerie/rules", { rules: { CM: { adult: false, closed: [] } } })).status).toBe(200);
    as("client");
    expect((await call("GET", `/store/catalog/products/${ids.toy}`)).json.error).toBe("lingerie_closed_here");
    as("admin");
    await call("PUT", "/admin/lingerie/rules", { rules: { CM: { adult: true, closed: [] }, CA: { adult: true, closed: [] }, CD: { adult: true, closed: [] } } });
    const found = await call("GET", "/admin/promotions/products?q=dentelle");
    expect((found.json.products as { id: string }[]).map((p) => p.id)).toContain(ids.lace);
    const promo = await call("POST", "/admin/promotions", { productId: ids.lace, percent: 20, days: 3, countries: ["CA"] });
    expect(promo.status).toBe(201);
    as("client");
    expect((await call("GET", "/store/promotions/banner")).json.products).toEqual([]);
    const ca = await call("GET", "/store/promotions/banner?country=CA");
    expect((ca.json.products as { id: string; promoBp: number }[]).find((p) => p.id === ids.lace)?.promoBp).toBe(2000);
    as("admin");
    expect((await call("POST", `/admin/promotions/${promo.json.id}/stop`)).status).toBe(200);
    as("client");
    expect((await call("GET", "/store/promotions/banner?country=CA")).json.products).toEqual([]);
  });

  it("runs Black Friday once on a Friday in Douala, on articles hardly sold", async () => {
    await db.execute(sql`DELETE FROM platform_settings WHERE key = 'black_friday_last'`);
    expect(await runBlackFriday(db, new Date("2026-12-24T12:00:00Z"))).toBe(0);
    const n = await runBlackFriday(db, new Date("2026-12-25T08:00:00Z"));
    expect(n).toBeGreaterThan(0);
    expect(await runBlackFriday(db, new Date("2026-12-25T09:00:00Z"))).toBe(0);
    const [p] = (await db.execute(sql`SELECT store_promo_bp(${ids.lace}::uuid) AS bp`)) as unknown as { bp: number }[];
    expect(Number(p.bp)).toBe(1500);
  });
});
