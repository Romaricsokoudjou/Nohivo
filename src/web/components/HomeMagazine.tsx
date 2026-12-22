import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowRight, Search } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { magazinePhotos, photo } from "../lib/photos";
import { homeServiceTiles } from "../lib/nohivoServices";
import { homeBanners } from "../lib/banners";
import { PartnerBanners } from "./PartnerBanners";
import { BabyHomeBanner, FashionBanner, NewsBanners, ServicesBanner, SplitBanners } from "./HomeExtraBanners";
import { api, fileUrl } from "../lib/api";
import { openAd, useAds, type Ad } from "../lib/ads";

const COVER_MS = 120_000;


/** Shows the covers in turn, a new one every two minutes, fading in once the next photo has loaded. */
function useRotatingCover(list: string[]) {
  const [state, setState] = useState(() => ({ cover: list[Math.floor(Date.now() / COVER_MS) % list.length], previous: null as string | null }));
  const current = useRef(state.cover);
  useEffect(() => {
    let alive = true;
    const t = window.setInterval(() => {
      if (document.hidden) return;
      const from = current.current;
      const next = list[(list.indexOf(from) + 1) % list.length];
      const img = new Image();
      img.onload = () => {
        if (!alive || current.current !== from) return;
        current.current = next;
        setState({ cover: next, previous: from });
      };
      img.src = photo(next, 900, 1200);
    }, COVER_MS);
    return () => { alive = false; window.clearInterval(t); };
  }, [list]);
  return state;
}

/** Each home tile changes photo at its own pace (Romaric: « chacun deux secondes, cinq, 3, d'autres 6 »). */
const TILE_MS = [2_000, 5_000, 3_000, 6_000];

/** The photos of one home tile, in turn: the next one is loaded first, then comes in with a soft zoom and fade over the
 * last one, while the shown photo drifts slowly. Stops while the page is hidden; still for people who ask for less motion. */
