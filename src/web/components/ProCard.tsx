import { Link } from "react-router";
import { House, MapPin, Wrench } from "lucide-react";
import { fileUrl, formatMoney } from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { ProCard as Pro } from "../lib/types";
import { BlueBadgeLabel, BlueCheck, Rating, VerifiedBadge } from "./ui";

export function Avatar({ name, src, size = "h-14 w-14" }: { name: string; src: string | null; size?: string }) {
  const initials = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return src ? (
    <img src={src} alt="" className={`${size} shrink-0 rounded-full object-cover ring-2 ring-gold-400`} />
  ) : (
    <span className={`${size} flex shrink-0 items-center justify-center rounded-full bg-brand-700 font-bold text-gold-400 ring-2 ring-gold-400`}>{initials}</span>
  );
}

export function ProCard({ pro }: { pro: Pro }) {
  const { t, lang } = useI18n();
  const cover = fileUrl(pro.coverKey);
  return (
    <Link to={`/p/${pro.slug}`} className="card group flex flex-col overflow-hidden transition duration-300 hover:-translate-y-1 hover:border-gold-300 hover:shadow-[0_18px_40px_-20px_rgba(15,54,42,0.35)]">
      <div className="relative h-32 bg-gradient-to-br from-brand-700 to-brand-950">
        {cover && <img src={cover} alt="" className="h-full w-full object-cover" loading="lazy" />}
        {pro.boosted && <span className="badge absolute right-3 top-3 bg-gold-500 text-brand-900">Premium</span>}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="relative z-10 -mt-11 flex items-end gap-3">
          <Avatar name={pro.displayName} src={fileUrl(pro.avatarKey)} />
          {pro.verified && <VerifiedBadge />}
        </div>
        <div>
          <h3 className="flex items-center gap-1 font-semibold text-ink group-hover:text-brand-700">{pro.displayName}{pro.blueBadge && <BlueCheck className="h-4 w-4" />}</h3>
          {pro.blueBadge && <BlueBadgeLabel small />}
          <p className="text-sm text-slate-600">{(pro.trades ?? []).slice(0, 2).join(" · ")}</p>
        </div>
        <Rating value={pro.ratingAvg} count={pro.ratingCount} />
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5 text-gold-600" aria-hidden="true" />{pro.city}{pro.distanceKm != null && ` · ${t("pro.km", { n: pro.distanceKm })}`}</span>
          {pro.offersHome && <span className="inline-flex items-center gap-1"><House className="h-3.5 w-3.5" aria-hidden="true" />{t("pro.home")}</span>}
          {pro.offersWorkshop && <span className="inline-flex items-center gap-1"><Wrench className="h-3.5 w-3.5" aria-hidden="true" />{t("pro.workshop")}</span>}
        </div>
        <div className="mt-auto border-t border-slate-100 pt-3 text-sm">
          {pro.priceFrom ? (
            <span><span className="text-slate-500">{t("pro.from")} </span><span className="font-semibold text-brand-700">{formatMoney(pro.priceFrom.amountMinor, pro.priceFrom.currency, lang)}</span></span>
          ) : (
            <span className="text-slate-500">{t("pro.onQuote")}</span>
          )}
        </div>
      </div>
    </Link>
  );
}
