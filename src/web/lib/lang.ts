/**
 * Interface languages.
 *
 * Texts are written in French and English in the code (l("…", "…"), t("key")).
 * For every other language, a catalogue keyed by the French text gives the translation
 * (src/web/locales/<code>.json). A text missing from a catalogue is shown in English.
 * To add a language: add it to LANGUAGES, add its catalogue, and add it to the languages table.
 */
export const LANGUAGES = [
  { code: "fr", short: "FR", name: "Français", locale: "fr-FR" },
  { code: "en", short: "EN", name: "English", locale: "en-GB" },
  { code: "es", short: "ES", name: "Español", locale: "es-ES" },
  { code: "de", short: "DE", name: "Deutsch", locale: "de-DE" },
  { code: "pt", short: "PT", name: "Português", locale: "pt-PT" },
  { code: "ar", short: "AR", name: "العربية", locale: "ar-u-nu-latn", rtl: true },
] as const;

export type Lang = (typeof LANGUAGES)[number]["code"];
export const LANG_CODES = LANGUAGES.map((x) => x.code) as Lang[];

export const isLang = (v: unknown): v is Lang => typeof v === "string" && (LANG_CODES as string[]).includes(v);

/** Locale for dates and numbers (Intl). */
export const localeOf = (lang: string) => LANGUAGES.find((x) => x.code === lang)?.locale ?? "fr-FR";

export const isRtl = (lang: string) => LANGUAGES.some((x) => x.code === lang && "rtl" in x && x.rtl);

/** Language of the browser, if it is one of ours. */
export function browserLang(): Lang {
  for (const l of navigator.languages ?? [navigator.language]) {
    const code = l?.toLowerCase().slice(0, 2);
    if (isLang(code)) return code;
  }
  return "fr";
}

type Catalog = Record<string, string>;
const catalogs: Partial<Record<Lang, Catalog>> = {};
const loaders = import.meta.glob<Catalog>("../locales/*.json", { import: "default" });

/** Loads the catalogue of a language (no-op for French and English). */
export async function loadCatalog(lang: Lang) {
  if (lang === "fr" || lang === "en" || catalogs[lang]) return;
  const load = loaders[`../locales/${lang}.json`];
  catalogs[lang] = load ? await load() : {};
}

const fill = (s: string, vars?: readonly (string | number)[]) =>
  vars ? s.replace(/\{(\d+)\}/g, (m, i) => (vars[Number(i)] !== undefined ? String(vars[Number(i)]) : m)) : s;

/**
 * Text in the given language, from its French and English versions.
 * {0}, {1}… are replaced by vars.
 */
export function pick(lang: string, fr: string, en: string, vars?: readonly (string | number)[]) {
  if (lang === "fr") return fill(fr, vars);
  if (lang === "en") return fill(en, vars);
  return fill(catalogs[lang as Lang]?.[fr] ?? en, vars);
}

/** Helper bound to one language: const l = L(lang); l("Bonjour", "Hello"). */
export const L = (lang: string) => (fr: string, en: string, vars?: readonly (string | number)[]) => pick(lang, fr, en, vars);
