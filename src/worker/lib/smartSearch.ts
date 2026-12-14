import { sql } from "drizzle-orm";
import type { Env } from "../env";
import type { Database } from "../db/client";
import { sha256Hex } from "./crypto";
import {
  compareModel, modelCloseness, mergeAiCriteria, normalize, parseJsonObject, parseShopRules, worthAskingAi,
  COLOR_WORDS, STORAGE_VALUES, RAM_VALUES, type ShopCriteria, type ShopVocab,
} from "./smartQuery";
import {
  mergePlaceAi, mergeProAi, parsePlaceRules, parseProRules, placeOrProWorthAi, placePrompt, proPrompt,
  type PlaceCriteria, type ProCriteria, type ProVocab,
} from "./smartDomains";

/**
 * NOHIVO SMART SEARCH — database and AI side.
 *
 * - Understanding: rules first (free, instant). The AI (Workers AI, no key) reads long or unclear phrases only,
 *   within a daily allowance, and each phrase is read once (search_cache). Without AI, or past the allowance,
 *   the rules alone answer: the search never stops.
 * - Finding: catalogue filters in SQL, words (trigram), meaning (pgvector) and the rules of ranking.
 *   Prices, stock and names always come from the catalogue tables, never from the AI.
 */

/** Readers tried in order: the first that answers is used (a model can be busy or withdrawn). */
// In production (14/12/2026) gemma-4-26b did not answer within 5 s; llama-3.1-8b fp8-fast answered.
// llama-3.1-8b-instruct (non fast) was withdrawn by Cloudflare on 2026-05-30 (error 5028).
export const PARSE_MODELS = [
  { id: "@cf/meta/llama-3.1-8b-instruct-fp8-fast", inN: 4119, outN: 34868 },
];
export const EMBED_MODEL = "@cf/google/embeddinggemma-2";
/** Phrases read by the AI per day (≈10 neurons each, inside the free 10 000 neurons of Workers AI). */
export const AI_DAILY_LIMIT = 700;
// Neurons per million tokens (Workers AI price list).
const NEURONS_EMBED = 155;

type Row = Record<string, unknown>;

/* ------------------------------------------------------------------ */
/* Vocabulary (kept a few minutes per worker)                          */
/* ------------------------------------------------------------------ */

let vocabCache: { at: number; vocab: ShopVocab } | null = null;

/** Drops the shop vocabulary kept in memory, so that a synonym changed in ADMIN is used at once on this worker. */
export function forgetShopVocab() {
  vocabCache = null;
}

export async function shopVocab(db: Database): Promise<ShopVocab> {
  if (vocabCache && Date.now() - vocabCache.at < 10 * 60_000) return vocabCache.vocab;
  const [cats, brands, names, syn] = await Promise.all([
    db.execute<{ code: string; parent: string | null; fr: string; en: string }>(sql`SELECT code, parent_code AS parent, name_fr AS fr, name_en AS en FROM store_categories WHERE active`),
    db.execute<{ code: string; name: string }>(sql`SELECT code, name FROM store_brands WHERE active`),
    db.execute<{ t: string }>(sql`SELECT DISTINCT p.name || ' ' || p.model AS t FROM store_products p WHERE p.status = 'approved' LIMIT 3000`),
    db.execute<{ term: string; expandsTo: string }>(sql`SELECT term, expands_to AS "expandsTo" FROM search_synonyms WHERE domain = 'shop' AND active`).catch(() => []),
  ]);
  const words = new Set<string>();
  const add = (t: string) => normalize(t).split(" ").forEach((w) => w.length >= 3 && !/\d/.test(w) && words.add(w));
  for (const r of names) add(r.t);
  for (const b of brands) add(b.name);
  for (const c of cats) { add(c.fr); add(c.en); }
  const vocab: ShopVocab = {
    categories: [...cats], brands: [...brands],
    synonyms: [...syn].map((s) => ({ term: normalize(s.term), expandsTo: normalize(s.expandsTo) })).filter((s) => s.term && s.expandsTo),
    words: [...words],
  };
  vocabCache = { at: Date.now(), vocab };
  return vocab;
}

/* ------------------------------------------------------------------ */
/* AI                                                                  */
/* ------------------------------------------------------------------ */

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error("ai_timeout")), ms))]);
}

