import { BadgeCheck, Star } from "lucide-react";
import type { ReactNode } from "react";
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

export function VerifiedBadge() {
  const { t } = useI18n();
  return (
    <span className="badge bg-brand-50 text-brand-700 ring-1 ring-brand-200">
      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
      {t("pro.verified")}
    </span>
  );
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
      <h1 className="font-display text-3xl font-medium text-ink sm:text-4xl">{children}</h1>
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