function RotatingTile({ imgs, ms }: { imgs: string[]; ms: number }) {
  const [at, setAt] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  const current = useRef(0);
  useEffect(() => {
    if (imgs.length < 2 || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let alive = true;
    const t = window.setInterval(() => {
      if (document.hidden) return;
      const from = current.current;
      const next = (from + 1) % imgs.length;
      const img = new Image();
      img.onload = () => {
        if (!alive || current.current !== from) return;
        current.current = next;
        setPrev(from);
        setAt(next);
      };
      img.src = photo(imgs[next], 300, 300);
    }, ms);
    return () => { alive = false; window.clearInterval(t); };
  }, [imgs, ms]);
  return (
    <>
      {prev !== null && <img src={photo(imgs[prev], 300, 300)} alt="" className="absolute inset-0 h-full w-full object-cover" />}
      <span key={at} className={`absolute inset-0 overflow-hidden ${prev !== null ? "tile-in" : ""}`}>
        <img
          src={photo(imgs[at], 300, 300)}
          alt=""
          loading={prev === null ? "lazy" : undefined}
          className="tile-drift h-full w-full object-cover transition group-active:scale-105"
          style={{ animationDuration: `${ms + 900}ms` }}
        />
      </span>
    </>
  );
}

const BANNER_MS = 3_000;

/** One slide of the banner row: an ad paid on NOHIVO ADS, or one of NOHIVO's own banners. */
type Slide = { key: string; img: string; tag: string; title: string; sub: string; to?: string; ad?: Ad; sponsored: boolean };

/** Full-width advertising banners that move on by themselves every three seconds and loop; a touch pauses them for a while.
 * Ads bought on NOHIVO ADS come first, marked « Sponsorisé », then NOHIVO's own banners. */
function PromoBanners({ title, pick, ads }: { title: string; pick: (fr: string, en: string) => string; ads: Ad[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const slides: Slide[] = [
    ...ads.map((a) => ({ key: `ad-${a.id}`, img: fileUrl(a.imageKey) ?? "", tag: pick("Sponsorisé", "Sponsored"), title: a.title, sub: a.body ?? a.advertiser.name, ad: a, sponsored: true })),
    ...homeBanners.map((b) => ({ key: b.id, img: photo(b.photo, 900, 400), tag: pick(b.tag[0], b.tag[1]), title: pick(b.title[0], b.title[1]), sub: pick(b.sub[0], b.sub[1]), to: b.to, sponsored: false })),
  ];
  const count = useRef(slides.length);
  count.current = slides.length;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let pausedUntil = 0;
    const pause = () => { pausedUntil = Date.now() + 6_000; };
    const onScroll = () => setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
    const events = ["pointerdown", "touchstart", "wheel"] as const;
    events.forEach((e) => el.addEventListener(e, pause, { passive: true }));
    el.addEventListener("scroll", onScroll, { passive: true });
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const t = still ? 0 : window.setInterval(() => {
      if (document.hidden || Date.now() < pausedUntil) return;
      const next = (Math.round(el.scrollLeft / el.clientWidth) + 1) % count.current;
      el.scrollTo({ left: next * el.clientWidth, behavior: next === 0 ? "auto" : "smooth" });
    }, BANNER_MS);
    return () => {
      if (t) window.clearInterval(t);
      events.forEach((e) => el.removeEventListener(e, pause));
      el.removeEventListener("scroll", onScroll);
    };
  }, []);
  const inner = (s: Slide, i: number) => (
    <span className="relative block h-[190px] overflow-hidden rounded-[24px] bg-brand-900 text-white shadow-[0_18px_36px_-22px_rgba(6,26,20,0.7)]">
      {s.img && <img src={s.img} alt="" loading={i < 2 ? "eager" : "lazy"} className="absolute inset-0 h-full w-full object-cover" />}
      <span className="absolute inset-0 bg-gradient-to-r from-brand-950/90 via-brand-950/55 to-transparent" aria-hidden="true" />
      <span className="absolute inset-y-0 left-0 flex max-w-[72%] flex-col justify-center gap-1.5 px-5 text-left">
        <span className={`w-fit rounded-full px-2.5 py-0.5 text-[11px] font-extrabold tracking-wide ${s.sponsored ? "bg-white/90 text-brand-800" : "bg-gold-300 text-brand-950"}`}>{s.tag}</span>
        <span className="line-clamp-2 font-display text-[22px] font-extrabold leading-tight text-white">{s.title}</span>
        <span className="line-clamp-2 text-sm leading-snug text-brand-50/90">{s.sub}</span>
        <span className="mt-1 inline-flex w-fit items-center gap-1 text-sm font-bold text-gold-200">{pick("Découvrir", "Discover")}<ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
      </span>
    </span>
  );
  return (
    <section className="mt-8">
      <h2 className="mx-4 font-display text-[23px] font-bold">{title}</h2>
      <div ref={ref} className="no-scrollbar mt-3 flex snap-x snap-mandatory overflow-x-auto">
        {slides.map((s, i) => s.ad
          ? <button key={s.key} type="button" onClick={() => openAd(s.ad!, navigate)} className="w-full shrink-0 snap-center px-3">{inner(s, i)}</button>
          : <Link key={s.key} to={s.to!} className="w-full shrink-0 snap-center px-3">{inner(s, i)}</Link>)}
      </div>
      <div className="mt-3 flex justify-center gap-1.5" aria-hidden="true">
        {slides.map((s, i) => (
          <span key={s.key} className={`h-1.5 rounded-full transition-all ${i === index ? "w-5 bg-brand-700" : "w-1.5 bg-slate-300"}`} />
        ))}
      </div>
    </section>
  );
}

/** Asked once to a signed-in person: ads after their interests, yes or no. The answer can change in Paramètres › Publicités. */
function AdsConsentCard({ pick }: { pick: (fr: string, en: string) => string }) {
  const { user } = useAuth();
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    if (!user) return;
    api.get<{ consent: boolean | null }>("/me/ads/settings").then((r) => setAsk(r.consent === null)).catch(() => setAsk(false));
  }, [user]);
  if (!ask) return null;
  const answer = (consent: boolean) => { setAsk(false); void api.put("/me/ads/consent", { consent }).catch(() => undefined); };
  return (
    <section className="mx-3 mt-8 rounded-[22px] border border-slate-200/80 bg-white p-4">
      <p className="font-display text-lg font-bold leading-snug text-ink">{pick("Des pubs selon ce qui vous intéresse ?", "Ads based on what interests you?")}</p>
      <p className="mt-1 text-sm text-slate-500">
        {pick("Vos recherches et vos commandes sur NOHIVO, jamais vendues.", "Your searches and orders on NOHIVO, never sold.")}{" "}
        <Link to="/confidentialite" className="font-semibold text-brand-700 underline">{pick("Confidentialité", "Privacy")}</Link>
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => answer(true)} className="btn-primary h-11 rounded-xl">{pick("Oui", "Yes")}</button>
        <button type="button" onClick={() => answer(false)} className="btn-outline h-11 rounded-xl">{pick("Non merci", "No thanks")}</button>
      </div>
    </section>
  );
}

