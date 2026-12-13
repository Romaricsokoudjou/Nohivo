import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { SlidersHorizontal, X } from "lucide-react";
import { Spinner } from "../../components/ui";
import { api, qs, toMinor } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { catName, storageText, useStoreMeta, type ProductCard } from "../../lib/storeCatalog";
import { ProductGrid, StoreSearchBar } from "./StoreParts";

const FILTER_KEYS = ["q", "category", "brand", "storage", "ram", "color", "size", "min", "max", "inStock", "warranty", "sort", "shop"] as const;

/** Search and category page: every filter of the specification (brand, storage, memory, colour, screen, price, stock, warranty, shop). */
export function StoreSearchPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const meta = useStoreMeta();
  const [params, setParams] = useSearchParams();
  const [products, setProducts] = useState<ProductCard[] | null>(null);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const get = (k: string) => params.get(k) ?? "";
  const key = FILTER_KEYS.map((k) => `${k}=${get(k)}`).join("&");

  useEffect(() => {
    setProducts(null);
    setPage(1);
    const query: Record<string, string | undefined> = {};
    for (const k of FILTER_KEYS) query[k] = params.get(k) || undefined;
    // Prices are typed in FCFA by the client; the API compares minor units.
    if (query.min) query.min = String(toMinor(Number(query.min), "XAF"));
    if (query.max) query.max = String(toMinor(Number(query.max), "XAF"));
    api.get<{ products: ProductCard[]; more: boolean }>(`/store/catalog/products${qs(query)}`)
      .then((r) => { setProducts(r.products); setMore(r.more); }).catch(() => setProducts([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const loadMore = () => {
    const next = page + 1;
    const query: Record<string, string | undefined> = { page: String(next) };
    for (const k of FILTER_KEYS) query[k] = params.get(k) || undefined;
    if (query.min) query.min = String(toMinor(Number(query.min), "XAF"));
    if (query.max) query.max = String(toMinor(Number(query.max), "XAF"));
    api.get<{ products: ProductCard[]; more: boolean }>(`/store/catalog/products${qs(query)}`).then((r) => {
      setProducts((p) => [...(p ?? []), ...r.products]);
      setMore(r.more);
      setPage(next);
    });
  };

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };
  const cats = meta?.categories ?? [];
  const current = cats.find((c) => c.code === get("category"));
  const main = current?.parent ? cats.find((c) => c.code === current.parent) : current;
  const subs = main ? cats.filter((c) => c.parent === main.code) : [];
  const title = current ? catName(current, lang) : get("q") ? `« ${get("q")} »` : l("Tous les produits", "All products");
  const activeCount = FILTER_KEYS.filter((k) => !["q", "category", "sort"].includes(k) && get(k)).length;

  const filters = (
    <div className="space-y-4 text-sm">
      <label className="block"><span className="label">{l("Catégorie", "Category")}</span>
        <select className="input" value={get("category")} onChange={(e) => set("category", e.target.value)}>
          <option value="">{l("Toutes", "All")}</option>
          {cats.filter((c) => !c.parent).map((c) => <option key={c.code} value={c.code}>{catName(c, lang)}</option>)}
        </select>
      </label>
      <label className="block"><span className="label">{l("Marque", "Brand")}</span>
        <select className="input" value={get("brand")} onChange={(e) => set("brand", e.target.value)}>
          <option value="">{l("Toutes", "All")}</option>
          {(meta?.brands ?? []).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block"><span className="label">{l("Stockage", "Storage")}</span>
          <select className="input" value={get("storage")} onChange={(e) => set("storage", e.target.value)}>
            <option value="">—</option>
            {(meta?.storageOptions ?? []).map((s) => <option key={s} value={s}>{storageText(s, lang)}</option>)}
          </select>
        </label>
        <label className="block"><span className="label">RAM</span>
          <select className="input" value={get("ram")} onChange={(e) => set("ram", e.target.value)}>
            <option value="">—</option>
            {(meta?.ramOptions ?? []).map((s) => <option key={s} value={s}>{storageText(s, lang)}</option>)}
          </select>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block"><span className="label">{l("Couleur", "Colour")}</span>
          <input className="input" value={get("color")} onChange={(e) => set("color", e.target.value)} maxLength={40} />
        </label>
        <label className="block"><span className="label">{l("Écran (pouces)", "Screen (inches)")}</span>
          <input className="input" inputMode="decimal" value={get("size")} onChange={(e) => set("size", e.target.value.replace(",", "."))} />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block"><span className="label">{l("Prix min. (FCFA)", "Min price (FCFA)")}</span>
          <input className="input" inputMode="numeric" value={get("min")} onChange={(e) => set("min", e.target.value.replace(/\D/g, ""))} />
        </label>
        <label className="block"><span className="label">{l("Prix max. (FCFA)", "Max price (FCFA)")}</span>
          <input className="input" inputMode="numeric" value={get("max")} onChange={(e) => set("max", e.target.value.replace(/\D/g, ""))} />
        </label>
      </div>
      <label className="block"><span className="label">{l("Garantie", "Warranty")}</span>
        <select className="input" value={get("warranty")} onChange={(e) => set("warranty", e.target.value)}>
          <option value="">{l("12 mois et plus", "12 months or more")}</option>
          <option value="24">{l("24 mois et plus", "24 months or more")}</option>
          <option value="36">{l("36 mois et plus", "36 months or more")}</option>
        </select>
      </label>
      <label className="flex items-center gap-2 font-semibold text-ink">
        <input type="checkbox" checked={get("inStock") === "1"} onChange={(e) => set("inStock", e.target.checked ? "1" : "")} />
        {l("Disponible maintenant", "Available now")}
      </label>
      {activeCount > 0 && (
        <button className="btn-outline w-full" onClick={() => setParams(new URLSearchParams(get("q") ? { q: get("q") } : get("category") ? { category: get("category") } : {}))}>
          {l("Effacer les filtres", "Clear filters")}
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <StoreSearchBar initial={get("q")} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-ink">{title}</h1>
        <div className="flex items-center gap-2">
          <select className="input py-1.5 text-sm" value={get("sort")} onChange={(e) => set("sort", e.target.value)} aria-label={l("Trier", "Sort")}>
            <option value="">{l("Nouveautés", "Newest")}</option>
            <option value="popular">{l("Populaires", "Popular")}</option>
            <option value="price_asc">{l("Prix croissant", "Price: low to high")}</option>
            <option value="price_desc">{l("Prix décroissant", "Price: high to low")}</option>
          </select>
          <button className="btn-outline px-3 py-1.5 lg:hidden" onClick={() => setShowFilters(true)} aria-label={l("Filtres", "Filters")}>
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />{activeCount > 0 && <span className="text-xs font-bold">{activeCount}</span>}
          </button>
        </div>
      </div>
      {subs.length > 0 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
          <button onClick={() => set("category", main!.code)} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold ${current?.code === main!.code ? "border-ink bg-ink text-white" : "border-slate-200 bg-white"}`}>
            {l("Tout", "All")}
          </button>
          {subs.map((s) => (
            <button key={s.code} onClick={() => set("category", s.code)} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold ${current?.code === s.code ? "border-ink bg-ink text-white" : "border-slate-200 bg-white"}`}>
              {catName(s, lang)}
            </button>
          ))}
        </div>
      )}
      <div className="lg:grid lg:grid-cols-[16rem_1fr] lg:gap-6">
        <aside className="hidden lg:block"><div className="card sticky top-20 p-4">{filters}</div></aside>
        <div className="space-y-4">
          {!products ? <Spinner /> : (
            <ProductGrid products={products} empty={<p className="card p-8 text-center text-slate-600">{l("Aucun produit ne correspond.", "No matching product.")}</p>} />
          )}
          {more && <button className="btn-outline w-full" onClick={loadMore}>{l("Voir plus", "See more")}</button>}
        </div>
      </div>
      {showFilters && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <button className="absolute inset-0 bg-black/40" onClick={() => setShowFilters(false)} aria-label={l("Fermer", "Close")} />
          <div className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-white p-5" style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}>
            <div className="mb-3 flex items-center justify-between">
              <p className="font-display text-lg font-bold">{l("Filtres", "Filters")}</p>
              <button onClick={() => setShowFilters(false)} aria-label={l("Fermer", "Close")}><X className="h-5 w-5" aria-hidden="true" /></button>
            </div>
            {filters}
            <button className="btn-primary mt-4 w-full" onClick={() => setShowFilters(false)}>{l("Voir les produits", "See products")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
