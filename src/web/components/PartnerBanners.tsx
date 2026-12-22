import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { CalendarPlus, TrendingUp, Users, Wallet, Wrench, type LucideIcon } from "lucide-react";
import { photo } from "../lib/photos";
import { PARTNER_BANNER_MS, partnerBanners, type PartnerIcon } from "../lib/partnerBanners";

const ICONS: Record<PartnerIcon, LucideIcon> = { trend: TrendingUp, team: Users, wallet: Wallet, calendar: CalendarPlus, tools: Wrench };

/**
 * « Gagnez avec NOHIVO » (Romaric, 2026-12-16): 20 banners that change every 5 seconds, sliding towards the right (each new one comes in from the left), each over its own photo
 * veiled in green so the words stay readable, each with the « Parrainer » button (renamed from « Devenir partenaire » on 2026-12-22: « partenaire » now means a company working with NOHIVO).
 * A swipe or a tap pauses the turning for a few seconds; it does not turn when the phone asks for less motion.
 */
export function PartnerBanners({ signedIn, pick }: { signedIn: boolean; pick: (fr: string, en: string) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let pausedUntil = 0;
    const pause = () => { pausedUntil = Date.now() + 6_000; };
    // The row is laid out right to left (dir="rtl"): scrollLeft is 0 on the first banner and negative after it.
    const onScroll = () => setIndex(Math.round(Math.abs(el.scrollLeft) / Math.max(1, el.clientWidth)));
    const events = ["pointerdown", "touchstart", "wheel"] as const;
    events.forEach((e) => el.addEventListener(e, pause, { passive: true }));
    el.addEventListener("scroll", onScroll, { passive: true });
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const t = still ? 0 : window.setInterval(() => {
      if (document.hidden || Date.now() < pausedUntil) return;
      const next = (Math.round(Math.abs(el.scrollLeft) / el.clientWidth) + 1) % partnerBanners.length;
      el.scrollTo({ left: -next * el.clientWidth, behavior: next === 0 ? "auto" : "smooth" });
    }, PARTNER_BANNER_MS);
    return () => {
      if (t) window.clearInterval(t);
      events.forEach((e) => el.removeEventListener(e, pause));
      el.removeEventListener("scroll", onScroll);
    };
  }, []);
  return (
    <section className="mt-8" aria-label={pick("Gagnez avec NOHIVO", "Earn with NOHIVO")}>
      <div ref={ref} dir="rtl" className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto">
        {partnerBanners.map((b, i) => {
          const Icon = ICONS[b.icon];
          return (
            <div key={b.photo} dir="ltr" className="w-full shrink-0 snap-center px-3">
              <div className="relative grid min-h-[236px] grid-cols-[minmax(0,1fr)_76px] items-center gap-3 overflow-hidden rounded-[26px] bg-brand-800 p-5 text-white">
                <img src={photo(b.photo, 900, 520)} alt="" loading={i < 2 ? "eager" : "lazy"} className="absolute inset-0 h-full w-full object-cover" />
                <span className="absolute inset-0 bg-gradient-to-r from-brand-800/95 via-brand-800/85 to-brand-800/55" aria-hidden="true" />
                <div className="relative">
                  <h3 className="font-display text-[23px] font-bold leading-tight text-white">{pick(b.title[0], b.title[1])}</h3>
                  <p className="mt-2 text-[15px] leading-snug text-brand-50">{pick(b.text[0], b.text[1])}</p>
                  <Link to={signedIn ? "/compte" : "/inscription"} className="btn-gold mt-4 rounded-xl px-4">{pick("Parrainer", "Refer")}</Link>
                </div>
                <span className="relative flex h-[76px] w-[76px] items-center justify-center rounded-full bg-brand-700/90 text-gold-300">
                  <Icon className="h-10 w-10" strokeWidth={2.4} aria-hidden="true" />
                </span>
              </div>
            </div>
          );
        })}
      </div>
      <div dir="rtl" className="mt-3 flex justify-center gap-1" aria-hidden="true">
        {partnerBanners.map((b, i) => (
          <span key={b.photo} className={`h-1.5 rounded-full transition-all ${i === index ? "w-4 bg-brand-700" : "w-1.5 bg-slate-300"}`} />
        ))}
      </div>
    </section>
  );
}
