import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Globe } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { api } from "../lib/api";

export const LANGUAGES = [
  { code: "fr", short: "FR", name: "Français" },
  { code: "en", short: "EN", name: "English" },
] as const;

type Code = (typeof LANGUAGES)[number]["code"];

/** Button showing the current language (FR, EN...) that opens a list to choose another one. */
export function LanguageMenu({ up = false, full = false, className = "" }: { up?: boolean; full?: boolean; className?: string }) {
  const { lang, setLang, t } = useI18n();
  const { user, setUser } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = LANGUAGES.find((x) => x.code === lang) ?? LANGUAGES[0];

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const choose = async (code: Code) => {
    setOpen(false);
    if (code === lang) return;
    setLang(code);
    if (user) {
      const r = await api.patch<{ user: typeof user }>("/me", { language: code }).catch(() => null);
      if (r?.user) setUser(r.user);
    }
  };

  return (
    <div ref={ref} className={`relative ${full ? "w-full" : ""} ${className}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${t("footer.lang")} : ${current.name}`}
        title={t("footer.lang")}
        onClick={() => setOpen(!open)}
        className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-brand-300 hover:text-brand-700 ${full ? "w-full py-2.5 text-sm" : ""}`}
      >
        <Globe className="h-4 w-4 text-brand-700" aria-hidden="true" />
        {current.short}
        <ChevronDown className={`h-3.5 w-3.5 transition ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label={t("footer.lang")}
          className={`card absolute z-50 w-48 p-1.5 ${up ? "bottom-full mb-2" : "top-full mt-2"} ${full ? "left-0 right-0 w-auto" : up ? "left-0 md:left-auto md:right-0" : "right-0"}`}
        >
          {LANGUAGES.map((x) => (
            <li key={x.code}>
              <button
                type="button"
                role="option"
                aria-selected={lang === x.code}
                onClick={() => choose(x.code)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition hover:bg-slate-50 ${lang === x.code ? "text-brand-700" : "text-slate-700"}`}
              >
                <span className="w-7 text-xs font-bold text-slate-400">{x.short}</span>
                <span className="flex-1">{x.name}</span>
                {lang === x.code && <Check className="h-4 w-4" aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
