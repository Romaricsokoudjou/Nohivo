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

/* ---------------- Search by photo ---------------- */

/** What the photo search answers: the usual shop answer, plus what was seen on the photo. */
export type PhotoSearchAnswer = ShopSearchAnswer & { photo: { product: boolean; read: string | null } };

// The photo waits here, in memory only, between the search bar and the results page. It is never written to
// the device's storage and disappears when the page is closed or another photo is taken.
let pendingPhoto: { dataUri: string; at: number } | null = null;

export function setPendingPhoto(dataUri: string) {
  pendingPhoto = { dataUri, at: Date.now() };
}

export function pendingPhotoUri(): string | null {
  return pendingPhoto && Date.now() - pendingPhoto.at < 10 * 60_000 ? pendingPhoto.dataUri : null;
}

/** Shrinks a photo to 768 px at most, as a JPEG: lighter to send, and enough to recognise a device. */
export async function photoToDataUri(file: File, max = 768): Promise<string> {
  const draw = (source: CanvasImageSource, w: number, h: number) => {
    const scale = Math.min(1, max / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no_canvas");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82);
  };
  if ("createImageBitmap" in window) {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      const uri = draw(bitmap, bitmap.width, bitmap.height);
      bitmap.close();
      return uri;
    } catch { /* older browsers: read it as an image below */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("unreadable_photo"));
      i.src = url;
    });
    return draw(img, img.naturalWidth, img.naturalHeight);
  } finally {
    URL.revokeObjectURL(url);
  }
}
