import { z } from "zod";
import es from "../../web/locales/es.json";
import de from "../../web/locales/de.json";
import pt from "../../web/locales/pt.json";
import ar from "../../web/locales/ar.json";

/** Interface languages (same list as src/web/lib/lang.ts). */
export const LANG_CODES = ["fr", "en", "es", "de", "pt", "ar"] as const;
export type Lang = (typeof LANG_CODES)[number];
export const langSchema = z.enum(LANG_CODES);

/**
 * Language of content kept in the database in French and English only (trades, categories, countries…):
 * French for French speakers, English for everyone else.
 */
export const contentLang = (lang?: string | null): "fr" | "en" => (lang === "fr" ? "fr" : "en");

/** Locale for dates and numbers. */
export const localeOf = (lang?: string | null) =>
  ({ fr: "fr-FR", en: "en-GB", es: "es-ES", de: "de-DE", pt: "pt-PT", ar: "ar-u-nu-latn" })[lang as Lang] ?? "en-GB";

/** A text written in French and English; {0}, {1}… are filled from vars, which can be texts too. */
export type Text = { fr: string; en: string; vars?: readonly (string | number | Text | null | undefined)[] };

const catalogs: Partial<Record<Lang, Record<string, string>>> = { es, de, pt, ar };

/** Text in the given language (shared catalogues with the web app, keyed by the French text; English when missing). */
export function tr(lang: string | null | undefined, fr: string, en: string, vars?: Text["vars"]): string {
  const base = lang === "fr" ? fr : lang === "en" || !lang ? en : (catalogs[lang as Lang]?.[fr] ?? en);
  if (!vars) return base;
  return base.replace(/\{(\d+)\}/g, (m, i) => {
    const v = vars[Number(i)];
    if (Number(i) >= vars.length) return m;
    if (v === undefined || v === null) return "";
    return typeof v === "object" ? text(lang, v) : String(v);
  });
}

export const text = (lang: string | null | undefined, t: Text) => tr(lang, t.fr, t.en, t.vars);
