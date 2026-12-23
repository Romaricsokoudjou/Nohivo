import { sql } from "drizzle-orm";
import type { Executor } from "./wallet";
import { getSetting } from "./money";

/**
 * NOHIVO LINGERIE (Romaric, 2026-12-23). The Lingerie department of the NOHIVO Boutique, sorted by category (« pas de
 * mélange »), fed by the suppliers of the NOHIVO LINGERIE application.
 * - Lingerie, nightwear, lubricants and oils are ordinary Boutique categories, but only in the Lingerie department.
 * - "adult" categories (adult games, sex toys, coffees and sweets) show only after the client confirmed being 18 or older
 *   (once; the date of birth itself is not kept) and only in the countries the administration opened (ADMIN › Lingerie).
 * - Coffees and sweets show only with a health authorization number (visa, NPN…).
 */
export const LINGERIE_ROOT = "lingerie";
export const EDIBLE_CATEGORY = "lingerie-gourmandises";

export interface CountryRule { adult?: boolean; closed?: string[] }
export type IntimateRules = Record<string, CountryRule>;

/** SQL: the product (alias p) is in the Lingerie department. */
export const inLingerie = sql`p.category_code = ${LINGERIE_ROOT}`;
/** SQL: the product (alias p) is NOT in the Lingerie department (the rest of the Boutique). */
export const notLingerie = sql`p.category_code <> ${LINGERIE_ROOT}`;

export const getIntimateRules = (db: Executor) => getSetting<IntimateRules>(db, "intimate_rules", {});

/** True when adult categories are sold in this country, and this one is not closed there. */
export function adultOpen(rules: IntimateRules, country: string | null | undefined, code?: string | null): boolean {
  if (!country) return false;
  const r = rules[country.toUpperCase()];
  if (!r?.adult) return false;
  return !code || !(r.closed ?? []).includes(code);
}

/** Adult categories closed for this client: every adult one when the client is not confirmed adult or the country is closed. */
export function closedAdultCodes(rules: IntimateRules, country: string | null | undefined, adultConfirmed: boolean, adultCodes: string[]): string[] {
  if (!adultConfirmed) return adultCodes;
  return adultCodes.filter((c) => !adultOpen(rules, country, c));
}

/** Age in whole years on a given day, from a YYYY-MM-DD date. Null when the date is not a real day. */
export function ageOn(birth: string, today = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  let age = today.getUTCFullYear() - y;
  const before = today.getUTCMonth() < mo - 1 || (today.getUTCMonth() === mo - 1 && today.getUTCDate() < d);
  if (before) age -= 1;
  return age;
}

/** The client's Lingerie state: adult confirmed, department hidden, names hidden. */
export async function intimateState(db: Executor, userId: string) {
  const [u] = (await db.execute(sql`SELECT intimate_adult_at AS "adultAt", intimate_hidden AS hidden, intimate_hide_names AS "hideNames",
      country_code AS country FROM users WHERE id = ${userId}`)) as unknown as { adultAt: string | null; hidden: boolean; hideNames: boolean; country: string }[];
  return u ?? null;
}

export async function adultCategoryCodes(db: Executor): Promise<string[]> {
  const rows = (await db.execute(sql`SELECT code FROM store_categories WHERE adult`)) as unknown as { code: string }[];
  return rows.map((r) => r.code);
}

/** The product's department: lingerie or not, its sub-category, adult or not, and its authorization number. */
export async function productLingerie(db: Executor, productId: string) {
  const [r] = (await db.execute(sql`SELECT p.category_code = ${LINGERIE_ROOT} AS lingerie, p.subcategory_code AS sub,
      coalesce(c.adult, false) AS adult, p.authorization_number AS auth
    FROM store_products p LEFT JOIN store_categories c ON c.code = p.subcategory_code WHERE p.id = ${productId}`)) as unknown as
    { lingerie: boolean; sub: string | null; adult: boolean; auth: string | null }[];
  return r ?? null;
}

/**
 * May this client buy (or see) this Lingerie product? Throws nothing: returns the reason when not.
 * Adult: confirmed 18+ and the category open in the delivery country. Coffees and sweets: an authorization number.
 */
export async function lingerieBlock(db: Executor, productId: string, userId: string | null, country: string | null) {
  const p = await productLingerie(db, productId);
  if (!p?.lingerie) return null;
  if (p.sub === EDIBLE_CATEGORY && !p.auth?.trim()) return "lingerie_authorization_missing";
  if (!p.adult) return null;
  if (!userId) return "lingerie_adult_required";
  const u = await intimateState(db, userId);
  if (!u?.adultAt) return "lingerie_adult_required";
  if (!adultOpen(await getIntimateRules(db), country ?? u.country, p.sub)) return "lingerie_closed_here";
  return null;
}
