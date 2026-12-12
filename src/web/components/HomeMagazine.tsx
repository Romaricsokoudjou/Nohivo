import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, TrendingUp } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { useCatalog } from "../lib/ref";
import { CategoryIcon } from "./Icon";
import { magazinePhotos, photo } from "../lib/photos";

const COVER_MS = 120_000;

/** Covers are NOHIVO illustrations served by the app; an Unsplash id still works if one is added. */
const coverSrc = (c: string) => (c.startsWith("/") ? c : photo(c, 900, 1200));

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
      img.src = coverSrc(next);
    }, COVER_MS);
    return () => { alive = false; window.clearInterval(t); };
  }, [list]);
  return state;
}

/** Phone home page laid out like a magazine: one cover, a row of stories, the most asked services. */
export function HomeMagazine() {
  const { lang } = useI18n();
  const { user } = useAuth();
  const categories = useCatalog() ?? [];
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);

  const hour = new Date().getHours();
  const hello = hour < 12 ? l("Bonjour", "Good morning") : hour < 18 ? l("Bon après-midi", "Good afternoon") : l("Bonsoir", "Good evening");
  const { cover, previous } = useRotatingCover(magazinePhotos.covers);

  const stories = [
    { to: "/flash", tag: "DELIVERY", img: magazinePhotos.flash, title: l("Livré avant votre café", "Delivered before your coffee"), sub: l("Colis, repas, courses", "Parcels, meals, shopping") },
    { to: "/go", tag: "GO", img: magazinePhotos.go, title: l("Arrivez à l'heure, serein", "Arrive on time, relaxed"), sub: l("Prix affiché avant de partir", "Price shown before you go") },
    { to: "/care", tag: "HOME SERVICES", img: magazinePhotos.care, title: l("Une maison qui respire", "A home that breathes"), sub: l("Ménage, garde, aide à domicile", "Cleaning, childcare, home help") },
    { to: "/recherche", tag: "WORKERS", img: magazinePhotos.pros, title: l("Le bon pro, tout de suite", "The right pro, right away"), sub: l("Vérifiés et notés", "Checked and rated") },
  ];

  const tops = categories
    .filter((c) => c.trades.length)
    .slice(0, 8)
    .map((c) => ({ key: c.id, icon: c.icon, name: c.trades[0].name, to: `/recherche?trade=${c.trades[0].slug}&label=${encodeURIComponent(c.trades[0].name)}` }));

  return (
    <div className="bg-ivory pb-4 pt-4 md:hidden">
      <p className="px-4 text-[15px] text-slate-500">
        {hello}{user ? `, ${user.firstName}` : ""}
        <span className="mt-0.5 block font-display text-2xl font-bold leading-tight text-ink">{l("Partout dans le monde, près de chez vous.", "All over the world, close to home.")}</span>
      </p>

      {/* Cover */}
      <section className="relative mx-3 mt-4 h-[min(66vh,520px)] overflow-hidden rounded-[28px] bg-brand-900 text-white shadow-[0_24px_48px_-24px_rgba(6,26,20,0.6)]">
        {previous && <img src={coverSrc(previous)} alt="" className="absolute inset-0 h-full w-full object-cover" />}
        <img key={cover} src={coverSrc(cover)} alt="" className={`absolute inset-0 h-full w-full object-cover ${previous ? "cover-fade" : ""}`} fetchPriority="high" />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-brand-950/30 to-brand-950/95" aria-hidden="true" />
        <span className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-full border border-gold-300/45 bg-brand-950/40 px-3 py-1.5 text-[13px] font-semibold text-gold-200 backdrop-blur">
          <span className="h-1.5 w-1.5 rounded-full bg-gold-300" aria-hidden="true" />{l("À la une", "Cover story")}
        </span>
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
      <div className="no-scrollbar mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-1">
        {stories.map((s) => (
          <Link key={s.to} to={s.to} className="w-[72%] max-w-[290px] shrink-0 snap-start overflow-hidden rounded-[22px] border border-slate-200/80 bg-white">
            <span className="relative block h-[170px] bg-brand-100">
              <img src={photo(s.img, 640, 380)} alt="" loading="lazy" className="h-full w-full object-cover" />
              <span className="absolute left-3 top-3 rounded-full bg-brand-950/60 px-2.5 py-1 text-xs font-bold tracking-wide text-gold-200">{s.tag}</span>
            </span>
            <span className="block px-3.5 pb-4 pt-3">
              <span className="block text-lg font-bold leading-snug text-ink">{s.title}</span>
              <span className="mt-0.5 block text-sm text-slate-500">{s.sub}</span>
            </span>
          </Link>
        ))}
      </div>

      {/* Most asked */}
      {tops.length > 0 && (
        <>
          <div className="mx-4 mt-8 flex items-baseline justify-between">
            <h2 className="font-display text-[23px] font-bold">{l("Les plus demandés", "Most asked for")}</h2>
            <Link to="/recherche" className="text-sm font-semibold text-brand-700">{l("Tout voir", "See all")}</Link>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-x-2 gap-y-4 px-3">
            {tops.map((t) => (
              <Link key={t.key} to={t.to} className="flex flex-col items-center gap-1.5 text-center text-[13px] font-semibold leading-tight text-ink">
                <span className="flex h-[62px] w-[62px] items-center justify-center rounded-[20px] border border-slate-200/80 bg-white text-brand-600">
                  <CategoryIcon name={t.icon} className="h-6 w-6" />
                </span>
                <span className="line-clamp-2">{t.name}</span>
              </Link>
            ))}
          </div>
        </>
      )}

      {/* Partners */}
      <section className="mx-3 mt-8 grid grid-cols-[minmax(0,1fr)_88px] items-center gap-3 overflow-hidden rounded-[26px] bg-brand-800 p-5 text-white">
        <div>
          <h3 className="font-display text-2xl font-bold leading-tight text-white">{l("Gagnez avec NOHIVO", "Earn with NOHIVO")}</h3>
          <p className="mt-2 text-[15px] text-brand-100">{l("Invitez des chauffeurs et des livreurs, gagnez sur chaque course qu'ils font.", "Invite drivers and couriers, earn on every ride they make.")}</p>
          <Link to={user ? "/compte" : "/inscription"} className="btn-gold mt-4 rounded-xl px-4">{l("Devenir partenaire", "Become a partner")}</Link>
        </div>
        <span className="flex h-[88px] w-[88px] items-center justify-center rounded-full bg-brand-700 text-gold-300">
          <TrendingUp className="h-11 w-11" strokeWidth={2.4} aria-hidden="true" />
        </span>
      </section>
    </div>
  );
}