/** Phone home page: search, the ten services, then the cover and the banners (made simpler on 2026-12-21). */
export function HomeMagazine() {
  const { lang } = useI18n();
  const { user } = useAuth();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [homeAds] = useAds("home", 3);

  const hour = new Date().getHours();
  const hello = hour < 12 ? l("Bonjour", "Good morning") : hour < 18 ? l("Bon après-midi", "Good afternoon") : l("Bonsoir", "Good evening");
  const { cover, previous } = useRotatingCover(magazinePhotos.covers);

  const services = homeServiceTiles(l);

  return (
    <div className="bg-ivory pb-4 pt-4 md:hidden">
      <p className="px-4 text-[15px] text-slate-500">
        {hello}{user ? `, ${user.firstName}` : ""}
      </p>

      {/* Search first: a client finds a pro, a ride, a product or a hotel without looking for it (Romaric, 2026-12-21). */}
      <Link to="/chercher" className="mx-3 mt-3 flex h-12 items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 text-[15px] text-slate-400 shadow-sm active:bg-slate-50">
        <Search className="h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
        <span className="truncate">{l("Un pro, une course, un produit, un hôtel…", "A pro, a ride, a product, a hotel…")}</span>
      </Link>

      {/* Nine tiles: the services of « Nos services » without RIDE and DELIVERY (in GO), and Pressing (Romaric, 2026-12-22). */}
      <nav aria-label={l("Nos services", "Our services")} className="mx-3 mt-4 grid grid-cols-3 gap-x-2.5 gap-y-3">
        {services.map((s, i) => (
          <Link key={s.to} to={s.to} className="group flex flex-col items-center gap-1.5 text-center">
            <span className="relative block aspect-square w-full overflow-hidden rounded-2xl bg-brand-100 shadow-[0_10px_20px_-14px_rgba(6,26,20,0.6)]">
              <RotatingTile imgs={s.imgs} ms={TILE_MS[i % TILE_MS.length]} />
              <span className="absolute inset-0 bg-gradient-to-b from-transparent to-brand-950/45" aria-hidden="true" />
              <span className="absolute bottom-1.5 left-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-b from-gold-300 to-gold-500 text-brand-900">
                <s.icon className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
              </span>
            </span>
            <span className="line-clamp-2 text-[12px] font-bold leading-tight text-ink">{s.name}</span>
          </Link>
        ))}
      </nav>

      {/* Cover */}
      <section className="relative mx-3 mt-7 h-[min(40vh,320px)] overflow-hidden rounded-[28px] bg-brand-900 text-white shadow-[0_24px_48px_-24px_rgba(6,26,20,0.6)]">
        {previous && <img src={photo(previous, 900, 1200)} alt="" className="absolute inset-0 h-full w-full object-cover" />}
        <img key={cover} src={photo(cover, 900, 1200)} alt="" className={`absolute inset-0 h-full w-full object-cover ${previous ? "cover-fade" : ""}`} />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-brand-950/30 to-brand-950/95" aria-hidden="true" />
        <div className="absolute inset-x-5 bottom-5">
          <h1 className="font-display text-[clamp(1.8rem,8.5vw,2.4rem)] font-extrabold leading-[1.02] tracking-tight text-white">
            {l("Le meilleur, où que vous soyez.", "The best, wherever you are.")}
          </h1>
          <Link to="/services" className="btn-gold mt-4 inline-flex h-11 items-center rounded-xl px-5 text-base">
            {l("Tous nos services", "All our services")}<ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Advertising banners */}
      <AdsConsentCard pick={l} />
      <PromoBanners title={l("À découvrir sur NOHIVO", "Discover on NOHIVO")} pick={l} ads={homeAds} />

      {/* What went online lately, then one row in two halves: Boutique (6) and professionals (8) */}
      <NewsBanners pick={l} />
      <SplitBanners pick={l} />

      {/* Bags and shoes (15 photos), then services at home (carpets, cars, lawns, painting) */}
      <FashionBanner pick={l} />
      <BabyHomeBanner pick={l} />
      <ServicesBanner pick={l} />

      {/* Partners: 20 banners that change every 5 seconds, sliding towards the right; last, clients come for the services first. */}
      <PartnerBanners signedIn={!!user} pick={l} />
    </div>
  );
}
