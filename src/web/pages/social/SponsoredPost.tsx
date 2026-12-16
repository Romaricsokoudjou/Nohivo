import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { MoreHorizontal } from "lucide-react";
import { api, fileUrl } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { AD_REPORT_REASONS, openAd, type Ad } from "../../lib/ads";
import { SocialAvatar } from "./PostCard";

/** An ad bought on NOHIVO ADS, between the posts of the feed: « Sponsorisé », and « Pourquoi cette pub ? » under ⋯. */
export function SponsoredPost({ ad, onHidden }: { ad: Ad; onHidden: () => void }) {
  const { lang } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [sheet, setSheet] = useState<"" | "why" | "report" | "reported">("");
  const img = fileUrl(ad.imageKey);
  const [first, ...rest] = ad.advertiser.name.split(" ");

  const hide = async () => {
    setSheet("");
    onHidden();
    if (user) await api.post(`/ads/${ad.id}/hide`).catch(() => undefined);
  };
  const report = async (reason: string) => {
    await api.post(`/ads/${ad.id}/report`, { reason }).catch(() => undefined);
    setSheet("reported");
  };

  return (
    <article className="flex flex-col gap-2.5 border-b border-white/10 px-4 pb-3 pt-3.5 text-white">
      <div className="flex items-center gap-2.5">
        <SocialAvatar a={{ firstName: first ?? "", lastName: rest.join(" "), avatarKey: ad.advertiser.avatarKey }} />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[15px] font-bold">{ad.advertiser.name}</span>
          <span className="text-[13px] text-brand-300">{l("Sponsorisé", "Sponsored")}</span>
        </div>
        <button type="button" onClick={() => setSheet("why")} aria-label={l("Options de la publicité", "Ad options")} className="flex h-11 w-11 items-center justify-center rounded-full text-slate-300 hover:bg-white/10">
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <button type="button" onClick={() => openAd(ad, navigate)} className="flex flex-col gap-2.5 text-left">
        <span className="text-[15px] font-bold leading-snug">{ad.title}</span>
        {ad.body && <span className="whitespace-pre-line text-[15px] leading-snug text-slate-200">{ad.body}</span>}
        {img && <img src={img} alt="" loading="lazy" className="max-h-[520px] w-full rounded-2xl bg-brand-900 object-cover" />}
      </button>
      <button type="button" onClick={() => openAd(ad, navigate)} className="flex h-10 w-fit items-center rounded-lg bg-gold-400 px-4 text-sm font-extrabold text-brand-950 hover:bg-gold-300">{l("Voir", "See")}</button>

      {sheet && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={() => setSheet("")}>
          <div role="dialog" aria-modal="true" aria-label={l("Pourquoi cette pub ?", "Why this ad?")} onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-t-[22px] bg-white px-5 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-3 text-ink">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
            {sheet === "why" && (
              <>
                <h2 className="font-display text-lg font-bold">{l("Pourquoi cette pub ?", "Why this ad?")}</h2>
                <ul className="mt-2 space-y-1.5 text-[15px]">{ad.why.map((w) => <li key={w}>{w}</li>)}</ul>
                <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                  <button type="button" onClick={hide} className="block h-12 w-full text-left text-[15px] font-semibold">{l("Masquer cette pub", "Hide this ad")}</button>
                  <button type="button" onClick={() => (user ? setSheet("report") : navigate("/connexion"))} className="block h-12 w-full text-left text-[15px] font-semibold">{l("Signaler cette pub", "Report this ad")}</button>
                  <Link to="/parametres#publicites" className="flex h-12 items-center text-[15px] font-bold text-brand-700">{l("Régler mes publicités", "Ad settings")}</Link>
                </div>
              </>
            )}
            {sheet === "report" && (
              <>
                <h2 className="font-display text-lg font-bold">{l("Signaler cette pub", "Report this ad")}</h2>
                <div className="mt-2 divide-y divide-slate-100">
                  {AD_REPORT_REASONS.map((r) => (
                    <button key={r.key} type="button" onClick={() => report(r.key)} className="block h-12 w-full text-left text-[15px]">{lang === "en" ? r.en : r.fr}</button>
                  ))}
                </div>
              </>
            )}
            {sheet === "reported" && (
              <button type="button" onClick={() => { setSheet(""); onHidden(); }} className="block h-12 w-full text-left text-[15px]">
                {l("Merci, la pub est signalée et masquée.", "Thanks, the ad is reported and hidden.")}
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
