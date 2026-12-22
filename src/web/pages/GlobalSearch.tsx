import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { BadgeCheck, BedDouble, ChevronRight, MapPin, Search, ShoppingBag, Sparkles } from "lucide-react";
import { api, fileUrl, formatMoney, qs } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useCatalog, useSearchCountry } from "../lib/ref";
import { tradeName, useCareTrades } from "../lib/care";
import { WorkerIcon } from "../components/WorkerIcon";
import type { ProCard } from "../lib/types";
import type { ProductCard } from "../lib/storeCatalog";
import type { FoundPlace } from "../components/PlaceSearch";
import { LODGING_TYPES, tx, type PlaceResult } from "../lib/place";
import { hotelLine, type KnownHotel } from "./place/KnownHotels";

type Group = "all" | "workers" | "shop" | "stays" | "home" | "places";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Keeps the search pill just above the phone keyboard (iOS does not move fixed elements on its own). */
function useKeyboardOffset() {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const on = () => setOffset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    vv.addEventListener("resize", on);
    vv.addEventListener("scroll", on);
    on();
    return () => { vv.removeEventListener("resize", on); vv.removeEventListener("scroll", on); };
  }, []);
  return offset;
}

/** SEARCH: one box for everything on NOHIVO — trades, workers, shop products, home services and places. */
export function GlobalSearchPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [group, setGroup] = useState<Group>("all");
  const [country] = useSearchCountry();
  const catalog = useCatalog("workers");
  const careTrades = useCareTrades();
  const keyboard = useKeyboardOffset();
  const input = useRef<HTMLInputElement>(null);
  const [pros, setPros] = useState<ProCard[] | null>(null);
  const [products, setProducts] = useState<(ProductCard & { differences?: string[] })[] | null>(null);
  const [places, setPlaces] = useState<FoundPlace[] | null>(null);
  const [stays, setStays] = useState<PlaceResult[] | null>(null);
  /** Well-known hotels not on NOHIVO yet, found by their name or city. */
  const [hotels, setHotels] = useState<KnownHotel[]>([]);
  /** Trades understood from the phrase (« fuite sous l'évier » → Plombier). */
  const [understoodTrades, setUnderstoodTrades] = useState<{ slug: string; name: string }[]>([]);

  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    setPros(null); setProducts(null); setPlaces(null); setStays(null); setHotels([]); setUnderstoodTrades([]);
    if (term.length < 2) return;
    let live = true;
    // NOHIVO SMART SEARCH (typing: rules only, no AI): trades, cities and needs read from the phrase.
    api.get<{ results: ProCard[]; understood?: { trades: { slug: string; name: string }[] } | null }>(`/pros/search${qs({ q: term, lang, live: "1" })}`)
      .then((r) => { if (!live) return; setPros(r.results.slice(0, 5)); setUnderstoodTrades(r.understood?.trades ?? []); })
      .catch(() => live && setPros([]));
    // Stays from NOHIVO PLACE: type, equipment, city, guests and budget read from the phrase.
    api.get<{ results: PlaceResult[] }>(`/place/search${qs({ q: term, live: "1" })}`).then((r) => live && setStays(r.results.slice(0, 5))).catch(() => live && setStays([]));
    if (term.length >= 3) api.get<{ items: KnownHotel[] }>(`/known/hotel${qs({ q: term, limit: 5 })}`).then((r) => live && setHotels(r.items.filter((h) => !h.onNohivo))).catch(() => live && setHotels([]));
    // Devices come from NOHIVO STORE.
    // NOHIVO SMART SEARCH: phrases, mistakes, budgets; the closest products when nothing matches.
    api.get<{ products: ProductCard[]; alternatives: (ProductCard & { differences: string[] })[] }>(`/search/shop${qs({ q: term, lang, live: "1" })}`)
      .then((r) => live && setProducts(r.products.length ? r.products.slice(0, 5) : r.alternatives.slice(0, 3)))
      .catch(() => live && setProducts([]));
    // Places also query the map provider (daily quota), so they wait for three letters.
    if (term.length >= 3) api.get<{ results: FoundPlace[] }>(`/places/search${qs({ q: term, country, wide: "1" })}`).then((r) => live && setPlaces(r.results.slice(0, 5))).catch(() => live && setPlaces([]));
    else setPlaces([]);
    return () => { live = false; };
  }, [term, country, lang]);

  const trades = useMemo(() => {
    if (term.length < 2 || !catalog) return [];
    const n = norm(term);
    const named = catalog.flatMap((c) => c.trades).filter((t) => norm(t.name).includes(n));
    const all = catalog.flatMap((c) => c.trades);
    const understood = understoodTrades.map((u) => all.find((t) => t.slug === u.slug) ?? { id: u.slug, slug: u.slug, name: u.name });
    return [...named, ...understood.filter((u) => !named.some((t) => t.slug === u.slug))].slice(0, 5);
  }, [term, catalog, understoodTrades]);
  const homeTrades = useMemo(() => {
    if (term.length < 2 || !careTrades) return [];
    const n = norm(term);
    return careTrades.filter((t) => norm(t.nameFr).includes(n) || norm(t.nameEn).includes(n)).slice(0, 5);
  }, [term, careTrades]);

  const searching = term.length >= 2;
  const loading = searching && (pros === null || products === null || places === null || stays === null);
  const show = (g: Group) => group === "all" || group === g;
  const nothing = searching && !loading && !trades.length && !homeTrades.length && !pros?.length && !products?.length && !places?.length && !stays?.length && !hotels.length;

  const chips: [Group, string][] = [["all", l("Tout", "All")], ["workers", "Workers"], ["shop", l("Boutique", "Shop")], ["stays", l("Hébergements", "Stays")], ["home", "Home services"], ["places", l("Lieux", "Places")]];

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-64px)] max-w-2xl flex-col px-4 pt-4" style={{ paddingBottom: keyboard + 120 }}>
      {!searching ? (
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <span className="flex h-24 w-24 items-center justify-center rounded-full bg-slate-100 text-slate-400">
            <Search className="h-10 w-10" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <p className="mt-4 text-sm text-slate-500">{l("Tout NOHIVO, en une recherche.", "All of NOHIVO, in one search.")}</p>
        </div>
      ) : (
        <>
          <div className="no-scrollbar -mx-4 mb-2 flex gap-2 overflow-x-auto px-4">
            {chips.map(([g, label]) => (
              <button key={g} onClick={() => setGroup(g)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${group === g ? "bg-brand-800 text-white" : "bg-slate-100 text-slate-600"}`}>{label}</button>
            ))}
          </div>

          {show("workers") && trades.length > 0 && (
            <Section title={l("MÉTIERS", "TRADES")}>
              {trades.map((t) => (
                <Row key={t.id} to={`/recherche${qs({ trade: t.slug, label: t.name })}`} icon={<WorkerIcon className="h-4 w-4" strokeWidth={2.1} />} title={t.name} sub={l("Voir les travailleurs", "See workers")} />
              ))}
            </Section>
          )}
          {show("workers") && !!pros?.length && (
            <Section title="WORKERS">
              {pros.map((p) => (
                <Row
                  key={p.id}
                  to={`/p/${p.slug}`}
                  avatar={fileUrl(p.avatarKey) ?? undefined}
                  initials={p.displayName.slice(0, 2).toUpperCase()}
                  title={<>{p.displayName}{p.blueBadge && <BadgeCheck className="ml-1 inline h-4 w-4 text-sky-600" aria-label={l("Vérifié", "Verified")} />}</>}
                  sub={[p.trades?.[0], p.city, p.ratingCount ? p.ratingAvg.toFixed(1) : null].filter(Boolean).join(" · ")}
                />
              ))}
              <Row to={`/recherche${qs({ q: term })}`} icon={<ChevronRight className="h-4 w-4" />} title={l("Voir tous les travailleurs", "See all workers")} sub={`« ${term} »`} />
            </Section>
          )}
          {show("shop") && !!products?.length && (
            <Section title="STORE">
              {products.map((p) => (
                <Row key={p.id} to={`/boutique/produit/${p.id}`} avatar={fileUrl(p.photoKey) ?? undefined} icon={<ShoppingBag className="h-4 w-4" />} square title={p.name} sub={[p.priceMinor != null ? formatMoney(p.priceMinor, p.currency, lang) : p.brand, p.differences?.join(" · ")].filter(Boolean).join(" · ")} />
              ))}
            </Section>
          )}
          {show("stays") && hotels.length > 0 && (
            <Section title={l("GRANDS HÔTELS", "WELL-KNOWN HOTELS")}>
              {hotels.map((h) => (
                <Row key={h.id} to={`/hebergement/connu/${h.id}`} avatar={h.photoUrl ?? undefined} icon={<BedDouble className="h-4 w-4" />} square title={h.name}
                  sub={[hotelLine(h, lang), l("Pas encore sur NOHIVO", "Not on NOHIVO yet")].filter(Boolean).join(" · ")} />
              ))}
            </Section>
          )}
          {show("stays") && !!stays?.length && (
            <Section title={l("HÉBERGEMENTS", "STAYS")}>
              {stays.map((s) => (
                <Row key={s.id} to={`/hebergement/${s.code}`} avatar={fileUrl(s.photoKey) ?? undefined} icon={<BedDouble className="h-4 w-4" />} square title={s.name}
                  sub={[tx(lang, LODGING_TYPES[s.type] ?? LODGING_TYPES.other), s.city, s.fromPriceMinor != null ? `${l("dès", "from")} ${formatMoney(s.fromPriceMinor, s.currency, lang)}` : null].filter(Boolean).join(" · ")} />
              ))}
              <Row to={`/hebergement${qs({ q: term })}`} icon={<ChevronRight className="h-4 w-4" />} title={l("Voir tous les hébergements", "See all stays")} sub={`« ${term} »`} />
            </Section>
          )}
          {show("home") && homeTrades.length > 0 && (
            <Section title="HOME SERVICES">
              {homeTrades.map((t) => (
                <Row key={t.slug} to={`/care${qs({ metier: t.slug })}`} icon={<Sparkles className="h-4 w-4" />} square title={tradeName(t, lang)} sub={l("Service à domicile", "Home service")} />
              ))}
            </Section>
          )}
          {show("places") && !!places?.length && (
            <Section title={l("LIEUX", "PLACES")}>
              {places.map((p) => (
                <Row key={p.id} to="/go" icon={<MapPin className="h-4 w-4" />} square title={p.name} sub={[p.district, p.city].filter(Boolean).join(", ")} />
              ))}
            </Section>
          )}

          {loading && <p className="py-6 text-center text-sm text-slate-500">{l("Recherche…", "Searching…")}</p>}
          {nothing && <p className="py-10 text-center text-sm text-slate-500">{l("Aucun résultat.", "No results.")}</p>}
        </>
      )}

      <form
        role="search"
        onSubmit={(e) => { e.preventDefault(); input.current?.blur(); }}
        className="fixed inset-x-0 z-40 mx-auto max-w-2xl px-4 transition-[bottom] duration-150"
        style={{ bottom: keyboard ? keyboard + 10 : "calc(env(safe-area-inset-bottom) + 18px)" }}
      >
        <label className="flex items-center gap-3 rounded-full border border-slate-200 bg-white px-5 py-3.5 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.35)] focus-within:border-gold-400">
          <Search className="h-5 w-5 shrink-0 text-ink" aria-hidden="true" />
          <input
            ref={input}
            type="search"
            enterKeyHint="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={l("Rechercher des travailleurs, produits, lieux…", "Search workers, products, places…")}
            aria-label={l("Rechercher dans NOHIVO", "Search NOHIVO")}
            className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-slate-400"
          />
        </label>
      </form>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-3">
      <h2 className="mb-1.5 px-1 text-[10.5px] font-extrabold tracking-wider text-gold-600">{title}</h2>
      <ul className="space-y-1.5">{children}</ul>
    </section>
  );
}

function Row({ to, title, sub, icon, avatar, initials, square }: { to: string; title: ReactNode; sub?: string; icon?: ReactNode; avatar?: string; initials?: string; square?: boolean }) {
  return (
    <li>
      <Link to={to} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 transition hover:border-gold-300">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden bg-slate-100 text-xs font-bold text-brand-800 ${square ? "rounded-lg" : "rounded-full"}`}>
          {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : icon ?? initials}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-ink">{title}</span>
          {sub && <span className="block truncate text-xs text-slate-600">{sub}</span>}
        </span>
      </Link>
    </li>
  );
}
