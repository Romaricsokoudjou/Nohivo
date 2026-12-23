import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ArrowRight, Lock, Package, Search } from "lucide-react";
import { Alert, Spinner } from "../../components/ui";
import { api, ApiRequestError, fileUrl, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import type { ProductCard } from "../../lib/storeCatalog";
import { ProductGrid } from "../store/StoreParts";

/**
 * NOHIVO LINGERIE in the NOHIVO application (Romaric, 2026-12-23): the Lingerie department of the Boutique, by category,
 * with its own search bar at the top. Adult categories (jeux, sex toys, cafés et bonbons) open after the 18+ door, with
 * « Vous serez livré en toute discrétion ».
 */

export interface LingerieCategory { code: string; nameFr: string; nameEn: string; adult: boolean; locked: boolean }
interface LingerieHome { adultConfirmed: boolean; hidden: boolean; categories: LingerieCategory[]; banner: ProductCard[]; products: (ProductCard & { subcategory?: string })[] }

/** « Vous serez livré en toute discrétion » (Romaric's words), with the neutral parcel. */
export function DiscreetLine({ dark = false }: { dark?: boolean }) {
  const { lang } = useI18n();
  return (
    <p className={`flex items-center gap-2 rounded-2xl border px-3 py-2 text-sm font-semibold ${dark ? "border-gold-300/60 text-gold-100" : "border-gold-400 bg-gold-50 text-ink"}`}>
      <Package className="h-5 w-5 shrink-0 text-gold-500" aria-hidden="true" />
      {lang === "en" ? "You will be delivered with complete discretion" : "Vous serez livré en toute discrétion"}
    </p>
  );
}

/** The 18+ door: the date of birth, asked once and not kept. */
export function AgeDoor({ onDone }: { onDone: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user } = useAuth();
  const [d, setD] = useState({ day: "", month: "", year: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!user) {
    return (
      <div className="mx-auto max-w-sm space-y-4 rounded-3xl bg-brand-950 p-6 text-center text-white">
        <p className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-gold-300 font-display text-3xl font-bold text-gold-300">18+</p>
        <h1 className="font-display text-2xl font-bold">{l("Réservé aux adultes", "Adults only")}</h1>
        <Link to={`/connexion?next=${encodeURIComponent(window.location.pathname + window.location.search)}`} className="btn-primary inline-flex">{l("Se connecter", "Sign in")}</Link>
      </div>
    );
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const birthDate = `${d.year.padStart(4, "0")}-${d.month.padStart(2, "0")}-${d.day.padStart(2, "0")}`;
    setBusy(true);
    try {
      await api.post("/me/lingerie/age", { birthDate });
      onDone();
    } catch (x) {
      const code = x instanceof ApiRequestError ? x.code : "";
      setErr(code === "lingerie_under_18" ? l("Cette partie est réservée aux 18 ans et plus.", "This part is for people aged 18 and over.") : l("Date de naissance non valable.", "Date of birth not valid."));
    } finally { setBusy(false); }
  };
  const box = "input text-center text-lg";
  return (
    <form onSubmit={submit} className="mx-auto max-w-sm space-y-4 rounded-3xl bg-brand-950 p-6 text-center text-white">
      <p className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-gold-300 font-display text-3xl font-bold text-gold-300">18+</p>
      <h1 className="font-display text-2xl font-bold">{l("Réservé aux adultes", "Adults only")}</h1>
      <div className="grid grid-cols-[1fr_1fr_1.4fr] gap-2 text-left text-xs text-brand-50/80">
        <label>{l("Jour", "Day")}<input className={box} inputMode="numeric" maxLength={2} placeholder="JJ" value={d.day} onChange={(e) => setD({ ...d, day: e.target.value.replace(/\D/g, "") })} required /></label>
        <label>{l("Mois", "Month")}<input className={box} inputMode="numeric" maxLength={2} placeholder="MM" value={d.month} onChange={(e) => setD({ ...d, month: e.target.value.replace(/\D/g, "") })} required /></label>
        <label>{l("Année", "Year")}<input className={box} inputMode="numeric" maxLength={4} placeholder="AAAA" value={d.year} onChange={(e) => setD({ ...d, year: e.target.value.replace(/\D/g, "") })} required /></label>
      </div>
      {err && <Alert>{err}</Alert>}
      <button className="btn-primary w-full" disabled={busy || d.year.length !== 4}>{l("Entrer", "Enter")}</button>
    </form>
  );
}

/** Search bar of the department, at the top. */
function LingerieSearch({ initial }: { initial: string }) {
  const { lang } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState(initial);
  useEffect(() => setQ(initial), [initial]);
  return (
    <form onSubmit={(e) => { e.preventDefault(); navigate(`/boutique/lingerie${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`); }}
      className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
      <Search className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
      <input className="min-w-0 flex-1 bg-transparent text-base outline-none" value={q} onChange={(e) => setQ(e.target.value)}
        placeholder={lang === "en" ? "Search lingerie" : "Rechercher dans la lingerie"} aria-label={lang === "en" ? "Search" : "Rechercher"} />
    </form>
  );
}

/** /boutique/lingerie: search, categories (no mixing), products of the chosen category. */
export function LingeriePage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [params, setParams] = useSearchParams();
  const category = params.get("categorie") ?? "";
  const q = params.get("q") ?? "";
  const [home, setHome] = useState<LingerieHome | null>(null);
  const [list, setList] = useState<{ products: ProductCard[]; locked: boolean } | null>(null);
  const [door, setDoor] = useState(false);
  const loadHome = () => api.get<LingerieHome>("/lingerie/home").then(setHome).catch(() => setHome({ adultConfirmed: false, hidden: false, categories: [], banner: [], products: [] }));
  useEffect(() => { void loadHome(); }, []);
  useEffect(() => {
    if (!category && !q) { setList(null); return; }
    setList(null);
    const p = new URLSearchParams();
    if (category) p.set("category", category);
    if (q) p.set("q", q);
    api.get<{ products: ProductCard[]; locked: boolean }>(`/lingerie/products?${p}`).then(setList).catch(() => setList({ products: [], locked: false }));
  }, [category, q, home?.adultConfirmed]);
  if (!home) return <Spinner />;
  const current = home.categories.find((c) => c.code === category);
  const pick = (c: LingerieCategory) => {
    if (c.locked && !home.adultConfirmed) { setDoor(true); setParams({ categorie: c.code }); return; }
    setDoor(false);
    setParams({ categorie: c.code });
  };
  const showDoor = door || (current?.locked && !home.adultConfirmed);
  return (
    <div className="space-y-5">
      <LingerieSearch initial={q} />
      <div>
        <h1 className="font-display text-3xl font-bold text-ink">{l("Lingerie", "Lingerie")}</h1>
      </div>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <button onClick={() => { setDoor(false); setParams({}); }} className={`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold ${!category && !q ? "border-ink bg-ink text-white" : "border-slate-200 bg-white text-ink"}`}>{l("Tout", "All")}</button>
        {home.categories.map((c) => (
          <button key={c.code} onClick={() => pick(c)}
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-4 py-2 text-sm font-semibold ${c.code === category ? "border-ink bg-ink text-white" : "border-slate-200 bg-white text-ink"}`}>
            {c.adult && <span className="text-[0.7rem] font-extrabold text-gold-600">18+</span>}
            {lang === "en" ? c.nameEn : c.nameFr}
            {c.locked && home.adultConfirmed && <Lock className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
        ))}
      </div>
      {current?.adult && <DiscreetLine />}
      {showDoor ? (
        <AgeDoor onDone={() => { setDoor(false); void loadHome(); }} />
      ) : current?.locked ? (
        <p className="card p-6 text-center text-slate-600">{l("Cette catégorie n'est pas disponible dans votre pays.", "This category is not available in your country.")}</p>
      ) : category || q ? (
        !list ? <Spinner /> : <ProductGrid products={list.products} empty={<p className="card p-8 text-center text-slate-600">{l("Aucun article pour l'instant.", "No article yet.")}</p>} />
      ) : (
        <ProductGrid products={home.products} empty={<p className="card p-8 text-center text-slate-600">{l("Les premiers articles arrivent bientôt.", "The first articles are coming soon.")}</p>} />
      )}
    </div>
  );
}

/** Slides through the articles one after the other, every `ms`, still when the phone asks for less motion. */
function useTicker(count: number, ms: number) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (count < 2 || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => { if (!document.hidden) setI((x) => (x + 1) % count); }, ms);
    return () => window.clearInterval(t);
  }, [count, ms]);
  return count ? i % count : 0;
}

/**
 * Lingerie banner of NOHIVO (Romaric : « une bannière … du 50 passage au minimum qui présente uniquement les accessoires de
 * lingerie, une fois que je suis dessus, on va voir les catégories ») : up to 80 lingerie articles (never adult ones),
 * a new one every 2.5 seconds; a tap opens the department.
 */
export function LingerieBanner({ pick }: { pick: (fr: string, en: string) => string }) {
  const [items, setItems] = useState<ProductCard[] | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    api.get<LingerieHome>("/lingerie/home").then((r) => { setItems(r.banner); setHidden(r.hidden); }).catch(() => setItems([]));
  }, []);
  const n = items?.length ?? 0;
  const i = useTicker(n, 2500);
  const strip = useRef<HTMLDivElement>(null);
  if (hidden || !items || n === 0) return null;
  const shown = [0, 1, 2].map((k) => items[(i + k) % n]).filter((x, k, a) => a.findIndex((y) => y.id === x.id) === k);
  return (
    <section className="mt-8 px-3" aria-label={pick("Lingerie", "Lingerie")}>
      <Link to="/boutique/lingerie" className="block overflow-hidden rounded-[24px] bg-brand-950 p-4 text-white shadow-[0_18px_36px_-22px_rgba(6,26,20,0.7)]">
        <span className="flex items-center justify-between gap-2">
          <span className="font-display text-[22px] font-bold">{pick("Lingerie", "Lingerie")}</span>
          <span className="inline-flex items-center gap-1 text-[13px] font-bold text-gold-200">{pick("Voir les catégories", "See the categories")}<ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
        </span>
        <div ref={strip} className="mt-3 grid grid-cols-3 gap-2">
          {shown.map((p) => (
            <span key={p.id} className="block overflow-hidden rounded-2xl bg-white">
              <span className="block aspect-square">{p.photoKey && <img src={fileUrl(p.photoKey)!} alt={p.name} className="h-full w-full object-cover" loading="lazy" />}</span>
              <span className="block truncate px-2 pt-1 text-[12px] font-semibold text-ink">{p.name}</span>
              <span className="block px-2 pb-1.5 text-[12px] font-bold text-brand-800">{p.priceMinor != null ? formatMoney(p.priceMinor, p.currency, "fr") : ""}</span>
            </span>
          ))}
        </div>
      </Link>
    </section>
  );
}

/** Promotions banner of NOHIVO (« une bannière, spécialisée la présentation des promotions »): products on promotion in the client's zone. */
export function PromotionsBanner({ pick }: { pick: (fr: string, en: string) => string }) {
  const [items, setItems] = useState<(ProductCard & { promoEndsAt?: string; promoKind?: string })[] | null>(null);
  useEffect(() => { api.get<{ products: ProductCard[] }>("/store/promotions/banner").then((r) => setItems(r.products)).catch(() => setItems([])); }, []);
  const n = items?.length ?? 0;
  const i = useTicker(n, 3000);
  if (!items || n === 0) return null;
  const shown = [0, 1].map((k) => items[(i + k) % n]).filter((x, k, a) => a.findIndex((y) => y.id === x.id) === k);
  const friday = items.some((p) => p.promoKind === "black_friday");
  return (
    <section className="mt-8 px-3" aria-label={pick("Promotions", "Deals")}>
      <div className="overflow-hidden rounded-[24px] bg-red-700 p-4 text-white">
        <p className="font-display text-[22px] font-bold">{friday ? "Black Friday" : pick("Promotions", "Deals")}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {shown.map((p) => (
            <Link key={p.id} to={`/boutique/produit/${p.id}`} className="relative block overflow-hidden rounded-2xl bg-white">
              <span className="absolute right-2 top-2 rounded-full bg-red-600 px-2 py-0.5 text-[12px] font-bold text-white">−{Math.round((p.promoBp ?? 0) / 100)} %</span>
              <span className="block aspect-square">{p.photoKey && <img src={fileUrl(p.photoKey)!} alt={p.name} className="h-full w-full object-contain p-2" loading="lazy" />}</span>
              <span className="block truncate px-2 pt-1 text-[12px] font-semibold text-ink">{p.name}</span>
              <span className="block px-2 pb-1.5 text-[12px] font-bold text-red-700">{p.priceMinor != null ? formatMoney(p.priceMinor, p.currency, "fr") : ""}
                {p.basePriceMinor != null && <span className="ml-1 font-normal text-slate-400 line-through">{formatMoney(p.basePriceMinor, p.currency, "fr")}</span>}</span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Paramètres › Discrétion: hide the Lingerie department (banner and tile), hide article names in Activité and notifications. */
export function DiscretionSettings() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [s, setS] = useState<{ hidden: boolean; hideNames: boolean } | null>(null);
  useEffect(() => { api.get<{ hidden: boolean; hideNames: boolean }>("/me/lingerie/privacy").then(setS).catch(() => setS({ hidden: false, hideNames: true })); }, []);
  if (!s) return <Spinner />;
  const set = (patch: Partial<{ hidden: boolean; hideNames: boolean }>) => {
    const next = { ...s, ...patch };
    setS(next);
    void api.put("/me/lingerie/privacy", patch).catch(() => setS(s));
  };
  return (
    <div className="divide-y divide-slate-100">
      <label className="flex min-h-14 items-center justify-between gap-3 text-sm font-semibold text-ink">
        {l("Masquer le rayon Lingerie", "Hide the Lingerie department")}
        <input type="checkbox" className="h-5 w-5" checked={s.hidden} onChange={(e) => set({ hidden: e.target.checked })} />
      </label>
      <label className="flex min-h-14 items-center justify-between gap-3 text-sm font-semibold text-ink">
        {l("Cacher les noms des articles Lingerie dans Activité", "Hide Lingerie article names in Activity")}
        <input type="checkbox" className="h-5 w-5" checked={s.hideNames} onChange={(e) => set({ hideNames: e.target.checked })} />
      </label>
    </div>
  );
}
