/**
 * NOHIVO SMART SEARCH — understanding of a search phrase, without the database.
 *
 * Pure functions so they can be tested: normalisation, spelling correction against the catalogue's own words,
 * rule-based extraction of criteria (prices, storage, memory, colour, screen, brand, category, model) and the
 * check of what the AI proposed. A criterion is kept only when the phrase really says it: the AI may help to
 * understand, it never adds a price, a size or a colour that the person did not write.
 */

export const STORAGE_VALUES = ["16GB", "32GB", "64GB", "128GB", "256GB", "512GB", "1TB", "2TB", "4TB", "8TB"];
export const RAM_VALUES = ["2GB", "3GB", "4GB", "6GB", "8GB", "12GB", "16GB", "18GB", "24GB", "32GB", "36GB", "48GB", "64GB", "96GB", "128GB"];

export interface ShopVocab {
  categories: { code: string; parent: string | null; fr: string; en: string }[];
  brands: { code: string; name: string }[];
  /** Local words and their meaning in the catalogue (« ordi » → « ordinateur »). */
  synonyms: { term: string; expandsTo: string }[];
  /** Words found in product names, brands and categories: the dictionary for spelling correction. */
  words: string[];
}

export interface ShopCriteria {
  /** Accepted category codes (a main category covers its sub-categories). */
  categories?: string[];
  brand?: string;
  /** Model asked for, normalised (« iphone 15 pro max »). */
  model?: string;
  /** Budget in the major unit of the catalogue currency (FCFA). */
  minPrice?: number;
  maxPrice?: number;
  storage?: string;
  ram?: string;
  /** Colour in French, normalised (« noir »). */
  color?: string;
  /** Screen size in inches. */
  size?: number;
  inStock?: boolean;
  /** Wishes that only order the results (« photo », « gaming », « autonomie »). */
  features?: string[];
  /** Remaining meaningful words. */
  keywords: string[];
}

