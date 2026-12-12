import { useEffect, useState } from "react";
import { api } from "./api";
import { localeOf, pick } from "./lang";

export type ShopCategory = "phone" | "tablet" | "computer" | "accessory";
export type PhotoKind = "front" | "back" | "box" | "side" | "detail";
export type PaymentMethod = "cash" | "mobile_money" | "card" | "bank_transfer";
type Option = { value: string; fr: string; en: string };

export interface SpecField {
  key: string;
  kind: "text" | "number" | "choice";
  fr: string;
  en: string;
  options?: Option[];
  in: Partial<Record<ShopCategory, "required" | "optional">>;
  min?: number;
  max?: number;
}

export interface ShopMeta {
  brands: { code: string; name: string }[];
  categories: ShopCategory[];
  fields: SpecField[];
  photoKinds: PhotoKind[];
  requiredPhotos: PhotoKind[];
  minWhiteScore: number;
  minPhotoSide: number;
  maxPhotos: number;
  paymentMethods: PaymentMethod[];
  minWarrantyMonths: number;
}

export interface ProductCard {
  id: string;
  category: ShopCategory;
  brandCode: string;
  brand: string;
  model: string;
  specs: Record<string, string | number>;
  priceMinor: number;
  currency: string;
  stock: number;
  warrantyMonths: number;
  warrantyType: "manufacturer" | "seller";
  photoKey: string | null;
  sellerSlug: string;
  sellerName: string;
  sellerVerified: boolean;
  city: string;
  country: string;
  countryCode: string;
}

export interface SellerTerms {
  saleTerms: string;
  returnDays: number;
  returnPolicy: string;
  warrantyService: string;
  deliveryInfo: string | null;
  pickup: boolean;
  delivery: boolean;
  paymentMethods: PaymentMethod[];
  updatedAt: string;
}

export interface ShopOrder {
  id: string;
  status: "pending" | "accepted" | "refused" | "handed_over" | "received" | "cancelled";
  quantity: number;
  unitPriceMinor: number;
  totalMinor: number;
  currency: string;
  mode: "pickup" | "delivery";
  address: string | null;
  city: string | null;
  phone: string;
  note: string | null;
  refusalReason: string | null;
  warrantyMonths: number;
  createdAt: string;
  acceptedAt: string | null;
  handedOverAt: string | null;
  receivedAt: string | null;
  warrantyUntil: string | null;
  productId: string;
  brand: string;
  model: string;
  category: ShopCategory;
  photoKey: string | null;
  sellerName?: string;
  sellerSlug?: string;
  shopAddress?: string | null;
  shopCity?: string;
  clientName?: string;
}

let metaCache: Promise<ShopMeta> | null = null;

export function useShopMeta() {
  const [meta, setMeta] = useState<ShopMeta | null>(null);
  useEffect(() => {
    metaCache ??= api.get<ShopMeta>("/shop/meta").catch((e) => {
      metaCache = null;
      throw e;
    });
    metaCache.then(setMeta).catch(() => null);
  }, []);
  return meta;
}

const labels: Record<string, [string, string]> = {
  phone: ["Téléphones", "Phones"],
  tablet: ["Tablettes", "Tablets"],
  computer: ["Ordinateurs", "Computers"],
  accessory: ["Accessoires", "Accessories"],
  front: ["Face avant", "Front"],
  back: ["Dos", "Back"],
  box: ["Emballage d'origine", "Original box"],
  side: ["Profil", "Side"],
  detail: ["Détail", "Detail"],
  cash: ["Espèces", "Cash"],
  mobile_money: ["Mobile Money", "Mobile Money"],
  card: ["Carte bancaire", "Bank card"],
  bank_transfer: ["Virement", "Bank transfer"],
  manufacturer: ["Garantie constructeur", "Manufacturer warranty"],
  seller: ["Garantie vendeur", "Seller warranty"],
  pickup: ["Retrait en boutique", "Pickup in store"],
  delivery: ["Livraison", "Delivery"],
  pending: ["En attente du vendeur", "Waiting for the seller"],
  accepted: ["Acceptée, en préparation", "Accepted, being prepared"],
  refused: ["Refusée", "Declined"],
  handed_over: ["Appareil remis", "Device handed over"],
  received: ["Reçue, garantie active", "Received, warranty active"],
  cancelled: ["Annulée", "Cancelled"],
};

export function shopLabel(key: string, lang: string) {
  const v = labels[key];
  return v ? pick(lang, v[0], v[1]) : key;
}

export function orderColor(status: ShopOrder["status"]) {
  if (status === "received") return "bg-brand-50 text-brand-700";
  if (status === "refused" || status === "cancelled") return "bg-slate-100 text-slate-600";
  return "bg-amber-50 text-amber-800";
}

/** Value of a device field as shown to people (choice label, inches for screens). */
export function specValue(field: SpecField, value: unknown, lang: string) {
  if (value === undefined || value === null || value === "") return null;
  if (field.kind === "choice") {
    const o = field.options?.find((x) => x.value === value);
    return o ? pick(lang, o.fr, o.en) : String(value);
  }
  if (field.key === "screen") return `${String(value).replace(".", (0.5).toLocaleString(localeOf(lang))[1])}"`;
  return String(value);
}

/** Short line under a product name: storage, colour, RAM... */
export function specSummary(meta: ShopMeta | null, p: { category: ShopCategory; specs: Record<string, unknown> }, lang: string) {
  if (!meta) return "";
  const keys = ["storage", "ram", "processor", "color", "accessoryType", "compatibility"];
  return keys
    .map((k) => meta.fields.find((f) => f.key === k && f.in[p.category]))
    .filter((f): f is SpecField => !!f)
    .map((f) => specValue(f, p.specs[f.key], lang))
    .filter(Boolean)
    .slice(0, 3)
    .join(" · ");
}

export interface CheckedPhoto {
  file: File;
  whiteScore: number;
  width: number;
  height: number;
  preview: string;
}

/**
 * Checks a product photo before upload: the outer band of the picture must be white (light and
 * colourless), as on a shop catalogue. The picture is also scaled down to 1600 px and sent as JPEG
 * (transparent areas become white) so uploads stay light on mobile networks.
 */
export async function checkWhitePhoto(file: File): Promise<CheckedPhoto> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("image_unreadable"));
      i.src = url;
    });
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    const scale = Math.min(1, 1600 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    // Outer band of 6 % on each side, sampled on a grid.
    const { width: w, height: h } = canvas;
    const data = ctx.getImageData(0, 0, w, h).data;
    const band = Math.max(2, Math.round(Math.min(w, h) * 0.06));
    const stepPx = Math.max(1, Math.round(Math.min(w, h) / 200));
    let total = 0;
    let white = 0;
    for (let y = 0; y < h; y += stepPx) {
      for (let x = 0; x < w; x += stepPx) {
        if (x >= band && x < w - band && y >= band && y < h - band) continue;
        const i = (y * w + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        total++;
        if (Math.min(r, g, b) >= 225 && Math.max(r, g, b) - Math.min(r, g, b) <= 18) white++;
      }
    }
    const whiteScore = total ? Math.round((white / total) * 100) : 0;
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode_failed"))), "image/jpeg", 0.88));
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    const out = new File([blob], name, { type: "image/jpeg" });
    return { file: out, whiteScore, width, height, preview: URL.createObjectURL(out) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
