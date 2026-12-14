import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { SlidersHorizontal, X } from "lucide-react";
import { Spinner } from "../../components/ui";
import { api, qs, toMinor } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { catName, storageText, useStoreMeta, type ProductCard } from "../../lib/storeCatalog";
import { clickRecorder, rememberSearch, type AlternativeCard, type ShopCriteria, type ShopSearchAnswer } from "../../lib/smartSearch";
import { ProductGrid, ProductTile, StoreSearchBar } from "./StoreParts";

const FILTER_KEYS = ["q", "category", "brand", "storage", "ram", "color", "size", "min", "max", "inStock", "warranty", "sort", "shop", "ignore"] as const;
/** Criteria understood from the phrase and the filter that replaces each of them. */
const CRITERIA_PARAMS: [keyof ShopCriteria, string | null][] = [
  ["categories", "category"], ["brand", "brand"], ["model", null], ["minPrice", "min"], ["maxPrice", "max"],
  ["storage", "storage"], ["ram", "ram"], ["color", "color"], ["size", "size"], ["inStock", "inStock"],
];

/** Search and category page: every filter of the specification (brand, storage, memory, colour, screen, price, stock, warranty, shop). */
export function StoreSearchPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const meta = useStoreMeta();
  const [params, setParams] = useSearchParams();
  const [products, setProducts] = useState<ProductCard[] | null>(null);
  const [smart, setSmart] = useState<ShopSearchAnswer | null>(null);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const get = (k: string) => params.get(k) ?? "";
  const key = FILTER_KEYS.map((k) => `${k}=${get(k)}`).join("&");

  // A phrase goes to NOHIVO SMART SEARCH (prices typed in FCFA); browsing a category stays on the catalogue.
  const smartQuery = (pageNo: number) => {
    const query: Record<string, string | undefined> = { lang, page: pageNo > 1 ? String(pageNo) : undefined };
    for (const k of FILTER_KEYS) query[k] = params.get(k) || undefined;
    return api.get<ShopSearchAnswer>(`/search/shop${qs(query)}`);
  };

  useEffect(() => {
    setProducts(null);
    setPage(1);
    if (get("q")) {
      rememberSearch(get("q"));
      smartQuery(1).then((r) => { setSmart(r); setProducts(r.products); setMore(r.more); }).catch(() => { setSmart(null); setProducts([]); });
      return;
    }
    setSmart(null);
    const query: Record<string, string | undefined> = {};
    for (const k of FILTER_KEYS) query[k] = params.get(k) || undefined;
    // Prices are typed in FCFA by the client; the API compares minor units.
    if (query.min) query.min = String(toMinor(Number(query.min), "XAF"));
    if (query.max) query.max = String(toMinor(Number(query.max), "XAF"));
    api.get<{ products: ProductCard[]; more: boolean }>(`/store/catalog/products${qs(query)}`)
      .then((r) => { setProducts(r.products); setMore(r.more); }).catch(() => setProducts([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, lang]);

  const loadMore = () => {
    const next = page + 1;
    if (get("q")) {
      smartQuery(next).then((r) => { setProducts((p) => [...(p ?? []), ...r.products]); setMore(r.more); setPage(next); });
      return;
    }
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
  const title = get("q") ? `« ${smart?.corrected ?? get("q")} »` : current ? catName(current, lang) : l("Tous les produits", "All products");
  const activeCount = FILTER_KEYS.filter((k) => !["q", "category", "sort", "ignore"].includes(k) && get(k)).length;

  // What was understood from the phrase, as filters the client can remove.
  const chips: { key: string; label: ReactNode; remove: () => void }[] = [];
  if (smart) {
    const c = smart.criteria;
    const label = (k: keyof ShopCriteria): string | null => {
      switch (k) {
        case "categories": return c.categories?.length ? c.categories.slice(0, 3).map((code) => { const cat = cats.find((x) => x.code === code); return cat ? catName(cat, lang) : code; }).join(" · ") : null;
        case "brand": return c.brand ? (meta?.brands.find((b) => b.code === c.brand)?.name ?? c.brand) : null;
        case "model": return c.model ? c.model.split(" ").map((w) => ({ iphone: "iPhone", ipad: "iPad", macbook: "MacBook" } as Record<string, string>)[w] ?? (/^[a-z]\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(" ") : null;
        case "minPrice": return c.minPrice ? `≥ ${c.minPrice.toLocaleString("fr-FR")} FCFA` : null;
        case "maxPrice": return c.maxPrice ? `≤ ${c.maxPrice.toLocaleString("fr-FR")} FCFA` : null;
        case "storage": return c.storage ? storageText(c.storage, lang) : null;
        case "ram": return c.ram ? `${storageText(c.ram, lang)} RAM` : null;
        case "color": return c.color ? c.color.charAt(0).toUpperCase() + c.color.slice(1) : null;
        case "size": return c.size ? `${String(c.size).replace(".", ",")} ${l("pouces", "inches")}` : null;
        case "inStock": return c.inStock ? l("Disponible", "Available") : null;
        default: return null;
      }
    };
    for (const [k, param] of CRITERIA_PARAMS) {
      const text = label(k);
      if (!text) continue;
      chips.push({
        key: k, label: text,
        remove: () => {
          const next = new URLSearchParams(params);
          if (param && next.get(param)) next.delete(param);
          else next.set("ignore", [...(next.get("ignore") ?? "").split(",").filter(Boolean), k].join(","));
          setParams(next, { replace: true });
        },
      });
    }
  }
  const alternatives: AlternativeCard[] = smart?.alternatives ?? [];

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
      {chips.length > 0 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
          {chips.map((chip) => (
            <button key={chip.key} onClick={chip.remove} className="flex shrink-0 items-center gap-1 rounded-full border border-gold-300 bg-gold-50 px-3 py-1.5 text-sm font-semibold text-ink"
              aria-label={`${l("Retirer", "Remove")} ${typeof chip.label === "string" ? chip.label : ""}`}>
              {chip.label}<X className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      {!get("q") && subs.length > 0 && (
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
            <div onClickCapture={clickRecorder(smart?.logId ?? null, products.map((p) => p.id))}>
              <ProductGrid products={products} empty={alternatives.length ? null : <p className="card p-8 text-center text-slate-600">{l("Aucun produit ne correspond.", "No matching product.")}</p>} />
            </div>
          )}
          {more && <button className="btn-outline w-full" onClick={loadMore}>{l("Voir plus", "See more")}</button>}
          {alternatives.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-bold text-ink">{products?.length ? l("Proches de votre recherche", "Close to your search") : l("Pas trouvé exactement. Proches :", "Not found exactly. Close:")}</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" onClickCapture={clickRecorder(smart?.logId ?? null, alternatives.map((p) => p.id), true)}>
                {alternatives.map((p) => (
                  <div key={p.id} className="flex flex-col gap-1">
                    <ProductTile p={p} />
                    <p className="px-1 text-xs text-slate-500">{p.differences.join(" · ")}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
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
