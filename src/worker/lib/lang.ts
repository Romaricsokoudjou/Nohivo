import { z } from "zod";

/** Interface languages (same list as src/web/lib/lang.ts). */
export const LANG_CODES = ["fr", "en", "es", "de", "pt", "ar"] as const;
export type Lang = (typeof LANG_CODES)[number];
export const langSchema = z.enum(LANG_CODES);

/**
 * Language of content kept in the database in French and English only (trades, categories, countries…):
 * French for French speakers, English for everyone else.
 */
export const contentLang = (lang?: string | null): "fr" | "en" => (lang === "fr" ? "fr" : "en");
