import { api } from "./api";
import type { ProductCard } from "./storeCatalog";

/** NOHIVO SMART SEARCH on the client: answer types, search history on this device, clicks. */

export interface ShopCriteria {
  categories?: string[];
  brand?: string;
  model?: string;
  minPrice?: number;
  maxPrice?: number;
  storage?: string;
  ram?: string;
  color?: string;
  size?: number;
  inStock?: boolean;
}

export type AlternativeCard = ProductCard & { differences: string[] };

export interface ShopSearchAnswer {
  query: string;
  corrected: string | null;
  criteria: ShopCriteria;
  features: string[];
  products: ProductCard[];
  alternatives: AlternativeCard[];
  more: boolean;
  logId: string | null;
}

const KEY = "nohivo.search.shop";

/** Last searches on this device only (never sent anywhere). */
export function searchHistory(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function rememberSearch(q: string) {
  const t = q.trim();
  if (t.length < 2) return;
  try {
    const list = [t, ...searchHistory().filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 8);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch { /* private mode */ }
}

export function forgetSearches() {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
}

/** Notes which result was opened after a search (to measure and improve the results). */
export function recordClick(logId: string | null, refId: string, position: number, alternative = false) {
  if (!logId) return;
  api.post("/search/click", { logId, refId, position, alternative }).catch(() => null);
}

/** Opens a result from a grid: finds which product link was pressed. */
export function clickRecorder(logId: string | null, ids: string[], alternative = false) {
  return (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a[href*='/boutique/produit/']") as HTMLAnchorElement | null;
    if (!a) return;
    const id = a.getAttribute("href")!.split("/boutique/produit/")[1]?.split(/[?#]/)[0];
    const position = ids.indexOf(id);
    if (position >= 0) recordClick(logId, id, position, alternative);
  };
}