export async function aiUsedToday(db: Database): Promise<number> {
  const [r] = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM search_logs WHERE understood_by = 'ai' AND created_at >= date_trunc('day', now())`);
  return r?.n ?? 0;
}

function systemPrompt(vocab: ShopVocab): string {
  const cats = vocab.categories.map((c) => `${c.code}=${c.fr}`).join("; ");
  const brands = vocab.brands.filter((b) => b.code !== "other").map((b) => `${b.code}=${b.name}`).join("; ");
  return [
    "Tu lis une recherche de produits électroniques sur une boutique au Cameroun. Elle peut être en français, en anglais, en camfranglais, avec des fautes.",
    "Réponds seulement par un objet JSON sur une ligne, sans texte avant ni après, sans commentaire, avec les champs utiles parmi :",
    '{"categories":[codes],"brand":code,"model":"texte","minPrice":nombre,"maxPrice":nombre,"storage":"128GB","ram":"8GB","color":"noir","size":nombre,"inStock":true,"features":["photo"],"keywords":["mot"],"corrected":"phrase corrigée"}',
    "Règles : n'invente rien. Omets tout champ que la phrase ne dit pas. Les prix sont en FCFA (300k = 300000).",
    "features décrit un besoin (photo, autonomie, performance, gaming, travail, leger, prix bas). keywords : mots utiles en français.",
    `Catégories : ${cats}.`,
    `Marques : ${brands}.`,
    `Stockage possible : ${STORAGE_VALUES.join(", ")}. RAM possible : ${RAM_VALUES.join(", ")}.`,
  ].join("\n");
}

export function aiText(out: unknown): { text: string; usage?: { prompt_tokens?: number; completion_tokens?: number } } {
  const o = out as { response?: unknown; choices?: { message?: { content?: unknown } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  if (typeof o?.response === "string") return { text: o.response, usage: o.usage };
  if (o?.response && typeof o.response === "object") return { text: JSON.stringify(o.response), usage: o.usage };
  const message = o?.choices?.[0]?.message as { content?: unknown; reasoning_content?: unknown } | undefined;
  const content = message?.content;
  if (typeof content === "string" && content.trim()) return { text: content, usage: o?.usage };
  if (Array.isArray(content)) return { text: content.map((c) => (typeof c === "string" ? c : (c as { text?: string })?.text ?? "")).join(""), usage: o?.usage };
  return { text: typeof message?.reasoning_content === "string" ? message.reasoning_content : "", usage: o?.usage };
}

export interface Understanding {
  criteria: ShopCriteria;
  corrected: string | null;
  by: "rules" | "ai" | "cache";
  neurons: number;
  /** Why the AI did not answer, kept in the journal to follow the engine. */
  error?: string;
}

export interface AiReading {
  answer: Record<string, unknown> | null;
  by: "ai" | "cache" | "none";
  neurons: number;
  error?: string;
}

/**
 * Asks the AI to read a phrase for one domain (shop, pro, place): cache first, then the readers in order,
 * within the daily allowance. Returns no answer when the AI is absent, refused or past the allowance.
 */
export async function readWithAi(env: Env, db: Database, domain: string, raw: string, prompt: string, opts: { allowAi?: boolean } = {}): Promise<AiReading> {
  const key = normalize(raw).slice(0, 200);
  try {
    const [hit] = await db.execute<{ criteria: { ai: Record<string, unknown> } }>(
      sql`UPDATE search_cache SET hits = hits + 1, last_used_at = now() WHERE domain = ${domain} AND normalized = ${key} RETURNING criteria`);
    if (hit?.criteria?.ai) return { answer: hit.criteria.ai, by: "cache", neurons: 0 };
  } catch { /* the cache is optional */ }
  if (!env.AI || opts.allowAi === false) return { answer: null, by: "none", neurons: 0 };
  try {
    if ((await aiUsedToday(db)) >= AI_DAILY_LIMIT) return { answer: null, by: "none", neurons: 0 };
  } catch {
    return { answer: null, by: "none", neurons: 0 };
  }
  const errors: string[] = [];
  for (const model of PARSE_MODELS) {
    try {
      const out = await withTimeout(env.AI.run(model.id as never, {
        messages: [{ role: "system", content: prompt }, { role: "user", content: raw.slice(0, 200) }],
        max_tokens: 400,
      } as never), 3500);
      const { text, usage } = aiText(out);
      const inTok = usage?.prompt_tokens ?? Math.ceil((prompt.length + raw.length) / 4);
      const outTok = usage?.completion_tokens ?? Math.ceil(text.length / 4);
      const neurons = (inTok * model.inN + outTok * model.outN) / 1_000_000;
      const answer = parseJsonObject(text) as Record<string, unknown> | null;
      if (!answer) { errors.push(`${model.id}: no JSON (${text.slice(0, 300)})`); continue; }
      await db.execute(sql`INSERT INTO search_cache (domain, normalized, criteria) VALUES (${domain}, ${key}, ${JSON.stringify({ ai: answer, model: model.id })}::jsonb)
        ON CONFLICT (domain, normalized) DO UPDATE SET criteria = EXCLUDED.criteria, last_used_at = now()`).catch(() => null);
      return { answer, by: "ai", neurons, error: errors.join(" | ") || undefined };
    } catch (e) {
      errors.push(`${model.id}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200));
    }
  }
  console.error(`smart search (${domain}): AI unavailable, rules used`, errors);
  return { answer: null, by: "none", neurons: 0, error: errors.join(" | ").slice(0, 600) };
}

