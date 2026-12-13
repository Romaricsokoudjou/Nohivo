import { Check } from "lucide-react";
import { useI18n } from "../lib/i18n";

/** Languages a professional can speak with clients: international languages first, then widely spoken African languages. */
export const SPOKEN_LANGUAGES: { code: string; fr: string; en: string }[] = [
  { code: "fr", fr: "Français", en: "French" },
  { code: "en", fr: "Anglais", en: "English" },
  { code: "es", fr: "Espagnol", en: "Spanish" },
  { code: "pt", fr: "Portugais", en: "Portuguese" },
  { code: "de", fr: "Allemand", en: "German" },
  { code: "ar", fr: "Arabe", en: "Arabic" },
  { code: "zh", fr: "Chinois", en: "Chinese" },
  { code: "pcm", fr: "Pidgin", en: "Pidgin" },
  { code: "ewo", fr: "Ewondo", en: "Ewondo" },
  { code: "dua", fr: "Douala", en: "Duala" },
  { code: "bas", fr: "Bassa", en: "Basaa" },
  { code: "ff", fr: "Fulfulde", en: "Fula" },
  { code: "ha", fr: "Haoussa", en: "Hausa" },
  { code: "yo", fr: "Yoruba", en: "Yoruba" },
  { code: "wo", fr: "Wolof", en: "Wolof" },
  { code: "ln", fr: "Lingala", en: "Lingala" },
  { code: "sw", fr: "Swahili", en: "Swahili" },
  { code: "bm", fr: "Bambara", en: "Bambara" },
];

export const spokenLanguageName = (code: string, lang: string) => {
  const l = SPOKEN_LANGUAGES.find((x) => x.code === code);
  return l ? (lang === "en" ? l.en : l.fr) : code;
};

/** Multiple choice of spoken languages, as toggles. */
export function SpokenLanguagesPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { lang } = useI18n();
  const toggle = (code: string) => onChange(value.includes(code) ? value.filter((c) => c !== code) : [...value, code]);
  return (
    <div className="flex flex-wrap gap-2">
      {SPOKEN_LANGUAGES.map((l) => {
        const on = value.includes(l.code);
        return (
          <button
            key={l.code}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(l.code)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition ${on ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 text-slate-700 hover:border-brand-600"}`}
          >
            {on && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            {lang === "en" ? l.en : l.fr}
          </button>
        );
      })}
    </div>
  );
}
