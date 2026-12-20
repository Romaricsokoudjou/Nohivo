/**
 * NOHIVO STORE catalogue: technical sheet fields by kind of device and the attributes a variant can take.
 * The order of the list is the order of the seller's form and of the product sheet.
 */

export type ProductKind = "phone" | "tablet" | "computer" | "accessory" | "fashion";

export interface SpecField {
  key: string;
  type: "text" | "number" | "choice";
  fr: string;
  en: string;
  unit?: string;
  options?: string[];
  min?: number;
  max?: number;
  /** Kinds where the field is asked, and whether it is required there. */
  in: Partial<Record<ProductKind, "required" | "optional">>;
}

export const SPEC_FIELDS: SpecField[] = [
  { key: "processor", type: "text", fr: "Processeur (puce)", en: "Processor (chip)", in: { phone: "optional", tablet: "optional", computer: "required" }, max: 80 },
  { key: "screen", type: "number", fr: "Taille d'écran", en: "Screen size", unit: "\"", in: { phone: "required", tablet: "required", computer: "optional", accessory: "optional" }, min: 0.5, max: 60 },
  { key: "display", type: "text", fr: "Type d'écran", en: "Display type", in: { phone: "optional", tablet: "optional", computer: "optional" }, max: 80 },
  { key: "network", type: "choice", fr: "Réseau mobile", en: "Mobile network", options: ["4G", "5G"], in: { phone: "required", tablet: "optional" } },
  { key: "sim", type: "choice", fr: "Carte SIM", en: "SIM", options: ["Simple SIM", "Double SIM", "eSIM", "SIM + eSIM"], in: { phone: "required" } },
  { key: "connectivity", type: "choice", fr: "Connectivité", en: "Connectivity", options: ["Wi-Fi", "Wi-Fi + Cellular", "Bluetooth", "Filaire"], in: { tablet: "required", accessory: "optional" } },
  { key: "os", type: "choice", fr: "Système d'exploitation", en: "Operating system", options: ["iOS", "iPadOS", "macOS", "Android", "Windows", "ChromeOS", "watchOS", "Wear OS", "Autre"], in: { phone: "required", tablet: "required", computer: "required", accessory: "optional" } },
  { key: "battery", type: "number", fr: "Batterie", en: "Battery", unit: "mAh", in: { phone: "optional", tablet: "optional", accessory: "optional" }, min: 50, max: 100000 },
  { key: "camera", type: "text", fr: "Appareil photo", en: "Camera", in: { phone: "optional", tablet: "optional" }, max: 120 },
  { key: "graphics", type: "text", fr: "Carte graphique", en: "Graphics", in: { computer: "optional" }, max: 80 },
  { key: "ports", type: "text", fr: "Ports", en: "Ports", in: { computer: "optional", accessory: "optional" }, max: 160 },
  { key: "compatibility", type: "text", fr: "Appareils compatibles", en: "Compatible devices", in: { accessory: "required" }, max: 200 },
  { key: "power", type: "number", fr: "Puissance", en: "Power", unit: "W", in: { accessory: "optional" }, min: 1, max: 1000 },
  { key: "weight", type: "number", fr: "Poids", en: "Weight", unit: "g", in: { phone: "optional", tablet: "optional", computer: "optional", accessory: "optional" }, min: 1, max: 50000 },
  { key: "material", type: "text", fr: "Matière", en: "Material", in: { fashion: "optional" }, max: 80 },
  { key: "year", type: "number", fr: "Année de sortie du modèle", en: "Model release year", in: { phone: "optional", tablet: "optional", computer: "optional", accessory: "optional" }, min: 2010, max: 2100 },
];

export const STORAGE_OPTIONS = ["16GB", "32GB", "64GB", "128GB", "256GB", "512GB", "1TB", "2TB", "4TB", "8TB"];
export const RAM_OPTIONS = ["2GB", "3GB", "4GB", "6GB", "8GB", "12GB", "16GB", "18GB", "24GB", "32GB", "36GB", "48GB", "64GB", "96GB", "128GB"];

export const fieldsFor = (kind: ProductKind) => SPEC_FIELDS.filter((f) => f.in[kind]);

/** Keeps only the fields of the kind and checks each value; returns the clean sheet or the key of the first bad value. */
export function cleanSpecs(kind: ProductKind, raw: Record<string, unknown>): { specs: Record<string, string | number> } | { bad: string } {
  const out: Record<string, string | number> = {};
  for (const f of fieldsFor(kind)) {
    const v = raw[f.key];
    if (v === undefined || v === null || v === "") continue;
    if (f.type === "number") {
      const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
      if (!Number.isFinite(n) || n < (f.min ?? 0) || n > (f.max ?? 1e9)) return { bad: f.key };
      out[f.key] = Math.round(n * 10) / 10;
    } else if (f.type === "choice") {
      if (typeof v !== "string" || !f.options!.includes(v)) return { bad: f.key };
      out[f.key] = v;
    } else {
      if (typeof v !== "string") return { bad: f.key };
      const s = v.trim().slice(0, f.max ?? 200);
      if (s) out[f.key] = s;
    }
  }
  return { specs: out };
}

export function missingSpecs(kind: ProductKind, specs: Record<string, unknown>) {
  return fieldsFor(kind).filter((f) => f.in[kind] === "required" && (specs[f.key] === undefined || specs[f.key] === "")).map((f) => f.key);
}

/** IMEI check (15 digits, Luhn). */
export function validImei(value: string) {
  if (!/^\d{15}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let d = Number(value[14 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}
