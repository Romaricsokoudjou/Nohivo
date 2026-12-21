import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowRight } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { useCatalog } from "../lib/ref";
import { categoryPhoto, magazinePhotos, photo } from "../lib/photos";
import { homeBanners } from "../lib/banners";
import { PartnerBanners } from "./PartnerBanners";
import { BabyHomeBanner, FashionBanner, NewsBanners, ServicesBanner, SplitBanners } from "./HomeExtraBanners";
import { api, fileUrl } from "../lib/api";
import { openAd, useAds, type Ad } from "../lib/ads";

const COVER_MS = 120_000;
const SLIDE_MS = 5_000;

type Pair = [fr: string, en: string];
/** Card text for each trade category in « Vos envies du moment »; a category added later in the admin shows its own name. */
const TRADE_STORIES: Record<string, { tag: Pair; title: Pair; sub: Pair; img?: string }> = {
  "electricite-energie": { tag: ["ÉLECTRICITÉ", "ELECTRICITY"], title: ["Du courant sans souci", "Power without worry"], sub: ["Installation, solaire, dépannage", "Wiring, solar, repairs"] },
  "plomberie-sanitaires": { tag: ["PLOMBERIE", "PLUMBING"], title: ["Plus jamais de fuite", "No more leaks"], sub: ["Plombier, chauffe-eau, sanitaires", "Plumber, water heater, bathroom"] },
  "climatisation-refrigeration": { tag: ["CLIMATISATION", "AIR CONDITIONING"], title: ["La fraîcheur revient", "Cool again"], sub: ["Climatiseurs, frigos, chambres froides", "AC, fridges, cold rooms"] },
  "telephonie-electronique": { tag: ["TÉLÉPHONES", "PHONES"], title: ["Votre téléphone comme neuf", "Your phone like new"], sub: ["Téléphones, ordinateurs, électronique", "Phones, computers, electronics"] },
  "informatique-technologies": { tag: ["INFORMATIQUE", "IT"], title: ["Des pros du numérique", "Digital pros"], sub: ["Dépannage, Wi-Fi, sites et applis", "Repairs, Wi-Fi, websites and apps"] },
  "securite-surveillance": { tag: ["SÉCURITÉ", "SECURITY"], title: ["Dormez tranquille", "Sleep soundly"], sub: ["Caméras, alarmes, serrures", "Cameras, alarms, locks"] },
  "batiment-construction": { tag: ["BÂTIMENT", "BUILDING"], title: ["Construire et rénover", "Build and renovate"], sub: ["Maçons, carreleurs, peintres", "Masons, tilers, painters"] },
  "automobile-transport": { tag: ["AUTOMOBILE", "CARS"], title: ["Votre véhicule en bonnes mains", "Your vehicle in good hands"], sub: ["Mécanique, carrosserie, pneus", "Mechanics, bodywork, tyres"] },
  "pressing-textile": { tag: ["PRESSING", "LAUNDRY"], title: ["Des vêtements impeccables", "Spotless clothes"], sub: ["Repassage, blanchisserie", "Ironing, laundry"], img: "photo-1714321960831-c8753b534400" },
  "beaute-soins": { tag: ["BEAUTÉ", "BEAUTY"], title: ["Prenez soin de vous", "Take care of yourself"], sub: ["Coiffure, barbier, esthétique", "Hair, barber, beauty care"] },
  "maison-entretien": { tag: ["MAISON", "HOME"], title: ["Une maison nette", "A spotless home"], sub: ["Ménage, jardin, déménagement", "Cleaning, garden, moving"] },
  "couture-artisanat": { tag: ["COUTURE", "TAILORING"], title: ["Fait main, sur mesure", "Handmade, made to measure"], sub: ["Couturiers, tailleurs", "Dressmakers, tailors"] },
  "electromenager-equipements": { tag: ["ÉLECTROMÉNAGER", "APPLIANCES"], title: ["Vos appareils réparés", "Your appliances fixed"], sub: ["Machines à laver, cuisinières, fours", "Washing machines, cookers, ovens"] },
  "formation-langues": { tag: ["LANGUES", "LANGUAGES"], title: ["Apprenez une langue", "Learn a language"], sub: ["Cours avec des profs vérifiés", "Lessons with checked teachers"] },
  "aide-domicile-enfants": { tag: ["À DOMICILE", "AT HOME"], title: ["De l'aide à la maison", "Help at home"], sub: ["Nounous, aide à domicile, cuisiniers", "Nannies, home help, cooks"] },
  "evenements-photo-video": { tag: ["ÉVÉNEMENTS", "EVENTS"], title: ["Des fêtes réussies", "Events done right"], sub: ["Photographes, traiteurs, décorateurs", "Photographers, caterers, decorators"] },
  "graphisme-communication": { tag: ["COMMUNICATION", "COMMUNICATION"], title: ["Faites-vous remarquer", "Get noticed"], sub: ["Graphistes, infographes, community managers", "Graphic designers, community managers"] },
  "cours-traduction": { tag: ["COURS", "LESSONS"], title: ["Apprendre et comprendre", "Learn and understand"], sub: ["Répétiteurs, enseignants, traducteurs", "Tutors, teachers, translators"] },
};

