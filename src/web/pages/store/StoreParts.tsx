import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Camera, History, Loader2, Search, ShieldCheck, Smartphone, Star, TrendingUp } from "lucide-react";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import type { ProductCard } from "../../lib/storeCatalog";
import { forgetSearches, photoToDataUri, rememberSearch, searchHistory, setPendingPhoto } from "../../lib/smartSearch";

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

interface Suggest {
  products: { id: string; name: string; brand: string }[];
  brands: { code: string; name: string }[];
  categories: { code: string; name: string }[];
  searches?: string[];
}

/** Search field: suggestions as the client types (tolerant of mistakes), recent and popular searches when empty. */
export function StoreSearchBar({ initial = "", autoFocus = false }: { initial?: string; autoFocus?: boolean }) {
  const { lang } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState(initial);
  const [s, setS] = useState<Suggest | null>(null);
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<string[]>(() => searchHistory());
  const [popular, setPopular] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [photoError, setPhotoError] = useState("");
  useEffect(() => setQ(initial), [initial]);
  // NOHIVO SMART SEARCH: a photo taken or picked on the phone, shrunk here, read on the results page.
  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError("");
    setReading(true);
    try {
      setPendingPhoto(await photoToDataUri(file));
      setOpen(false);
      navigate(`/boutique/recherche?photo=1&t=${Date.now()}`);
    } catch {
      setPhotoError(lang === "en" ? "This photo cannot be opened. Try another one." : "Cette photo ne s'ouvre pas. Essayez-en une autre.");
    } finally {
      setReading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };
  useEffect(() => {
    if (q.trim().length < 2) return setS(null);
    const t = setTimeout(() => api.get<Suggest>(`/search/shop/suggest?q=${encodeURIComponent(q.trim())}&lang=${lang}`).then(setS).catch(() => setS(null)), 200);
    return () => clearTimeout(t);
  }, [q, lang]);
  useEffect(() => {
    if (!open || popular.length) return;
    api.get<{ searches: string[] }>("/search/shop/popular").then((r) => setPopular(r.searches)).catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const search = (text: string) => {
    const t = text.trim();
    setOpen(false);
    if (!t) return;
    rememberSearch(t);
    setHistory(searchHistory());
    navigate(`/boutique/recherche?q=${encodeURIComponent(t)}`);
  };
  const submit = (e: FormEvent) => { e.preventDefault(); search(q); };
  const go = (to: string) => { setOpen(false); navigate(to); };
  const typing = q.trim().length >= 2;
  const has = typing ? s && (s.products.length || s.brands.length || s.categories.length || s.searches?.length) : history.length || popular.length;
  const row = "block w-full px-4 py-2 text-left text-sm hover:bg-ivory";
  return (
    <div ref={box} className="relative">
      <form onSubmit={submit} role="search">
        <label className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2.5 shadow-sm focus-within:ring-4 focus-within:ring-gold-200">
          <Search className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} autoFocus={autoFocus}
            className="w-full bg-transparent text-ink outline-none placeholder:text-slate-400" type="search" enterKeyHint="search"
            placeholder={lang === "en" ? "iPhone 16, MacBook Air, AirPods…" : "iPhone 16, MacBook Air, AirPods…"} aria-label={lang === "en" ? "Search" : "Rechercher"} />
          <button type="button" onClick={() => fileInput.current?.click()} disabled={reading}
            className="-mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-brand-700 hover:bg-ivory"
            aria-label={lang === "en" ? "Search with a photo" : "Chercher avec une photo"} title={lang === "en" ? "Search with a photo" : "Chercher avec une photo"}>
            {reading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Camera className="h-5 w-5" aria-hidden="true" />}
          </button>
          <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0])} />
        </label>
      </form>
      {photoError && <p className="mt-1 px-4 text-sm text-red-700" role="alert">{photoError}</p>}
      {open && has ? (
        <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-[70vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-lg">
          {typing ? (
            <>
              {s!.searches?.map((t) => (
                <button key={`s-${t}`} className={`${row} flex items-center gap-2`} onClick={() => search(t)}>
                  <Search className="h-4 w-4 text-slate-400" aria-hidden="true" /><span className="text-ink">{t}</span>
                </button>
              ))}
              {s!.products.map((p) => (
                <button key={p.id} className={row} onClick={() => go(`/boutique/produit/${p.id}`)}>
                  <span className="font-semibold text-ink">{p.name}</span> <span className="text-slate-500">{p.brand}</span>
                </button>
              ))}
              {s!.brands.map((b) => <button key={b.code} className={row} onClick={() => go(`/boutique/recherche?brand=${b.code}`)}>{b.name}</button>)}
              {s!.categories.map((cat) => (
                <button key={cat.code} className={`${row} text-brand-700`} onClick={() => go(`/boutique/recherche?category=${cat.code}`)}>{cat.name}</button>
              ))}
            </>
          ) : (
            <>
              {history.length > 0 && (
                <div className="flex items-center justify-between px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <span>{lang === "en" ? "Recent" : "Récentes"}</span>
                  <button className="font-semibold normal-case text-brand-700" onClick={() => { forgetSearches(); setHistory([]); }}>{lang === "en" ? "Clear" : "Effacer"}</button>
                </div>
              )}
              {history.map((t) => (
                <button key={`h-${t}`} className={`${row} flex items-center gap-2`} onClick={() => search(t)}>
                  <History className="h-4 w-4 text-slate-400" aria-hidden="true" /><span className="text-ink">{t}</span>
                </button>
              ))}
              {popular.length > 0 && <p className="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">{lang === "en" ? "Popular" : "Populaires"}</p>}
              {popular.length > 0 && (
                <div className="flex flex-wrap gap-2 px-4 pb-3 pt-2">
                  {popular.map((t) => (
                    <button key={`p-${t}`} className="flex items-center gap-1 rounded-full border border-slate-200 px-3 py-1 text-sm text-ink hover:bg-ivory" onClick={() => search(t)}>
                      <TrendingUp className="h-3.5 w-3.5 text-gold-600" aria-hidden="true" />{t}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
