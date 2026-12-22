import { useEffect, useRef, useState, type RefObject } from "react";
import { Link } from "react-router";
import { ArrowRight } from "lucide-react";
import { photo } from "../lib/photos";
import { BABY_HOME_BANNER_MS, FASHION_BANNER_MS, HALF_LEFT_MS, HALF_RIGHT_MS, SERVICES_BANNER_MS, babyHomeSlides, fashionSlides, prosHalf, serviceSlides, shopHalf, type HalfCard, type PhotoSlide } from "../lib/newsBanners";

type Pick = (fr: string, en: string) => string;

/** Turns a row of full-width slides on its own every `ms`, looping; a swipe or a tap pauses it for a few seconds,
 * and it stays still when the phone asks for less motion. `rtl` rows move towards the right. Returns the slide shown. */
function useAutoRow(ref: RefObject<HTMLDivElement | null>, count: number, ms: number, rtl = false) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || count < 2) return;
    let pausedUntil = 0;
    const pause = () => { pausedUntil = Date.now() + 6_000; };
    const at = () => Math.round(Math.abs(el.scrollLeft) / Math.max(1, el.clientWidth));
    const onScroll = () => setIndex(at());
    const events = ["pointerdown", "touchstart", "wheel"] as const;
    events.forEach((e) => el.addEventListener(e, pause, { passive: true }));
    el.addEventListener("scroll", onScroll, { passive: true });
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const t = still ? 0 : window.setInterval(() => {
      if (document.hidden || Date.now() < pausedUntil) return;
      const next = (at() + 1) % count;
      el.scrollTo({ left: (rtl ? -1 : 1) * next * el.clientWidth, behavior: next === 0 ? "auto" : "smooth" });
    }, ms);
    return () => {
      if (t) window.clearInterval(t);
      events.forEach((e) => el.removeEventListener(e, pause));
      el.removeEventListener("scroll", onScroll);
    };
  }, [ref, count, ms, rtl]);
  return index;
}

function Dots({ count, index, light }: { count: number; index: number; light?: boolean }) {
  return (
    <div className="mt-2.5 flex justify-center gap-1.5" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={`h-1.5 rounded-full transition-all ${i === index ? "w-4 bg-brand-700" : `w-1.5 ${light ? "bg-slate-300" : "bg-brand-200"}`}`} />
      ))}
    </div>
  );
}

function Half({ label, cards, ms, rtl, pick }: { label: string; cards: HalfCard[]; ms: number; rtl?: boolean; pick: Pick }) {
  const ref = useRef<HTMLDivElement>(null);
  const index = useAutoRow(ref, cards.length, ms, rtl);
  return (
    <div className="min-w-0">
      <p className="mb-2 px-1 text-xs font-extrabold uppercase tracking-wide text-brand-800">{label}</p>
      <div ref={ref} dir={rtl ? "rtl" : "ltr"} className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-[20px]">
        {cards.map((c, i) => (
          <Link key={c.id} to={c.to} dir="ltr" className="relative block aspect-[4/5] w-full shrink-0 snap-center overflow-hidden rounded-[20px] bg-brand-900">
            <img src={photo(c.photo, 360, 450)} alt="" loading={i < 1 ? "eager" : "lazy"} className="absolute inset-0 h-full w-full object-cover" />
            <span className="absolute inset-0 bg-gradient-to-t from-brand-950/90 via-brand-950/20 to-transparent" aria-hidden="true" />
            <span className="absolute inset-x-3 bottom-3 line-clamp-2 font-display text-[17px] font-extrabold leading-tight text-white">{pick(c.title[0], c.title[1])}</span>
          </Link>
        ))}
      </div>
      <Dots count={cards.length} index={index} light />
    </div>
  );
}

/** Row 4: one row in two halves that each turn on their own, the Boutique on the left (6 categories, towards the
 * left every 3.5 s) and NOHIVO WORKERS professionals on the right (8 kinds, towards the right every 4.5 s). */
export function SplitBanners({ pick }: { pick: Pick }) {
  return (
    <section className="mx-3 mt-8 grid grid-cols-2 gap-3" aria-label={pick("Boutique et professionnels", "Shop and professionals")}>
      <Half label={pick("Boutique", "Shop")} cards={shopHalf} ms={HALF_LEFT_MS} pick={pick} />
      <Half label={pick("Professionnels", "Professionals")} cards={prosHalf} ms={HALF_RIGHT_MS} rtl pick={pick} />
    </section>
  );
}

/** A full-width photo row that turns on its own: the name on the photo and a gold « Voir » to open it. */
function PhotoRow({ title, slides, ms, cta, pick }: { title: string; slides: PhotoSlide[]; ms: number; cta: [string, string]; pick: Pick }) {
  const ref = useRef<HTMLDivElement>(null);
  const index = useAutoRow(ref, slides.length, ms);
  return (
    <section className="mt-8" aria-label={title}>
      <h2 className="mx-4 font-display text-[23px] font-bold">{title}</h2>
      <div ref={ref} className="no-scrollbar mt-3 flex snap-x snap-mandatory overflow-x-auto">
        {slides.map((s, i) => (
          <div key={s.id} className="w-full shrink-0 snap-center px-3">
            <Link to={s.to} className="relative block h-[200px] overflow-hidden rounded-[24px] bg-brand-900 shadow-[0_18px_36px_-22px_rgba(6,26,20,0.7)]">
              <img src={photo(s.photo, 720, 400)} alt="" loading={i < 2 ? "eager" : "lazy"} className="absolute inset-0 h-full w-full object-cover" />
              <span className="absolute inset-0 bg-gradient-to-t from-brand-950/90 via-brand-950/25 to-transparent" aria-hidden="true" />
              <span className="absolute left-4 top-4 rounded-full bg-brand-950/60 px-2.5 py-1 text-[11px] font-extrabold tracking-wide text-gold-200">{pick(s.tag[0], s.tag[1])}</span>
              <span className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-3">
                <span className="line-clamp-2 font-display text-[22px] font-extrabold leading-tight text-white">{pick(s.title[0], s.title[1])}</span>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gold-400 px-3.5 py-1.5 text-[13px] font-bold text-brand-950">{pick(cta[0], cta[1])}<ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
              </span>
            </Link>
          </div>
        ))}
      </div>
      <Dots count={slides.length} index={index} />
    </section>
  );
}

/** Sacs à main (femme, homme, enfant) et chaussures (homme, femme) : 15 photos, une nouvelle toutes les 3,5 s. */
export function FashionBanner({ pick }: { pick: Pick }) {
  return <PhotoRow title={pick("Sacs et chaussures", "Bags and shoes")} slides={fashionSlides} ms={FASHION_BANNER_MS} cta={["Voir", "See"]} pick={pick} />;
}

/** Laveurs de tapis et de voitures, tailleurs de gazon, peintres : une nouvelle photo toutes les 4,5 s. */
export function ServicesBanner({ pick }: { pick: Pick }) {
  return <PhotoRow title={pick("Services à domicile", "Services at home")} slides={serviceSlides} ms={SERVICES_BANNER_MS} cta={["Trouver", "Find"]} pick={pick} />;
}

/** Layette, literie et peluches : une nouvelle photo toutes les 4 s. */
export function BabyHomeBanner({ pick }: { pick: Pick }) {
  return <PhotoRow title={pick("Bébé et maison", "Baby and home")} slides={babyHomeSlides} ms={BABY_HOME_BANNER_MS} cta={["Voir", "See"]} pick={pick} />;
}