export function normalize(text: string): string {
  return text
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\+/g, " plus ")
    .replace(/[’']/g, " ")
    .replace(/[^a-z0-9.,\s]/g, " ")
    .replace(/(\d)[.,](\d{3})\b/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** Optimal string alignment distance (Levenshtein with transpositions). */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

export const STOP = new Set(("je tu il nous vous on le la les un une des du de d l a au aux et ou en pour par avec sans sur dans qui que quoi " +
  "cherche chercher recherche cherches veux voudrais voulais besoin trouve trouver trouvez moi me mon ma mes ton ta tes son sa ses " +
  "est sont c ce cet cette ces bon bonne beau belle belles beaux tres plus bien fait font faire qu quel quelle svp stp please " +
  "i want need looking for find me a an the with of to my some any good nice which that is are " +
  "mbom massa mola gars dey wanda don ya na be").split(" "));
// Words that carry the request itself and are never corrected into something else.
const KEEP = new Set(["pro", "max", "ultra", "plus", "mini", "air", "se", "fe", "lite", "fold", "flip", "go", "gb", "to", "tb", "ram", "fcfa", "xaf", "cfa", "k"]);

const COLORS: Record<string, string[]> = {
  noir: ["noir", "noire", "noirs", "noires", "black"], blanc: ["blanc", "blanche", "blancs", "blanches", "white"], bleu: ["bleu", "bleue", "bleus", "bleues", "blue"],
  rouge: ["rouge", "rouges", "red"], vert: ["vert", "verte", "verts", "vertes", "green"], or: ["dore", "doree", "gold"], argent: ["argent", "argente", "silver"],
  gris: ["gris", "grise", "grey", "gray"], rose: ["rose", "pink"], violet: ["violet", "violette", "purple", "mauve"],
  jaune: ["jaune", "yellow"], titane: ["titane", "titanium"], orange: ["orange"],
};
export const COLOR_WORDS: Record<string, string[]> = {
  noir: ["noir", "black"], blanc: ["blanc", "white"], bleu: ["bleu", "blue"], rouge: ["rouge", "red"], vert: ["vert", "green"],
  or: ["or", "gold", "dore"], argent: ["argent", "silver"], gris: ["gris", "grey", "gray", "graphite"], rose: ["rose", "pink"],
  violet: ["violet", "purple"], jaune: ["jaune", "yellow"], titane: ["titane", "titanium"], orange: ["orange"],
};

/** Words of everyday language that point to catalogue categories. */
const CATEGORY_WORDS: [string, string[]][] = [
  ["ordinateur portable", ["laptops", "macbook"]], ["ordinateur de bureau", ["desktops"]], ["pc de bureau", ["desktops"]],
  ["telephone", ["iphone", "samsung", "smartphones"]], ["ordinateur", ["laptops", "macbook", "desktops"]],
  ["tablette", ["ipad", "samsung-tablets", "tablets"]], ["ecouteurs", ["earbuds"]], ["airpods", ["earbuds"]],
  ["casque audio", ["headphones"]], ["enceinte", ["speakers"]], ["montre connectee", ["watches"]], ["apple watch", ["watches-apple"]],
  ["chargeur", ["chargers"]], ["cable", ["cables"]], ["coque", ["cases"]], ["verre trempe", ["screen-protectors"]],
  ["protection ecran", ["screen-protectors"]], ["batterie externe", ["power-banks"]], ["clavier", ["keyboards-mice"]],
  ["souris", ["keyboards-mice"]], ["sacoche", ["bags"]], ["disque dur", ["drives"]], ["cle usb", ["usb-cards"]],
  ["carte memoire", ["usb-cards"]], ["imprimante", ["printers"]], ["iphone", ["iphone"]], ["macbook", ["macbook"]],
  ["ipad", ["ipad"]], ["imac", ["desktops-aio"]], ["mac mini", ["desktops-mini"]],
];
const BRAND_HINTS: [string, string][] = [["iphone", "apple"], ["ipad", "apple"], ["macbook", "apple"], ["airpods", "apple"], ["imac", "apple"], ["galaxy", "samsung"], ["pixel", "google"], ["redmi", "xiaomi"]];

const FEATURES: [RegExp, string][] = [
  [/\b(photos?|camera|cameras|selfie|appareil photo)\b/, "photo"], [/\b(batterie|autonomie|battery)\b/, "autonomie"],
  [/\b(puissant|puissante|rapide|performant|performante|powerful|fast)\b/, "performance"], [/\b(gaming|gamer|jeux|jeu|games?)\b/, "gaming"],
  [/\b(travail|travailler|bureautique|bureau|work|office|etudes?|etudiant)\b/, "travail"], [/\b(leger|legere|fin|fine|light|thin)\b/, "leger"],
  [/\b(pas (trop )?chere?s?|moins chere?s?|bon marche|cheap|petit prix|abordable|economique)\b/, "prix bas"],
];

const SERIES = /^(iphone|ipad|galaxy|macbook|pixel|redmi|note|airpods|watch|tab|spark|camon|hot|zero|nova|reno|s\d+|a\d+|z)$/;
const QUALIFIER = /^(\d{1,4}[a-z]?|[a-z]\d{1,3}[a-z]?|pro|max|ultra|plus|mini|air|se|fe|lite|fold\d*|flip\d*|e|s|xl|neo|edge)$/;
export const MODEL_QUALIFIERS = new Set(["pro", "max", "ultra", "plus", "mini", "air", "se", "fe", "lite", "e", "s", "xl", "neo", "edge"]);

/** « 300k », « 300 000 », « 1,5 million », « 2m » → number. */
function amount(num: string, unit: string | undefined): number | undefined {
  const n = Number(num.replace(/\s/g, "").replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const u = (unit ?? "").trim();
  if (/^(k|mille|mil)$/.test(u)) return Math.round(n * 1000);
  if (/^(m|million|millions)$/.test(u)) return Math.round(n * 1_000_000);
  return Math.round(n);
}

const NUM = String.raw`(\d+(?:[.,]\d+)?(?: \d{3})*)\s?(k|mille|mil|m|million|millions)?\s?(?:f|fcfa|cfa|xaf|frs?|francs?)?\b`;

export function extractPrices(q: string): { minPrice?: number; maxPrice?: number; rest: string } {
  let rest = q;
  let minPrice: number | undefined;
  let maxPrice: number | undefined;
  const between = new RegExp(String.raw`\b(?:entre|between|de)\s${NUM}\s(?:et|and|a)\s${NUM}`).exec(rest);
  if (between) {
    minPrice = amount(between[1], between[2]);
    maxPrice = amount(between[3], between[4]);
    rest = rest.replace(between[0], " ");
  }
  const max = new RegExp(String.raw`\b(?:moins de|max(?:imum)?|pas plus de|en dessous de|au plus|budget(?: de)?|jusqu a|under|below|less than|up to|a)\s${NUM}`).exec(rest);
  if (max && maxPrice === undefined) {
    // « à 300k » is a budget only when followed by a currency or a thousands unit.
    if (!/^a\s/.test(max[0]) || /(k|mille|m|million|f|fcfa|cfa|xaf|fr)/.test(max[0].slice(2))) {
      maxPrice = amount(max[1], max[2]);
      rest = rest.replace(max[0], " ");
    }
  }
  const min = new RegExp(String.raw`\b(?:plus de|au moins|min(?:imum)?|a partir de|above|over|from|more than)\s${NUM}`).exec(rest);
  if (min && minPrice === undefined) {
    minPrice = amount(min[1], min[2]);
    rest = rest.replace(min[0], " ");
  }
  // A bare amount with a currency is a budget.
  if (maxPrice === undefined && minPrice === undefined) {
    const bare = /\b(\d+(?:[.,]\d+)?(?: \d{3})*)\s?(k|mille|m|million|millions)?\s?(?:f|fcfa|cfa|xaf|frs?|francs?)\b|\b(\d+(?:[.,]\d+)?)\s?(k|mille|million|millions)\b/.exec(rest);
    if (bare) {
      maxPrice = bare[1] ? amount(bare[1], bare[2]) : amount(bare[3], bare[4]);
      rest = rest.replace(bare[0], " ");
    }
  }
  // An amount below 1 000 is not a price in FCFA (it is a model number, a size…).
  if (maxPrice !== undefined && maxPrice < 1000) maxPrice = undefined;
  if (minPrice !== undefined && minPrice < 1000) minPrice = undefined;
  return { minPrice, maxPrice, rest };
}

function memorySize(n: string, unit: string): string {
  return /^(to|tb|t)$/.test(unit) ? `${Number(n)}TB` : `${Number(n)}GB`;
}

/** Spellings heard often that the distance alone does not catch. */
const SOUNDS_LIKE: Record<string, string> = {
  ifone: "iphone", aifone: "iphone", aiphone: "iphone", ayfone: "iphone", iphon: "iphone", ifon: "iphone",
  ipade: "ipad", aipad: "ipad", macbouk: "macbook", makbook: "macbook", samsong: "samsung", sansung: "samsung",
  techno: "tecno", infinics: "infinix", ordinateure: "ordinateur",
};

/** Spelling correction of each word against the catalogue's own words. Returns the corrected phrase. */
export function correctSpelling(q: string, vocab: ShopVocab): string {
  const dict = new Set(vocab.words);
  for (const s of vocab.synonyms) for (const w of s.term.split(" ")) dict.add(w);
  for (const [phrase] of CATEGORY_WORDS) for (const w of phrase.split(" ")) dict.add(w);
  for (const list of Object.values(COLORS)) for (const w of list) dict.add(w);
  const words = [...dict].filter((w) => w.length >= 3);
  return q.split(" ").map((t) => {
    if (SOUNDS_LIKE[t]) return SOUNDS_LIKE[t];
    if (t.length < 4 || /\d/.test(t) || dict.has(t) || STOP.has(t) || KEEP.has(t) || FEATURES.some(([re]) => re.test(t))) return t;
    if (t.includes("f") && dict.has(t.replace(/f/g, "ph"))) return t.replace(/f/g, "ph");
    const limit = t.length >= 7 ? 2 : 1;
    let best: string | null = null;
    let bestD = limit + 1;
    for (const w of words) {
      if (Math.abs(w.length - t.length) > limit) continue;
      const dist = editDistance(t, w);
      if (dist < bestD || (dist === bestD && best !== null && w.length === t.length && best.length !== t.length)) { best = w; bestD = dist; }
    }
    return best && bestD <= limit ? best : t;
  }).join(" ");
}

/** Rule-based understanding: works without the AI and decides when the AI is worth asking. */
export function parseShopRules(raw: string, vocab: ShopVocab): { criteria: ShopCriteria; corrected: string | null } {
  const base = normalize(raw);
  const correctedText = correctSpelling(base, vocab);
  // « Vous cherchiez » is shown only when a catalogue word was fixed (a brand, a product), not a plural.
  const catalogue = new Set([...vocab.words, ...vocab.brands.map((b) => normalize(b.name))]);
  const a = base.split(" "), b = correctedText.split(" ");
  const meaningful = a.some((w, i) => w !== b[i] && catalogue.has(b[i]));
  const corrected = correctedText !== base && meaningful ? correctedText : null;
  let q = ` ${correctedText} `;

  // « portable » alone is a phone; after « ordi », « pc » or « ordinateur » it is a laptop.
  q = q.replace(/ (ordi|ordinateur|pc|laptop) portable /g, " ordinateur portable ").replace(/(?<!ordinateur) portable /g, " telephone ");
  // Local words become catalogue words (« ordi » → « ordinateur »). Longest first.
  const syn = [...vocab.synonyms].sort((a, b) => b.term.length - a.term.length);
  for (const s of syn) {
    const re = new RegExp(`(?<= )${s.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?= )`, "g");
    if (re.test(q) && !q.includes(` ${s.expandsTo} `)) q = q.replace(re, `${s.term} ${s.expandsTo}`);
  }

  const criteria: ShopCriteria = { keywords: [] };
  const prices = extractPrices(q.trim());
  q = ` ${prices.rest} `;
  if (prices.minPrice !== undefined) criteria.minPrice = prices.minPrice;
  if (prices.maxPrice !== undefined) criteria.maxPrice = prices.maxPrice;

  const ram = /\b(?:ram\s(\d{1,3})\s?(go|gb|g)|(\d{1,3})\s?(go|gb|g)\s(?:de\s)?ram)\b/.exec(q);
  if (ram) {
    const v = memorySize(ram[1] ?? ram[3], ram[2] ?? ram[4]);
    if (RAM_VALUES.includes(v)) criteria.ram = v;
    q = q.replace(ram[0], " ");
  }
  const storage = /\b(\d{1,4})\s?(go|gb|to|tb)\b/.exec(q);
  if (storage) {
    const v = memorySize(storage[1], storage[2]);
    if (STORAGE_VALUES.includes(v)) criteria.storage = v;
    q = q.replace(storage[0], " ");
  }
  const size = /\b(\d{1,2}(?:[.,]\d)?)\s?(?:pouces|pouce|inch|inches|po)\b/.exec(q);
  if (size) {
    criteria.size = Number(size[1].replace(",", "."));
    q = q.replace(size[0], " ");
  }
  for (const [canon, list] of Object.entries(COLORS)) {
    const hit = list.find((w) => q.includes(` ${w} `));
    if (hit) { criteria.color = canon; q = q.replace(` ${hit} `, " "); break; }
  }
  if (/\b(disponible|en stock|dispo|available|in stock)\b/.test(q)) {
    criteria.inStock = true;
    q = q.replace(/\b(disponible|en stock|dispo|available|in stock)\b/, " ");
  }
  const features = FEATURES.filter(([re]) => re.test(q)).map(([, f]) => f);
  if (features.length) criteria.features = features;

  // Brand: catalogue names, then the series that belong to one brand.
  const brands = vocab.brands.filter((b) => b.code !== "other");
  const brand = brands.find((b) => q.includes(` ${normalize(b.name)} `) || q.includes(` ${b.code} `))
    ?? brands.find((b) => BRAND_HINTS.some(([w, code]) => code === b.code && q.includes(` ${w} `)));
  if (brand) criteria.brand = brand.code;

  // Category: everyday words first, then the catalogue's own category names.
  const cats = new Set<string>();
  for (const [phrase, codes] of CATEGORY_WORDS) if (q.includes(` ${phrase} `)) { codes.forEach((c) => cats.add(c)); }
  for (const c of vocab.categories) {
    for (const name of [normalize(c.fr), normalize(c.en)]) if (name.length > 3 && q.includes(` ${name} `)) cats.add(c.code);
  }
  // « ordinateur portable » is more precise than « ordinateur ».
  if (cats.has("laptops") && q.includes(" ordinateur portable ")) cats.delete("desktops");
  // « coque iphone », « chargeur samsung »: the accessory is what is wanted, the device only says which one.
  const ACCESSORIES = ["cases", "chargers", "cables", "screen-protectors", "power-banks", "earbuds", "headphones", "bags", "keyboards-mice"];
  const DEVICES = ["iphone", "samsung", "smartphones", "ipad", "samsung-tablets", "tablets", "macbook", "laptops", "desktops"];
  if ([...cats].some((c) => ACCESSORIES.includes(c))) for (const d of DEVICES) cats.delete(d);
  const known = new Set(vocab.categories.map((c) => c.code));
  const list = [...cats].filter((c) => known.has(c));
  if (list.length) criteria.categories = list;

  // Model: a series word followed by numbers or qualifiers (« iphone 15 pro max », « galaxy s24 ultra », « a15 »).
  // Read on the phrase as written (after correction), before local words were added between its words.
  const tokens = q.trim().split(" ").filter(Boolean);
  const written = correctedText.replace(/\bpromax\b/g, "pro max").split(" ").filter(Boolean);
  for (let i = 0; i < written.length; i++) {
    if (!SERIES.test(written[i])) continue;
    const parts = [written[i]];
    let j = i + 1;
    while (j < written.length && QUALIFIER.test(written[j]) && !/^\d+(go|gb|to|tb|g)$/.test(written[j]) && parts.length < 5) {
      // A second number after the model is its storage (« s26 ultra 512 »), not part of its name.
      if (/^\d+$/.test(written[j]) && parts.some((p) => /\d/.test(p))) {
        if (!criteria.storage && STORAGE_VALUES.includes(`${written[j]}GB`) && Number(written[j]) >= 64) criteria.storage = `${written[j]}GB`;
        break;
      }
      parts.push(written[j++]);
    }
    const hasNumber = parts.some((p) => /\d/.test(p));
    // A product line with a qualifier is a model too (« macbook air », « iphone pro max »).
    const line = /^(iphone|ipad|macbook|galaxy)$/.test(parts[0]) && parts.slice(1).some((p) => MODEL_QUALIFIERS.has(p) && p.length > 1);
    if ((hasNumber && (parts.length > 1 || /\d/.test(parts[0]))) || line) { criteria.model = parts.join(" "); break; }
  }

  const brandWords = new Set(brands.flatMap((b) => [normalize(b.name), b.code]));
  criteria.keywords = [...new Set(tokens.filter((t) => !STOP.has(t) && (t.length > 1 || /\d/.test(t)) && !brandWords.has(t)))].slice(0, 12);
  return { criteria, corrected };
}

/** True when the rules alone are not enough: a long phrase, or words the rules did not turn into criteria. */
export function worthAskingAi(raw: string, rules: ShopCriteria): boolean {
  const words = normalize(raw).split(" ").filter((w) => w && !STOP.has(w));
  if (words.length <= 2) return false;
  const structured = [rules.categories, rules.brand, rules.model, rules.maxPrice, rules.minPrice, rules.storage, rules.color].filter((v) => v !== undefined).length;
  return words.length >= 4 || structured === 0;
}

/** What the AI may return. Everything is checked before use. */
export interface AiShopAnswer {
  categories?: unknown; brand?: unknown; model?: unknown; minPrice?: unknown; maxPrice?: unknown; storage?: unknown;
  ram?: unknown; color?: unknown; size?: unknown; inStock?: unknown; features?: unknown; keywords?: unknown; corrected?: unknown;
}

/**
 * Merges the AI's reading into the rules' reading. The rules win on numbers (they read them literally);
 * the AI may add categories, a brand, a model and wishes. Values outside the catalogue, and numbers or
 * colours the phrase does not contain, are dropped.
 */
export function mergeAiCriteria(raw: string, rules: ShopCriteria, ai: AiShopAnswer, vocab: ShopVocab): { criteria: ShopCriteria; corrected: string | null } {
  const q = ` ${normalize(raw)} `;
  const out: ShopCriteria = { ...rules, keywords: [...rules.keywords] };
  const known = new Set(vocab.categories.map((c) => c.code));
  const hasDigit = /\d/.test(q);

  if (!out.categories && Array.isArray(ai.categories)) {
    const cats = ai.categories.filter((c): c is string => typeof c === "string" && known.has(c)).slice(0, 6);
    if (cats.length) out.categories = cats;
  }
  if (!out.brand && typeof ai.brand === "string") {
    const b = vocab.brands.find((x) => x.code === ai.brand && x.code !== "other");
    // The brand, or one of its series, must be in the phrase (or close to it after correction).
    const named = b && (q.includes(` ${normalize(b.name)}`) || BRAND_HINTS.some(([w, code]) => code === b.code && q.includes(w))
      || q.split(" ").some((t) => t.length >= 4 && editDistance(t, normalize(b.name)) <= 2));
    if (b && named) out.brand = b.code;
  }
  if (!out.model && typeof ai.model === "string" && ai.model.trim()) {
    const m = normalize(ai.model);
    // Every number of the model must be in the phrase.
    const nums = m.match(/\d+/g) ?? [];
    if (m.length <= 60 && nums.length && nums.every((n) => q.includes(n))) out.model = m;
  }
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);
  // A number is kept only when the phrase writes it, in one of its usual forms.
  const written = (n: number) => {
    const forms = [String(n)];
    if (n % 1000 === 0) forms.push(`${n / 1000}k`, `${n / 1000} k`, `${n / 1000} mille`);
    if (n % 100_000 === 0) forms.push(`${n / 1e6} million`, `${n / 1e6}m`, `${String(n / 1e6).replace(".", ",")} million`);
    return forms.some((f) => new RegExp(`(^|\\s)${f.replace(".", "\\.")}($|\\s|f|fcfa|cfa)`).test(q.trim()));
  };
  const memory = (v: unknown, list: string[]) => {
    if (typeof v !== "string") return undefined;
    const value = v.toUpperCase();
    return list.includes(value) && q.includes(value.replace(/GB|TB/, "")) ? value : undefined;
  };
  if (hasDigit) {
    const max = num(ai.maxPrice), min = num(ai.minPrice);
    if (out.maxPrice === undefined && max !== undefined && max >= 1000 && written(max)) out.maxPrice = max;
    if (out.minPrice === undefined && min !== undefined && min >= 1000 && written(min)) out.minPrice = min;
    if (!out.storage) out.storage = memory(ai.storage, STORAGE_VALUES);
    if (!out.ram) out.ram = memory(ai.ram, RAM_VALUES);
    if (out.size === undefined && typeof ai.size === "number" && ai.size > 3 && ai.size < 100 && q.includes(String(Math.floor(ai.size)))) out.size = ai.size;
    for (const k of ["storage", "ram"] as const) if (out[k] === undefined) delete out[k];
  }
  if (!out.color && typeof ai.color === "string") {
    const canon = normalize(ai.color);
    const entry = Object.entries(COLORS).find(([k, list]) => k === canon || list.includes(canon));
    if (entry && entry[1].some((w) => q.includes(` ${w} `))) out.color = entry[0];
  }
  if (ai.inStock === true && /\b(disponible|stock|dispo|available)\b/.test(q)) out.inStock = true;
  if (Array.isArray(ai.features)) {
    const extra = ai.features.filter((f): f is string => typeof f === "string" && f.length <= 30).map(normalize).slice(0, 5);
    if (extra.length) out.features = [...new Set([...(out.features ?? []), ...extra])];
  }
  if (Array.isArray(ai.keywords)) {
    const extra = ai.keywords.filter((k): k is string => typeof k === "string" && k.length <= 30).map(normalize).filter(Boolean).slice(0, 8);
    out.keywords = [...new Set([...out.keywords, ...extra])].slice(0, 16);
  }
  const corrected = typeof ai.corrected === "string" && ai.corrected.trim() && normalize(ai.corrected) !== normalize(raw) && ai.corrected.length <= 200
    ? ai.corrected.trim() : null;
  return { criteria: out, corrected };
}

/**
 * Pulls the JSON object out of a model's text: tolerates a sentence before it, ```json fences, comments,
 * trailing commas, and an answer cut before its last brace.
 */
export function parseJsonObject(text: string): AiShopAnswer | null {
  let t = text.replace(/```(?:json)?/gi, " ");
  const start = t.indexOf("{");
  if (start < 0) return null;
  t = t.slice(start);
  const end = t.lastIndexOf("}");
  const candidates = end > 0 ? [t.slice(0, end + 1), t] : [t];
  for (const c of candidates) {
    let body = c.replace(/\/\/[^\n"]*$/gm, "").replace(/,\s*([}\]])/g, "$1").trim();
    // Close what a cut answer left open.
    const opens = (body.match(/\[/g) ?? []).length - (body.match(/\]/g) ?? []).length;
    const braces = (body.match(/{/g) ?? []).length - (body.match(/}/g) ?? []).length;
    if (opens > 0 || braces > 0) body = body.replace(/,\s*"[^"]*"?\s*:?\s*[^,{}\[\]]*$/, "").replace(/,\s*$/, "") + "]".repeat(Math.max(0, opens)) + "}".repeat(Math.max(0, braces));
    try {
      const v = JSON.parse(body);
      if (v && typeof v === "object" && !Array.isArray(v)) return v as AiShopAnswer;
    } catch { /* try the next form */ }
  }
  return null;
}

/** How a found product differs from what was asked: shown under an alternative, never hidden. */
export function modelTokens(text: string): string[] {
  return normalize(text).split(" ").filter(Boolean);
}

/**
 * Compares a product's name with the model asked for.
 * exact: every word of the model is in the name and the name adds no qualifier (Pro, Max, Ultra…) of its own.
 */
export function compareModel(asked: string, productName: string): "exact" | "close" | "other" {
  const a = modelTokens(asked);
  const p = new Set(modelTokens(productName));
  const missing = a.filter((t) => !p.has(t));
  const extraQualifiers = [...p].filter((t) => MODEL_QUALIFIERS.has(t) && !a.includes(t));
  if (!missing.length && !extraQualifiers.length) return "exact";
  const series = a.find((t) => SERIES.test(t) && !/\d/.test(t));
  const number = a.find((t) => /\d/.test(t));
  if ((series && p.has(series)) || (number && p.has(number))) return "close";
  return "other";
}

/** 0 to 1: how near a product's name is to the model asked for (shared words, then distance between numbers). */
export function modelCloseness(asked: string, productName: string): number {
  const a = modelTokens(asked);
  const p = modelTokens(productName);
  if (!a.length) return 0;
  const set = new Set(p);
  let share = a.filter((t) => set.has(t)).length / a.length;
  const na = Number(a.find((t) => /^\d+$/.test(t)) ?? NaN);
  const np = Number(p.find((t) => /^\d+$/.test(t)) ?? NaN);
  if (Number.isFinite(na) && Number.isFinite(np) && na !== np) share -= 0.1 * Math.min(Math.abs(na - np), 5);
  return Math.max(0, Math.min(1, share));
}

export const FEATURE_LABELS: Record<string, string> = {
  photo: "photo", autonomie: "autonomie", performance: "puissance", gaming: "jeux", travail: "travail", leger: "léger", "prix bas": "petit prix",
};
