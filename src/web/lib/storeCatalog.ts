import { useEffect, useState } from "react";
import { api } from "./api";

/** NOHIVO STORE catalogue: shared types, metadata and labels. */

export type ProductKind = "phone" | "tablet" | "computer" | "accessory" | "fashion";
export type ProductStatus = "draft" | "pending" | "approved" | "rejected" | "hidden" | "suspended" | "archived";

export interface StoreCategory { code: string; parent: string | null; kind: ProductKind; nameFr: string; nameEn: string; photo: string | null; sortOrder: number }
export interface StoreBrand { code: string; name: string }
export interface SpecField {
  key: string; type: "text" | "number" | "choice"; fr: string; en: string; unit?: string; options?: string[]; min?: number; max?: number;
  in: Partial<Record<ProductKind, "required" | "optional">>;
}
export interface StoreMeta { categories: StoreCategory[]; brands: StoreBrand[]; specFields: SpecField[]; storageOptions: string[]; ramOptions: string[] }

export interface ProductCard {
  id: string; code: string; name: string; model: string; category: string; brandCode: string; brand: string; currency: string;
  warrantyMonths: number; publishedAt: string | null; shopName: string | null; shopSlug: string | null; shopCity: string | null;
  priceMinor: number | null; available: number; photoKey: string | null;
  basePriceMinor?: number | null; promoBp?: number; rating?: number | null; reviews?: number;
}

export interface Variant {
  id: string; color: string | null; storage: string | null; ram: string | null; size: string | null; config: string | null;
  priceMinor: number; basePriceMinor?: number; available?: number; onHand?: number; reserved?: number; lowStockThreshold?: number; active?: boolean; sku?: string | null;
}

let metaCache: Promise<StoreMeta> | null = null;

export function useStoreMeta() {
  const [meta, setMeta] = useState<StoreMeta | null>(null);
  useEffect(() => {
    metaCache ??= api.get<StoreMeta>("/store/catalog/meta").catch((e) => { metaCache = null; throw e; });
    metaCache.then(setMeta).catch(() => setMeta({ categories: [], brands: [], specFields: [], storageOptions: [], ramOptions: [] }));
  }, []);
  return meta;
}

export const catName = (c: StoreCategory | undefined, lang: string) => (c ? (lang === "en" ? c.nameEn : c.nameFr) : "");

export const PRODUCT_STATUS_LABELS: Record<ProductStatus, { fr: string; en: string; tone: string }> = {
  draft: { fr: "Brouillon", en: "Draft", tone: "bg-slate-100 text-slate-700" },
  pending: { fr: "Contrôle en cours", en: "Being checked", tone: "bg-sky-100 text-sky-800" },
  approved: { fr: "En vente", en: "On sale", tone: "bg-emerald-600 text-white" },
  rejected: { fr: "Refusé", en: "Rejected", tone: "bg-red-100 text-red-800" },
  hidden: { fr: "Masqué", en: "Hidden", tone: "bg-amber-100 text-amber-900" },
  suspended: { fr: "Suspendu", en: "Suspended", tone: "bg-red-100 text-red-800" },
  archived: { fr: "Archivé", en: "Archived", tone: "bg-slate-100 text-slate-500" },
};

/** Text of a variant: "256 Go · Titane naturel · 8 Go RAM". */
export function variantLabel(v: Variant, lang: string) {
  const unit = (s: string) => (lang === "en" ? s : s.replace("GB", " Go").replace("TB", " To"));
  return [v.storage && unit(v.storage), v.ram && `${unit(v.ram)} RAM`, v.color, v.size, v.config].filter(Boolean).join(" · ") || (lang === "en" ? "Standard" : "Standard");
}

export const storageText = (s: string, lang: string) => (lang === "en" ? s : s.replace("GB", " Go").replace("TB", " To"));
