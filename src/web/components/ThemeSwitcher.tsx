import { Monitor, Moon, Sun } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useTheme, type ThemeChoice } from "../lib/theme";
import { pick } from "../lib/lang";

const ORDER: ThemeChoice[] = ["system", "light", "dark"];

/**
 * One button: each tap moves to the next theme (Système, Clair, Sombre, then back).
 * `compact` shows only the icon (header); otherwise the icon and the current name.
 */
export function ThemeSwitcher({ className = "", full = false, compact = false }: { className?: string; full?: boolean; compact?: boolean }) {
  const { lang } = useI18n();
  const { choice, setChoice } = useTheme();
  const l = (fr: string, en: string, vars?: readonly (string | number)[]) => pick(lang, fr, en, vars);
  const labels: Record<ThemeChoice, string> = {
    system: l("Système", "System"),
    light: l("Clair", "Light"),
    dark: l("Sombre", "Dark"),
  };
  const Icon = choice === "system" ? Monitor : choice === "dark" ? Moon : Sun;
  const next = ORDER[(ORDER.indexOf(choice) + 1) % ORDER.length];
  const title = `${l("Thème", "Theme")} : ${labels[choice]} · ${l("toucher pour passer à", "tap to switch to")} ${labels[next]}`;

  return (
    <button
      type="button"
      onClick={() => setChoice(next)}
      aria-label={title}
      title={title}
      className={
        compact
          ? `btn-outline px-3 ${className}`
          : `inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-4 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:text-brand-700 active:scale-95 ${full ? "w-full py-2.5 text-sm" : ""} ${className}`
      }
    >
      <Icon className={`h-4 w-4 ${compact ? "" : "text-brand-700"}`} aria-hidden="true" />
      {!compact && <span>{labels[choice]}</span>}
    </button>
  );
}
