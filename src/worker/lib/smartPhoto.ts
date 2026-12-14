import { sql } from "drizzle-orm";
import type { Env } from "../env";
import type { Database } from "../db/client";
import { normalize, parseJsonObject, parseShopRules, type ShopCriteria, type ShopVocab } from "./smartQuery";
import { AI_DAILY_LIMIT, EMBED_MODEL, aiText, aiUsedToday, shopVocab, withTimeout } from "./smartSearch";

/**
 * NOHIVO SMART SEARCH, step 4: search the shop with a photo.
 *
 * The photo is read twice, at the same time, and never kept (not on disk, not in the journal, not in the cache):
 * - its meaning, as a vector in the same space as the products' texts (EmbeddingGemma 2 is multimodal);
 * - what it shows, by a vision model (Gemma 4, thinking off): the kind of device, the brand and the model it can
 *   see or recognise, the colour. Only values that exist in the catalogue are kept.
 * Both run on Workers AI with zero data retention. Without either, the search says so rather than guessing.
 */

export const VISION_MODEL = { id: "@cf/google/gemma-4-26b-a4b-it", inN: 9091, outN: 27273 };
const NEURONS_EMBED = 155;
/** About 1 MB of photo once encoded; the app sends a reduced JPEG well under this. */
export const MAX_PHOTO_CHARS = 1_400_000;
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export function isPhotoDataUri(s: string): boolean {
  return s.length <= MAX_PHOTO_CHARS && PHOTO_RE.test(s);
}

export interface PhotoReading {
  /** False when the photo shows no device NOHIVO sells (a person, an animal, a landscape…). */
  product: boolean;
  /** Short search phrase built from what was seen (« samsung galaxy a15 noir »). */
  phrase: string;
  criteria: ShopCriteria;
  neurons: number;
}

function visionPrompt(vocab: ShopVocab): string {
  const cats = vocab.categories.map((c) => `${c.code}=${c.fr}`).join("; ");
  const brands = vocab.brands.filter((b) => b.code !== "other").map((b) => `${b.code}=${b.name}`).join("; ");
  return [
    "Tu regardes la photo envoyée par un client d'une boutique d'appareils électroniques au Cameroun.",
    "Réponds seulement par un objet JSON sur une ligne, sans texte avant ni après, avec les champs utiles parmi :",
    '{"product":true,"category":"code","brand":"code","model":"modèle","color":"couleur en français","query":"recherche courte en français"}',
    "Règles : décris seulement ce que tu vois. product=false si la photo ne montre pas un appareil électronique ou un accessoire.",
    "model : seulement si tu le lis sur l'appareil ou sa boîte, ou si tu le reconnais avec certitude ; sinon omets-le.",
    "query : 2 à 6 mots, par exemple « samsung galaxy a15 noir » ou « écouteurs sans fil blancs ».",
    `Catégories : ${cats}.`,
    `Marques : ${brands}.`,
  ].join("\n");
}

/** Keeps from the vision answer only what the catalogue knows; the phrase is read by the usual rules. */
export function photoCriteria(answer: Record<string, unknown>, vocab: ShopVocab): PhotoReading | null {
  if (answer.product === false) return { product: false, phrase: "", criteria: { keywords: [] }, neurons: 0 };
  const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 80) : "");
  const brand = vocab.brands.find((b) => b.code === str(answer.brand) || normalize(b.name) === normalize(str(answer.brand)));
  const category = vocab.categories.find((c) => c.code === str(answer.category));
  const parts = [str(answer.query) || [brand?.name, str(answer.model), str(answer.color)].filter(Boolean).join(" ")];
  if (!parts[0] && category) parts[0] = category.fr;
  const phrase = normalize(parts.join(" ")).split(" ").slice(0, 8).join(" ");
  if (!phrase) return null;
  const { criteria } = parseShopRules(phrase, vocab);
  if (!criteria.categories?.length && category) criteria.categories = [category.code];
  if (!criteria.brand && brand && brand.code !== "other") criteria.brand = brand.code;
  return { product: true, phrase, criteria, neurons: 0 };
}

/** What the photo shows, read by the vision model. */
export async function readPhoto(env: Env, db: Database, dataUri: string): Promise<{ reading: PhotoReading | null; error?: string }> {
  if (!env.AI) return { reading: null, error: "no_ai" };
  const vocab = await shopVocab(db);
  try {
    const out = await withTimeout(env.AI.run(VISION_MODEL.id as never, {
      messages: [
        { role: "system", content: visionPrompt(vocab) },
        { role: "user", content: [{ type: "text", text: "Quel produit montre cette photo ?" }, { type: "image_url", image_url: { url: dataUri } }] },
      ],
      max_tokens: 200,
      chat_template_kwargs: { enable_thinking: false },
    } as never), 9000);
    const { text, usage } = aiText(out);
    const answer = parseJsonObject(text) as Record<string, unknown> | null;
    if (!answer) return { reading: null, error: `no JSON (${text.slice(0, 200)})` };
    const reading = photoCriteria(answer, vocab);
    if (!reading) return { reading: null, error: "empty reading" };
    // An image counts for about 280 tokens; the exact count comes back with the answer when the model gives it.
    const inTok = usage?.prompt_tokens ?? 280 + Math.ceil(visionPrompt(vocab).length / 4);
    const outTok = usage?.completion_tokens ?? Math.ceil(text.length / 4);
    reading.neurons = (inTok * VISION_MODEL.inN + outTok * VISION_MODEL.outN) / 1_000_000;
    return { reading };
  } catch (e) {
    return { reading: null, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) };
  }
}

/** The photo's meaning as a vector, comparable with the products' texts. */
export async function embedPhoto(env: Env, dataUri: string): Promise<{ vectors: number[][]; neurons: number } | null> {
  if (!env.AI) return null;
  try {
    const out = await withTimeout(env.AI.run(EMBED_MODEL as never, {
      messages: [[{ role: "user", content: [{ type: "image_url", image_url: { url: dataUri } }] }]],
    } as never), 6000) as { data?: ({ embedding?: number[] } | number[])[]; usage?: { prompt_tokens?: number } };
    const first = out.data?.[0];
    const v = Array.isArray(first) ? first : first?.embedding;
    if (!v || v.length !== 768) return null;
    return { vectors: [v], neurons: ((out.usage?.prompt_tokens ?? 260) * NEURONS_EMBED) / 1_000_000 };
  } catch (e) {
    console.error("smart search: photo vector unavailable", e);
    return null;
  }
}

/** Photo searches stay inside the day's AI allowance, and one account cannot use it all. */
export async function photoAllowed(db: Database, userId: string | null): Promise<"ok" | "day_limit" | "user_limit"> {
  if ((await aiUsedToday(db)) >= AI_DAILY_LIMIT) return "day_limit";
  if (userId) {
    const [r] = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM search_logs
      WHERE user_id = ${userId} AND criteria ? '_photo' AND created_at > now() - interval '1 hour'`);
    if ((r?.n ?? 0) >= 30) return "user_limit";
  }
  return "ok";
}
