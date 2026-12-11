import { BadgeCheck, Eye, EyeOff, Star } from "lucide-react";
import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { useI18n } from "../lib/i18n";

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Alert({ kind = "error", children }: { kind?: "error" | "success" | "info"; children: ReactNode }) {
  const styles = {
    error: "border-red-200 bg-red-50 text-red-800",
    success: "border-brand-200 bg-brand-50 text-brand-800",
    info: "border-gold-300 bg-amber-50 text-amber-900",
  }[kind];
  return <div className={`rounded-xl border px-4 py-3 text-sm ${styles}`} role={kind === "error" ? "alert" : "status"}>{children}</div>;
}

/** Green badge shown only once an administrator has approved the professional's complete file. */
export function VerifiedBadge({ large = false }: { large?: boolean }) {
  const { t } = useI18n();
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-emerald-600 font-semibold text-white shadow-sm ring-1 ring-emerald-700/30 ${large ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-xs"}`}>
      <BadgeCheck className={large ? "h-4 w-4" : "h-3.5 w-3.5"} aria-hidden="true" />
      {t("pro.verified")}
    </span>
  );
}

/** Blue check shown right after the name of an account the administration gave the blue badge. */
export function BlueCheck({ className = "h-5 w-5" }: { className?: string }) {
  const { t } = useI18n();
  return (
    <BadgeCheck className={`${className} shrink-0 fill-[#1d9bf0] text-white`} role="img" aria-label={t("pro.blueBadge")}>
      <title>{t("pro.blueBadge")}</title>
    </BadgeCheck>
  );
}

/** Blue line under the name: « Professionnel vérifié ». */
export function BlueBadgeLabel({ onDark = false, small = false }: { onDark?: boolean; small?: boolean }) {
  const { t } = useI18n();
  return <p className={`font-semibold ${small ? "text-xs" : "text-sm"} ${onDark ? "text-sky-300" : "text-[#1d9bf0]"}`}>{t("pro.blueBadge")}</p>;
}

export function Rating({ value, count }: { value: number; count: number }) {
  const { t } = useI18n();
  if (!count) return <span className="text-xs text-slate-500">{t("pro.noReviews")}</span>;
  return (
    <span className="inline-flex items-center gap-1 text-sm">
      <Star className="h-4 w-4 fill-gold-500 text-gold-500" aria-hidden="true" />
      <span className="font-semibold">{value.toFixed(1)}</span>
      <span className="text-slate-500">({t("pro.reviews", { n: count })})</span>
    </span>
  );
}

export function Spinner() {
  const { t } = useI18n();
  return <div className="py-16 text-center text-sm text-slate-500">{t("common.loading")}</div>;
}

export function PageTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="font-display font-bold text-3xl text-ink sm:text-4xl">{children}</h1>
      {sub && <p className="mt-1 text-slate-600">{sub}</p>}
    </div>
  );
}

export function Stars({ value, size = "h-4 w-4" }: { value: number; size?: string }) {
  return (
    <span className="inline-flex" aria-label={`${value}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`${size} ${i <= value ? "fill-gold-500 text-gold-500" : "text-slate-300"}`} aria-hidden="true" />
      ))}
    </span>
  );
}

/** Password field with a button to show or hide what is typed. */
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const { lang } = useI18n();
  const [visible, setVisible] = useState(false);
  const label = visible ? (lang === "en" ? "Hide password" : "Masquer le mot de passe") : lang === "en" ? "Show password" : "Afficher le mot de passe";
  return (
    <div className="relative">
      <input {...props} type={visible ? "text" : "password"} className={`input pr-11 ${props.className ?? ""}`} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-400 transition hover:text-brand-700"
        aria-label={label}
        title={label}
      >
        {visible ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
      </button>
    </div>
  );
}
