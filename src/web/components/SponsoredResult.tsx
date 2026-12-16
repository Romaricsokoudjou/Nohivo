import { useNavigate } from "react-router";
import { fileUrl } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { openAd, type Ad } from "../lib/ads";

/** An ad bought on NOHIVO ADS at the top of the search results, marked « Sponsorisé ». */
export function SponsoredResult({ ad }: { ad: Ad }) {
  const { lang } = useI18n();
  const navigate = useNavigate();
  const img = fileUrl(ad.imageKey) ?? fileUrl(ad.advertiser.avatarKey);
  const initials = ad.advertiser.name.split(" ").map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase();
  return (
    <button type="button" onClick={() => openAd(ad, navigate)}
      className="card mb-4 flex w-full items-center gap-3 border-gold-400 p-4 text-left ring-1 ring-gold-400/60 hover:border-brand-700">
      {img
        ? <img src={img} alt="" className="h-14 w-14 shrink-0 rounded-2xl object-cover" />
        : <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-100 text-lg font-extrabold text-brand-700">{initials}</span>}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate font-bold text-ink">{ad.title}</span>
          <span className="shrink-0 rounded-full bg-gold-100 px-2 py-0.5 text-[11px] font-bold text-gold-700">{lang === "en" ? "Sponsored" : "Sponsorisé"}</span>
        </span>
        <span className="truncate text-sm text-slate-500">{ad.advertiser.name}</span>
        {ad.body && <span className="line-clamp-2 text-sm font-semibold text-brand-700">{ad.body}</span>}
      </span>
    </button>
  );
}
