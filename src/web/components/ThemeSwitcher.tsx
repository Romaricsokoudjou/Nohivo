import { useEffect, useRef, useState } from "react";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useTheme, type ThemeChoice } from "../lib/theme";

/** Segmented control: follow the device, always light, or always dark. */
export function ThemeSwitcher({ className = "", full = false }: { className?: string; full?: boolean }) {
  const { lang } = useI18n();
  const { choice, setChoice } = useTheme();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const options: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
    { value: "system", label: l("Système", "System"), icon: Monitor },
    { value: "light", label: l("Clair", "Light"), icon: Sun },
    { value: "dark", label: l("Sombre", "Dark"), icon: Moon },
  ];

  return (
    <div
      role="radiogroup"
      aria-label={l("Thème de l'application", "App theme")}
      className={`inline-flex rounded-full border border-slate-200 bg-slate-50 p-0.5 ${full ? "w-full" : ""} ${className}`}
    >
      {options.map(({ value, label, icon: Icon }) => {
        const active = choice === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setChoice(value)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${full ? "flex-1 py-2 text-sm" : ""} ${
              active ? "theme-pill-active bg-brand-800 text-gold-200 shadow-sm" : "text-slate-600 hover:text-brand-700"
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** Compact header button opening the same three choices. */
export function ThemeMenu() {
  const { lang } = useI18n();
  const { choice, mode, setChoice } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const Current = choice === "system" ? Monitor : mode === "dark" ? Moon : Sun;
  const options: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
    { value: "system", label: l("Thème du système", "System theme"), icon: Monitor },
    { value: "light", label: l("Clair", "Light"), icon: Sun },
    { value: "dark", label: l("Sombre", "Dark"), icon: Moon },
  ];

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className="btn-outline px-3"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={l("Thème de l'application", "App theme")}
        title={l("Thème", "Theme")}
        onClick={() => setOpen(!open)}
      >
        <Current className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className="card absolute right-0 top-full z-50 mt-2 w-60 p-1.5">
          {options.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="menuitemradio"
              aria-checked={choice === value}
              onClick={() => {
                setChoice(value);
                setOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition hover:bg-slate-50 ${
                choice === value ? "text-brand-700" : "text-slate-700"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="flex-1">{label}</span>
              {choice === value && <Check className="h-4 w-4" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