/** Moves the row of stories by one card every five seconds, to the end and then back, and stops for a while when touched. */
function useAutoSlide(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let dir = 1;
    let pausedUntil = 0;
    const pause = () => { pausedUntil = Date.now() + 8_000; };
    const events = ["pointerdown", "touchstart", "wheel"] as const;
    events.forEach((e) => el.addEventListener(e, pause, { passive: true }));
    const t = window.setInterval(() => {
      if (document.hidden || Date.now() < pausedUntil) return;
      const card = el.firstElementChild as HTMLElement | null;
      const max = el.scrollWidth - el.clientWidth;
      if (!card || max <= 0) return;
      if (dir > 0 && el.scrollLeft >= max - 4) dir = -1;
      else if (dir < 0 && el.scrollLeft <= 4) dir = 1;
      el.scrollBy({ left: dir * (card.offsetWidth + 12), behavior: "smooth" });
    }, SLIDE_MS);
    return () => {
      window.clearInterval(t);
      events.forEach((e) => el.removeEventListener(e, pause));
    };
  }, [ref]);
}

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

/** Phone home page laid out like a magazine: one cover, a row of stories, the most asked services. */
export function HomeMagazine() {
  const { lang } = useI18n();
  const { user } = useAuth();
  const categories = useCatalog() ?? [];
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [homeAds] = useAds("home", 3);

  const hour = new Date().getHours();
  const hello = hour < 12 ? l("Bonjour", "Good morning") : hour < 18 ? l("Bon après-midi", "Good afternoon") : l("Bonsoir", "Good evening");
  const { cover, previous } = useRotatingCover(magazinePhotos.covers);

  const stories = [
    { to: "/flash", tag: "DELIVERY", img: magazinePhotos.flash, title: l("Livré avant votre café", "Delivered before your coffee"), sub: l("Colis, repas, courses", "Parcels, meals, shopping") },
    { to: "/go", tag: "GO", img: magazinePhotos.go, title: l("Arrivez à l'heure, serein", "Arrive on time, relaxed"), sub: l("Prix affiché avant de partir", "Price shown before you go") },
    { to: "/care", tag: "HOME SERVICES", img: magazinePhotos.care, title: l("Une maison qui respire", "A home that breathes"), sub: l("Ménage, garde, aide à domicile", "Cleaning, childcare, home help") },
    { to: "/recherche", tag: "WORKERS", img: magazinePhotos.pros, title: l("Le bon pro, tout de suite", "The right pro, right away"), sub: l("Vérifiés et notés", "Checked and rated") },
    { to: "/restaurants", tag: "RESTAURANTS", img: magazinePhotos.restaurants, title: l("Vos plats préférés", "Your favourite dishes"), sub: l("Livrés ou à emporter", "Delivered or to take away") },
    { to: "/location", tag: "CAR RENTAL", img: magazinePhotos.rental, title: l("Une voiture quand il faut", "A car when you need one"), sub: l("À l'heure ou à la journée", "By the hour or by the day") },
    { to: "/immobilier", tag: "REAL ESTATE", img: magazinePhotos.realEstate, title: l("Trouvez votre chez-vous", "Find your place"), sub: l("Location et vente", "Rent and sale") },
    // Language lessons are bought in NOHIVO; NOHIVO LINGO is the trainers' application (Romaric, 2026-12-21).
    { to: "/langues", tag: l("COURS DE LANGUE", "LANGUAGE LESSONS"), img: categoryPhoto("formation-langues", 640, 380), title: l("Apprenez une langue avec un prof", "Learn a language with a teacher"), sub: l("En ligne ou en personne", "Online or in person") },
    ...categories
      // Language lessons have their own card above (/langues).
      .filter((c) => c.trades.length && c.slug !== "autres-services" && c.slug !== "formation-langues")
      .map((c) => {
        const copy = TRADE_STORIES[c.slug];
        return {
          to: `/recherche?category=${c.slug}&label=${encodeURIComponent(c.name)}`,
          tag: copy ? l(copy.tag[0], copy.tag[1]) : c.name.toUpperCase(),
          img: copy?.img ?? categoryPhoto(c.slug, 640, 380),
          title: copy ? l(copy.title[0], copy.title[1]) : c.name,
          sub: copy ? l(copy.sub[0], copy.sub[1]) : c.trades.slice(0, 3).map((t) => t.name).join(", "),
        };
      }),
  ];
  const storiesRef = useRef<HTMLDivElement>(null);
  useAutoSlide(storiesRef);


  return (
    <div className="bg-ivory pb-4 pt-4 md:hidden">
      <p className="px-4 text-[15px] text-slate-500">
        {hello}{user ? `, ${user.firstName}` : ""}
      </p>

      {/* Cover */}
      <section className="relative mx-3 mt-4 h-[min(66vh,520px)] overflow-hidden rounded-[28px] bg-brand-900 text-white shadow-[0_24px_48px_-24px_rgba(6,26,20,0.6)]">
        {previous && <img src={photo(previous, 900, 1200)} alt="" className="absolute inset-0 h-full w-full object-cover" />}
        <img key={cover} src={photo(cover, 900, 1200)} alt="" className={`absolute inset-0 h-full w-full object-cover ${previous ? "cover-fade" : ""}`} fetchPriority="high" />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-brand-950/30 to-brand-950/95" aria-hidden="true" />
        <div className="absolute inset-x-5 bottom-6">
          <h1 className="font-display text-[clamp(2.2rem,10.5vw,2.9rem)] font-extrabold leading-[1.02] tracking-tight text-white">
            {l("Le meilleur, où que vous soyez.", "The best, wherever you are.")}
          </h1>
          <p className="mt-2.5 max-w-[30ch] text-brand-50/90">{l("Une course, un colis, une aide à la maison ou un pro de confiance.", "A ride, a parcel, help at home or a trusted pro.")}</p>
          <Link to="/services" className="btn-gold mt-5 inline-flex h-12 items-center rounded-xl px-5 text-base">
            {l("Commencer", "Get started")}<ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Stories */}
      <h2 className="mx-4 mt-8 font-display text-[23px] font-bold">{l("Vos envies du moment", "What you feel like")}</h2>
      <div ref={storiesRef} className="no-scrollbar mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-1">
        {stories.map((s) => (
          <Link key={s.to} to={s.to} className="w-[72%] max-w-[290px] shrink-0 snap-start overflow-hidden rounded-[22px] border border-slate-200/80 bg-white">
            <span className="relative block h-[170px] bg-brand-100">
              <img src={s.img.startsWith("https://") ? s.img : photo(s.img, 640, 380)} alt="" loading="lazy" className="h-full w-full object-cover" />
              <span className="absolute left-3 top-3 max-w-[85%] truncate rounded-full bg-brand-950/60 px-2.5 py-1 text-xs font-bold tracking-wide text-gold-200">{s.tag}</span>
            </span>
            <span className="block px-3.5 pb-4 pt-3">
              <span className="block truncate text-lg font-bold leading-snug text-ink">{s.title}</span>
              <span className="mt-0.5 block truncate text-sm text-slate-500">{s.sub}</span>
            </span>
          </Link>
        ))}
      </div>

      {/* Advertising banners */}
      <AdsConsentCard pick={l} />
      <PromoBanners title={l("À découvrir sur NOHIVO", "Discover on NOHIVO")} pick={l} ads={homeAds} />

      {/* Partners: 20 banners that change every 5 seconds, sliding towards the right */}
      <PartnerBanners signedIn={!!user} pick={l} />

      {/* What went online lately, then one row in two halves: Boutique (6) and professionals (8) */}
      <NewsBanners pick={l} />
      <SplitBanners pick={l} />

      {/* Bags and shoes (15 photos), then services at home (carpets, cars, lawns, painting) */}
      <FashionBanner pick={l} />
      <BabyHomeBanner pick={l} />
      <ServicesBanner pick={l} />
    </div>
  );
}