/** Reads a shop search phrase: rules, then the cache, then the AI when it is worth it and allowed. */
export async function understandShop(env: Env, db: Database, raw: string, opts: { allowAi?: boolean } = {}): Promise<Understanding> {
  const vocab = await shopVocab(db);
  const rules = parseShopRules(raw, vocab);
  if (!worthAskingAi(raw, rules.criteria)) return { ...rules, by: "rules", neurons: 0 };
  const r = await readWithAi(env, db, "shop", raw, systemPrompt(vocab), opts);
  if (!r.answer) return { ...rules, by: "rules", neurons: 0, error: r.error };
  const merged = mergeAiCriteria(raw, rules.criteria, r.answer, vocab);
  return { criteria: merged.criteria, corrected: merged.corrected ?? rules.corrected, by: r.by === "cache" ? "cache" : "ai", neurons: r.neurons, error: r.error };
}

/** One vector per text (768 numbers), or null when the AI is not there. */
export async function embed(env: Env, texts: string[]): Promise<{ vectors: number[][]; neurons: number } | null> {
  if (!env.AI || !texts.length) return null;
  try {
    const out = await withTimeout(env.AI.run(EMBED_MODEL as never, { input: texts } as never), 4000) as {
      data?: ({ embedding?: number[] } | number[])[]; usage?: { prompt_tokens?: number };
    };
    const vectors = (out.data ?? []).map((d) => (Array.isArray(d) ? d : d.embedding ?? []));
    if (vectors.length !== texts.length || vectors.some((v) => v.length !== 768)) return null;
    const tokens = out.usage?.prompt_tokens ?? Math.ceil(texts.join(" ").length / 4);
    return { vectors, neurons: (tokens * NEURONS_EMBED) / 1_000_000 };
  } catch (e) {
    console.error("smart search: embeddings unavailable", e);
    return null;
  }
}

const vectorText = (v: number[]) => `[${v.map((x) => x.toFixed(6)).join(",")}]`;

/* ------------------------------------------------------------------ */
/* Index of the shop catalogue                                         */
/* ------------------------------------------------------------------ */

/**
 * Keeps search_documents in step with the visible products: new or changed products get their text and vector.
 * Runs every 10 minutes and after a search when products are missing. Products no longer visible are
 * simply never joined (the catalogue tables decide what is shown).
 */
