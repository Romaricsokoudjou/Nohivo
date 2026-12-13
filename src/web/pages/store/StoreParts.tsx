import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Search, ShieldCheck, Smartphone, Star } from "lucide-react";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import type { ProductCard } from "../../lib/storeCatalog";

export function ProductTile({ p }: { p: ProductCard }) {
  const { lang } = useI18n();
  const out = p.available <= 0;
  return (
    <Link to={`/boutique/produit/${p.id}`} className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:shadow-md">
      <div className="relative aspect-square bg-white">
        {p.photoKey ? <img src={fileUrl(p.photoKey)!} alt={p.name} loading="lazy" className="h-full w-full object-contain p-3" />
          : <div className="flex h-full items-center justify-center text-slate-300"><Smartphone className="h-10 w-10" aria-hidden="true" /></div>}
        {!!p.promoBp && <span className="absolute right-2 top-2 rounded-full bg-red-600 px-2 py-0.5 text-[0.7rem] font-bold text-white">−{Math.round(p.promoBp / 100)} %</span>}
        {out && <span className="absolute left-2 top-2 rounded-full bg-slate-900/80 px-2 py-0.5 text-[0.7rem] font-semibold text-white">{lang === "en" ? "Out of stock" : "Rupture"}</span>}
      </div>
      <div className="flex flex-1 flex-col gap-1 border-t border-slate-100 p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{p.brand}</p>
        <p className="line-clamp-2 text-sm font-semibold text-ink">{p.name}</p>
        {!!p.reviews && <p className="flex items-center gap-1 text-xs text-slate-600"><Star className="h-3.5 w-3.5 fill-gold-400 text-gold-400" aria-hidden="true" />{p.rating?.toString().replace(".", ",")} ({p.reviews})</p>}
        <p className="mt-auto font-display text-base font-bold text-ink">{p.priceMinor != null ? formatMoney(p.priceMinor, p.currency, lang) : ""}
          {!!p.promoBp && p.basePriceMinor != null && <span className="ml-1.5 text-xs font-normal text-slate-400 line-through">{formatMoney(p.basePriceMinor, p.currency, lang)}</span>}</p>
        <p className="flex items-center gap-1 text-[0.7rem] text-slate-500"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />{p.warrantyMonths} {lang === "en" ? "months" : "mois"} · {p.shopName}</p>
      </div>
    </Link>
  );
}

export function ProductRow({ title, products, to }: { title: string; products: ProductCard[]; to?: string }) {
  const { lang } = useI18n();
  if (!products.length) return null;
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-xl font-bold text-ink">{title}</h2>
        {to && <Link to={to} className="text-sm font-semibold text-brand-700">{lang === "en" ? "See all" : "Tout voir"}</Link>}
      </div>
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0 lg:grid-cols-6">
        {products.map((p) => <div key={p.id} className="w-40 shrink-0 snap-start sm:w-auto"><ProductTile p={p} /></div>)}
      </div>
    </section>
  );
}

export function ProductGrid({ products, empty }: { products: ProductCard[]; empty?: ReactNode }) {
  if (!products.length) return <>{empty ?? null}</>;
  return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{products.map((p) => <ProductTile key={p.id} p={p} />)}</div>;
}

interface Suggest { products: { id: string; name: string; brand: string }[]; brands: { code: string; name: string }[]; categories: { code: string; name: string }[] }

/** Search field with suggestions as the client types (products, brands, categories). */
export function StoreSearchBar({ initial = "", autoFocus = false }: { initial?: string; autoFocus?: boolean }) {
  const { lang } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState(initial);
  const [s, setS] = useState<Suggest | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setQ(initial), [initial]);
  useEffect(() => {
    if (q.trim().length < 2) return setS(null);
    const t = setTimeout(() => api.get<Suggest>(`/store/catalog/suggest?q=${encodeURIComponent(q.trim())}&lang=${lang}`).then(setS).catch(() => setS(null)), 200);
    return () => clearTimeout(t);
  }, [q, lang]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setOpen(false);
    navigate(`/boutique/recherche?q=${encodeURIComponent(q.trim())}`);
  };
  const go = (to: string) => { setOpen(false); navigate(to); };
  const has = s && (s.products.length || s.brands.length || s.categories.length);
  return (
    <div ref={box} className="relative">
      <form onSubmit={submit} role="search">
        <label className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2.5 shadow-sm focus-within:ring-4 focus-within:ring-gold-200">
          <Search className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} autoFocus={autoFocus}
            className="w-full bg-transparent text-ink outline-none placeholder:text-slate-400" type="search"
            placeholder={lang === "en" ? "iPhone 16, MacBook Air, AirPods…" : "iPhone 16, MacBook Air, AirPods…"} aria-label={lang === "en" ? "Search" : "Rechercher"} />
        </label>
      </form>
      {open && has ? (
        <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg">
          {s!.products.map((p) => (
            <button key={p.id} className="block w-full px-4 py-2 text-left text-sm hover:bg-ivory" onClick={() => go(`/boutique/produit/${p.id}`)}>
              <span className="font-semibold text-ink">{p.name}</span> <span className="text-slate-500">{p.brand}</span>
            </button>
          ))}
          {s!.brands.map((b) => (
            <button key={b.code} className="block w-full px-4 py-2 text-left text-sm hover:bg-ivory" onClick={() => go(`/boutique/recherche?brand=${b.code}`)}>{b.name}</button>
          ))}
          {s!.categories.map((cat) => (
            <button key={cat.code} className="block w-full px-4 py-2 text-left text-sm text-brand-700 hover:bg-ivory" onClick={() => go(`/boutique/recherche?category=${cat.code}`)}>{cat.name}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