export async function indexShop(env: Env, db: Database, max = 40): Promise<number> {
  const rows = await db.execute<{ id: string; name: string; model: string; description: string; brand: string; cat: string; catEn: string; sub: string | null; subEn: string | null; specs: unknown; hash: string | null }>(sql`
    SELECT p.id, p.name, p.model, p.description, b.name AS brand, c.name_fr AS cat, c.name_en AS "catEn",
      sc.name_fr AS sub, sc.name_en AS "subEn", p.specs, d.content_hash AS hash, d.embedding IS NULL AS "noVector"
    FROM store_products p JOIN store_shops s ON s.id = p.shop_id JOIN store_brands b ON b.code = p.brand_code
    JOIN store_categories c ON c.code = p.category_code LEFT JOIN store_categories sc ON sc.code = p.subcategory_code
    LEFT JOIN search_documents d ON d.domain = 'shop' AND d.ref_id = p.id
    WHERE p.status = 'approved' AND s.status = 'active'
    ORDER BY (d.ref_id IS NULL) DESC, p.updated_at DESC LIMIT 2000`);
  const todo: { id: string; content: string; text: string; hash: string }[] = [];
  for (const r of rows) {
    const specs = r.specs && typeof r.specs === "object" ? Object.entries(r.specs as Record<string, unknown>).map(([k, v]) => `${k} ${v}`).join(" ") : "";
    const content = normalize(`${r.name} ${r.model} ${r.brand} ${r.cat} ${r.catEn} ${r.sub ?? ""} ${r.subEn ?? ""} ${specs}`);
    const text = `title: ${r.name} | text: ${r.brand} ${r.model}. ${r.sub ?? r.cat}. ${String(r.description).slice(0, 700)} ${specs}`.slice(0, 1500);
    const hash = await sha256Hex(`${content}\n${text}`);
    const noVector = (r as unknown as { noVector: boolean }).noVector;
    if (r.hash !== hash || (noVector && env.AI)) todo.push({ id: r.id, content, text, hash });
    if (todo.length >= max) break;
  }
  for (let i = 0; i < todo.length; i += 16) {
    const batch = todo.slice(i, i + 16);
    const emb = await embed(env, batch.map((b) => b.text));
    for (const [k, b] of batch.entries()) {
      const v = emb?.vectors[k];
      await db.execute(sql`INSERT INTO search_documents (domain, ref_id, content, content_hash, embedding, model, updated_at)
        VALUES ('shop', ${b.id}, ${b.content}, ${b.hash}, ${v ? sql`${vectorText(v)}::vector` : sql`NULL`}, ${v ? EMBED_MODEL : null}, now())
        ON CONFLICT (domain, ref_id) DO UPDATE SET content = EXCLUDED.content, content_hash = EXCLUDED.content_hash,
          embedding = coalesce(EXCLUDED.embedding, search_documents.embedding), model = coalesce(EXCLUDED.model, search_documents.model), updated_at = now()`);
    }
  }
  return todo.length;
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

const UNITS: Record<string, number> = { XAF: 0, XOF: 0, GNF: 0, RWF: 0 };
const major = (minor: number, currency: string) => minor / 10 ** (UNITS[currency] ?? 2);

export interface ShopOverrides {
  shop?: string;
  country?: string;
  warranty?: number;
  sort?: "new" | "price_asc" | "price_desc" | "popular";
}

export interface ShopHit {
  product: Row;
  score: number;
  alternative: boolean;
  /** Plain differences with what was asked (alternatives only). */
  differences: string[];
}

/**
 * Finds products for the criteria. Results that meet every criterion come first; when none does,
 * the closest products are returned as alternatives with what differs, never as the product asked for.
 */
export async function searchShop(env: Env, db: Database, input: {
  text: string; criteria: ShopCriteria; cardSelect: ReturnType<typeof sql>; cardFrom: ReturnType<typeof sql>; visible: ReturnType<typeof sql>;
  overrides: ShopOverrides; page: number; lang: "fr" | "en";
  /** Vector of the phrase, computed while the phrase was being read. */
  queryVector?: Promise<{ vectors: number[][]; neurons: number } | null>;
}): Promise<{ results: ShopHit[]; alternatives: ShopHit[]; more: boolean; neurons: number }> {
  const c = input.criteria;
  const l = (fr: string, en: string) => (input.lang === "en" ? en : fr);
  const qText = normalize([input.text, ...(c.features ?? [])].join(" ")).slice(0, 200);
  const emb = input.queryVector ? await input.queryVector : qText.length >= 3 ? await embed(env, [`task: search result | query: ${qText}`]) : null;
  const qv = emb ? sql`${vectorText(emb.vectors[0])}::vector` : sql`NULL::vector`;
  const arr = (v: string[]) => `{${v.map((x) => x.replace(/[{},"\\]/g, "")).join(",")}}`;
  const cats = c.categories?.length ? c.categories : null;
  const colorWords = c.color ? (COLOR_WORDS[c.color] ?? [c.color]) : null;
  const colorLike = colorWords ? arr(colorWords.map((w) => `%${w}%`)) : null;
  const variantOk = sql`v.product_id = p.id AND v.active
    ${c.storage ? sql`AND v.storage = ${c.storage}` : sql``}
    ${c.ram ? sql`AND v.ram = ${c.ram}` : sql``}
    ${colorLike ? sql`AND (v.color IS NULL OR lower(unaccent(v.color)) LIKE ANY (${colorLike}::text[]))` : sql``}`;
  const doc = sql`coalesce(d.content, lower(unaccent(p.name || ' ' || p.model || ' ' || b.name)))`;
  const keywords = c.keywords.filter((k) => k.length >= 2).slice(0, 10);
  const kwLike = keywords.length ? arr(keywords.map((k) => `%${k}%`)) : null;
  const structured = Boolean(cats || c.brand || c.model);

  const rows = await db.execute<Row>(sql`
    WITH q AS (SELECT ${qv} AS v), cand AS (
      SELECT ${input.cardSelect}, p.subcategory_code AS "subcategory", p.views,
        length(p.description) AS "descLength",
        word_similarity(${qText}, ${doc}) AS "textScore",
        ${kwLike ? sql`(SELECT count(*) FROM unnest(${kwLike}::text[]) k WHERE ${doc} LIKE k)::int` : sql`0`} AS "keywordHits",
        CASE WHEN d.embedding IS NULL OR (SELECT v FROM q) IS NULL THEN 0 ELSE 1 - (d.embedding <=> (SELECT v FROM q)) END AS "vectorScore",
        (SELECT store_promo_price(min(v.price_minor), store_promo_bp(p.id))::float8 FROM store_product_variants v WHERE ${variantOk}) AS "matchPriceMinor",
        (SELECT coalesce(sum(v.stock_on_hand - v.stock_reserved), 0)::int FROM store_product_variants v WHERE ${variantOk}) AS "matchAvailable",
        (SELECT count(*)::int FROM store_product_variants v WHERE ${variantOk}) AS "matchVariants"
      ${input.cardFrom}
      LEFT JOIN search_documents d ON d.domain = 'shop' AND d.ref_id = p.id
      WHERE ${input.visible}
        ${cats ? sql`AND (p.category_code = ANY (${arr(cats)}::text[]) OR p.subcategory_code = ANY (${arr(cats)}::text[]))` : sql``}
        ${c.brand ? sql`AND p.brand_code = ${c.brand}` : sql``}
        ${c.size !== undefined ? sql`AND (p.specs->>'screen' IS NULL OR abs((p.specs->>'screen')::numeric - ${c.size}) < 1)` : sql``}
        ${input.overrides.shop ? sql`AND s.slug = ${input.overrides.shop}` : sql``}
        ${input.overrides.country ? sql`AND s.country_code = ${input.overrides.country}` : sql``}
        ${input.overrides.warranty ? sql`AND p.warranty_months >= ${input.overrides.warranty}` : sql``}
    )
    SELECT * FROM (SELECT cand.*, row_number() OVER (ORDER BY "vectorScore" DESC) AS "vectorRank" FROM cand) x
    WHERE ${structured ? sql`TRUE` : sql`("textScore" >= 0.3 OR "keywordHits" > 0 OR ("vectorScore" > 0 AND "vectorRank" <= 12))`}
    ORDER BY "textScore" + "vectorScore" DESC LIMIT 300`);

  const hits: ShopHit[] = [];
  for (const r of rows) {
    const currency = String(r.currency);
    const price = r.matchPriceMinor != null ? major(Number(r.matchPriceMinor), currency) : r.priceMinor != null ? major(Number(r.priceMinor), currency) : null;
    const differences: string[] = [];
    let modelState: "exact" | "close" | "other" | "none" = "none";
    if (c.model) {
      modelState = compareModel(c.model, `${r.name} ${r.model}`);
      if (modelState !== "exact") differences.push(l(`${r.name} au lieu de ${titleCase(c.model)}`, `${r.name} instead of ${titleCase(c.model)}`));
    }
    const wantsVariant = Boolean(c.storage || c.ram || c.color);
    if (wantsVariant && Number(r.matchVariants) === 0) {
      const asked = [c.storage, c.ram ? `${c.ram} RAM` : null, c.color].filter(Boolean).join(", ");
      differences.push(l(`pas en ${asked}`, `not available in ${asked}`));
    }
    if (c.maxPrice !== undefined && price !== null && price > c.maxPrice) {
      differences.push(l(`au-dessus de votre budget (${fmt(c.maxPrice)} FCFA)`, `above your budget (${fmt(c.maxPrice)} FCFA)`));
    }
    if (c.minPrice !== undefined && price !== null && price < c.minPrice) {
      differences.push(l(`en dessous du prix minimum (${fmt(c.minPrice)} FCFA)`, `below the minimum price (${fmt(c.minPrice)} FCFA)`));
    }
    const available = wantsVariant && Number(r.matchVariants) > 0 ? Number(r.matchAvailable) : Number(r.available);
    if (c.inStock && available <= 0) differences.push(l("pas disponible maintenant", "not available now"));
    if (c.model && modelState === "other" && !cats && !c.brand) continue;

    // Ranking: what was asked, then the budget, the details, real stock and complete information.
    const textScore = Number(r.textScore) || 0;
    const vectorScore = Math.max(0, Number(r.vectorScore) || 0);
    let score = 3 * textScore + 2 * vectorScore + 0.6 * Math.min(Number(r.keywordHits) || 0, 4);
    if (modelState === "exact") score += 4; else if (modelState === "close") score += 1.5;
    if (c.model) score += 2 * modelCloseness(c.model, String(r.name));
    if (c.maxPrice !== undefined && price !== null) score += price <= c.maxPrice ? 1.5 : -Math.min(2, (price - c.maxPrice) / c.maxPrice * 4);
    if (wantsVariant && Number(r.matchVariants) > 0) score += 1;
    score += available > 0 ? 1 : -0.5;
    score += (r.photoKey ? 0.3 : 0) + (Number(r.descLength) > 120 ? 0.2 : 0) + Math.min(0.3, Math.log10(1 + Number(r.views)) / 10);

    const product = { ...r };
    for (const k of ["textScore", "vectorScore", "keywordHits", "vectorRank", "matchVariants", "descLength", "views", "matchAvailable"]) delete product[k];
    if (r.matchPriceMinor != null && wantsVariant) product.priceMinor = r.matchPriceMinor;
    hits.push({ product, score, alternative: differences.length > 0, differences });
  }

  // « pas cher »: the cheaper, the higher, among what matches.
  if (c.features?.includes("prix bas") && hits.length) {
    const prices = hits.map((h) => Number(h.product.priceMinor)).filter((n) => Number.isFinite(n) && n > 0);
    const top = Math.max(...prices, 1);
    for (const h of hits) if (Number(h.product.priceMinor) > 0) h.score -= 2 * (Number(h.product.priceMinor) / top);
  }
  const sortBy = (list: ShopHit[]) => {
    const s = input.overrides.sort;
    const p = (h: ShopHit) => Number(h.product.priceMinor ?? Infinity);
    if (s === "price_asc") return list.sort((a, b) => p(a) - p(b));
    if (s === "price_desc") return list.sort((a, b) => p(b) - p(a));
    if (s === "new") return list.sort((a, b) => String(b.product.publishedAt ?? "").localeCompare(String(a.product.publishedAt ?? "")));
    return list.sort((a, b) => b.score - a.score);
  };
  const exact = sortBy(hits.filter((h) => !h.alternative));
  // Alternatives only when nothing matches, or when nothing that matches can be bought now.
  const noneBuyable = exact.length > 0 && exact.every((h) => Number(h.product.available) <= 0);
  const alternatives = exact.length === 0 || noneBuyable
    ? hits.filter((h) => h.alternative).sort((a, b) => b.score - a.score).slice(0, 8)
    : [];
  const size = 24;
  const from = (input.page - 1) * size;
  return { results: exact.slice(from, from + size), alternatives: input.page === 1 ? alternatives : [], more: exact.length > from + size, neurons: emb?.neurons ?? 0 };
}

function fmt(n: number) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function titleCase(model: string) {
  return model.split(" ").map((w) => (w === "iphone" ? "iPhone" : w === "ipad" ? "iPad" : w === "macbook" ? "MacBook" : /^[a-z]\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}

/* ------------------------------------------------------------------ */
/* Journal                                                             */
/* ------------------------------------------------------------------ */

export async function logSearch(db: Database, entry: {
  domain: string; query: string; criteria: object; by: string; neurons: number; results: number; alternatives: number; ms: number; userId: string | null;
  /** Timings and AI errors, to follow the engine's performance. */
  diag?: Record<string, unknown>;
}): Promise<string | null> {
  try {
    const [r] = await db.execute<{ id: string }>(sql`INSERT INTO search_logs (domain, query, normalized, criteria, understood_by, ai_neurons, result_count, alternative_count, duration_ms, user_id)
      VALUES (${entry.domain}, ${entry.query.slice(0, 200)}, ${normalize(entry.query).slice(0, 200)}, ${JSON.stringify(entry.diag ? { ...entry.criteria, _diag: entry.diag } : entry.criteria)}::jsonb, ${entry.by},
        ${entry.neurons.toFixed(2)}, ${entry.results}, ${entry.alternatives}, ${entry.ms}, ${entry.userId}) RETURNING id`);
    return r?.id ?? null;
  } catch (e) {
    console.error("smart search: log failed", e);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* PRO and PLACE                                                       */
/* ------------------------------------------------------------------ */

let peopleVocabCache: { at: number; vocab: ProVocab } | null = null;

/** Active trades (names and keywords in both languages) and cities, kept 10 minutes. */
export async function proVocab(db: Database): Promise<ProVocab> {
  if (peopleVocabCache && Date.now() - peopleVocabCache.at < 600_000) return peopleVocabCache.vocab;
  const [trades, cities] = await Promise.all([
    db.execute<{ slug: string; names: string[]; keywords: string[] }>(sql`
      SELECT t.slug, array_agg(DISTINCT tt.name) AS names,
             array_remove(array_agg(DISTINCT nullif(trim(k), '')), NULL) AS keywords
      FROM trades t JOIN trade_translations tt ON tt.trade_id = t.id
      LEFT JOIN LATERAL unnest(string_to_array(coalesce(tt.keywords, ''), ',')) k ON true
      WHERE t.active GROUP BY t.slug, t.sort_order ORDER BY t.sort_order`),
    db.execute<{ id: string; name: string; country: string }>(sql`SELECT id, name, country_code AS country FROM cities WHERE active ORDER BY launched DESC, name`),
  ]);
  const vocab: ProVocab = { trades: trades.map((t) => ({ slug: t.slug, names: t.names ?? [], keywords: t.keywords ?? [] })), cities: cities.map((c) => ({ id: c.id, name: c.name, country: c.country })) };
  peopleVocabCache = { at: Date.now(), vocab };
  return vocab;
}

export interface DomainUnderstanding<T> { criteria: T; corrected: string | null; by: "rules" | "ai" | "cache"; neurons: number; error?: string }

/** Reads a search for a professional (« plombier pas cher à Douala », « quelqu'un pour réparer mon frigo »). */
export async function understandPro(env: Env, db: Database, raw: string, opts: { allowAi?: boolean; country?: string } = {}): Promise<DomainUnderstanding<ProCriteria>> {
  const vocab = await proVocab(db);
  const rules = parseProRules(raw, vocab, opts.country);
  const structured = Number(!!rules.criteria.trades) + Number(!!rules.criteria.cityId);
  if (rules.criteria.trades || !placeOrProWorthAi(raw, structured)) return { ...rules, by: "rules", neurons: 0 };
  const r = await readWithAi(env, db, "pro", raw, proPrompt(vocab), opts);
  if (!r.answer) return { ...rules, by: "rules", neurons: 0, error: r.error };
  return { criteria: mergeProAi(raw, rules.criteria, r.answer, vocab, opts.country), corrected: rules.corrected, by: r.by === "cache" ? "cache" : "ai", neurons: r.neurons, error: r.error };
}

/** Reads a search for a lodging (« appart climatisé à Kribi pour 4 personnes moins de 30 000 »). */
export async function understandPlace(env: Env, db: Database, raw: string, opts: { allowAi?: boolean; country?: string } = {}): Promise<DomainUnderstanding<PlaceCriteria>> {
  const vocab = await proVocab(db);
  const rules = parsePlaceRules(raw, vocab, opts.country);
  const c = rules.criteria;
  const structured = [c.type, c.amenities, c.cityId, c.guests, c.maxPrice].filter((x) => x !== undefined).length;
  if (!placeOrProWorthAi(raw, structured) || structured >= 3) return { ...rules, by: "rules", neurons: 0 };
  const r = await readWithAi(env, db, "place", raw, placePrompt(), opts);
  if (!r.answer) return { ...rules, by: "rules", neurons: 0, error: r.error };
  return { criteria: mergePlaceAi(raw, c, r.answer, vocab, opts.country), corrected: null, by: r.by === "cache" ? "cache" : "ai", neurons: r.neurons, error: r.error };
}
