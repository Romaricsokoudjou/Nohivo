import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { getSetting, setSetting } from "../lib/money";
import { audit } from "../lib/audit";
import { internalHandler } from "../lib/internal";
import { APP_NAMES, APP_PAGES, NOHIVO_GUIDE, pathAllowed, type AssistantApp } from "../lib/assistantGuide";

/**
 * « Assistant NOHIVO » (Romaric, 2026-12-20): in each application, an assistant that explains NOHIVO from A to Z and
 * answers with the signed-in person's own data. It is powered by an OpenAI model, but it is never called ChatGPT.
 * It reads through the API as the person (same rights, nothing more), never pays, books or sends: it offers buttons that
 * open a page of the same application. Only counters are kept, never the conversation.
 */
export const assistantRoutes = new Hono<AppEnv>();
export const adminAssistantRoutes = new Hono<AppEnv>();

export interface AssistantSettings { enabled: boolean; dailyPerUser: number; dailyTotal: number; model: string }
export const ASSISTANT_DEFAULT: AssistantSettings = { enabled: true, dailyPerUser: 40, dailyTotal: 5000, model: "gpt-4o-mini" };
const MODELS = ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o"] as const;
const settings = async (db: Parameters<typeof getSetting>[0]) => ({ ...ASSISTANT_DEFAULT, ...(await getSetting<Partial<AssistantSettings>>(db, "assistant", {})) });

const APPS = ["nohivo", "pro", "ride", "store", "place", "lingo"] as const;

/** Read-only API addresses the assistant may use, per application. Each runs with the person's own session. */
interface Tool { name: string; description: string; path: (a: Record<string, string>) => string; params?: Record<string, string> }
const q = (v: string | undefined) => encodeURIComponent((v ?? "").slice(0, 120));
const COMMON: Tool[] = [
  { name: "mon_portefeuille", description: "Solde du portefeuille (principal, bonus, commissions), dernières opérations, recharges et retraits de la personne.", path: () => "/me/wallet" },
  { name: "mes_filleuls", description: "Personnes parrainées par la personne et ses gains de parrainage.", path: () => "/me/referrals" },
];
const TOOLS: Record<AssistantApp, Tool[]> = {
  nohivo: [
    { name: "chercher_pros", description: "Cherche des professionnels vérifiés pour un besoin (métier, ville, à domicile), avec note, prix de départ et slug de la fiche.", path: (a) => `/pros/search?q=${q(a.besoin)}`, params: { besoin: "Le besoin en quelques mots, avec la ville si connue" } },
    { name: "chercher_produits", description: "Cherche des produits dans la Boutique NOHIVO, avec prix et id.", path: (a) => `/search/shop?q=${q(a.recherche)}`, params: { recherche: "Le produit cherché" } },
    { name: "mes_commandes_boutique", description: "Commandes Boutique de la personne et leur état.", path: () => "/store/orders" },
    { name: "mes_courses", description: "Courses GO et livraisons FLASH de la personne et leur état.", path: () => "/mobility/rides" },
    { name: "mes_demandes", description: "Demandes de services envoyées aux professionnels et leur état.", path: () => "/requests?as=client" },
    { name: "mes_remboursements", description: "Demandes de remboursement de la personne et leur décision.", path: () => "/refunds" },
    { name: "mes_sejours", description: "Réservations d'hébergement de la personne.", path: () => "/me/place/bookings" },
    { name: "tarifs_courses", description: "Tarifs GO et FLASH en vigueur dans un pays (code pays à 2 lettres, CM par défaut).", path: (a) => `/mobility/tariffs?country=${q((a.pays || "CM").toUpperCase())}`, params: { pays: "Code pays, par exemple CM" } },
  ],
  pro: [
    { name: "mon_profil_pro", description: "Profil professionnel : métiers, état de vérification, documents, abonnement.", path: () => "/me/pro" },
    { name: "mes_revenus", description: "Revenus du professionnel.", path: () => "/pro/earnings" },
    { name: "demandes_recues", description: "Demandes de clients reçues par le professionnel et leur état.", path: () => "/requests?as=pro" },
  ],
  ride: [
    { name: "mon_compte_ride", description: "Compte chauffeur ou livreur : état, documents, véhicule, abonnement, suspension.", path: () => "/mobility/courier" },
    { name: "mes_courses_ride", description: "Courses et livraisons faites par le chauffeur ou livreur, avec gains.", path: () => "/mobility/courier/rides" },
  ],
  store: [
    { name: "ma_boutique", description: "Compte fournisseur STORE : état, documents.", path: () => "/me/store" },
    { name: "tableau_ventes", description: "Résumé des ventes et commandes du fournisseur.", path: () => "/me/store/orders/dashboard" },
    { name: "commandes_fournisseur", description: "Commandes reçues par le fournisseur et leur état.", path: () => "/me/store/orders" },
  ],
  place: [
    { name: "resume_proprietaire", description: "Résumé de l'espace du propriétaire (établissements, réservations, revenus).", path: () => "/me/place/owner/overview" },
    { name: "reservations_proprietaire", description: "Réservations reçues par le propriétaire.", path: () => "/me/place/owner/bookings" },
    { name: "finances_proprietaire", description: "Finances du propriétaire.", path: () => "/me/place/owner/finance" },
  ],
  lingo: [
    { name: "espace_professeur", description: "Espace professeur LINGO : offres, élèves, cours, gains.", path: () => "/me/lingo/teacher" },
    { name: "espace_eleve", description: "Cours réservés par la personne comme élève.", path: () => "/me/lingo/learner" },
  ],
};

/** Personal details that never leave for the model, whatever the API returned. */
const PRIVATE_KEY = /phone|e?mail|address|adresse|lat$|lng$|latitude|longitude|imei|serial|iban|account|token|password|secret|otp|^code$|deliveryCode|recipient|passport|idnumber|birth|^ip$|device/i;
function trim(v: unknown, depth = 0): unknown {
  if (v == null || typeof v === "number" || typeof v === "boolean") return v;
  if (typeof v === "string") return v.length > 300 ? `${v.slice(0, 300)}…` : v;
  if (depth > 5) return undefined;
  if (Array.isArray(v)) return v.slice(0, 12).map((x) => trim(x, depth + 1));
  if (typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (PRIVATE_KEY.test(k) || /Key$/.test(k) || /Url$/.test(k)) continue;
      const t = trim(x, depth + 1);
      if (t !== undefined) out[k] = t;
    }
    return out;
  }
  return undefined;
}
/** Removes phone numbers and e-mail addresses that would sit inside free text. */
export const scrubMail = (s: string) => s.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[e-mail]");
export const scrub = (s: string) => scrubMail(s).replace(/\+\d[\d \-.]{7,}\d|\b6\d{2}([ .-]?\d{2,3}){2,3}\b/g, "[numéro]");

const chatSchema = z.object({
  app: z.enum(APPS),
  lang: z.enum(["fr", "en"]).optional(),
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(2000) })).min(1).max(30),
});

assistantRoutes.get("/status", async (c) => {
  const s = await settings(c.var.db);
  return c.json({ enabled: Boolean(c.env.OPENAI_API_KEY) && s.enabled });
});

type OaMessage = { role: "system" | "user" | "assistant" | "tool"; content: string | null; tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[]; tool_call_id?: string };

async function openai(key: string, body: unknown) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST", signal: ctrl.signal,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      console.error("assistant: openai", res.status, (await res.text()).slice(0, 300));
      throw new ApiError(503, "assistant_unavailable");
    }
    return (await res.json()) as { choices: { message: OaMessage }[]; usage?: { total_tokens?: number } };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    console.error("assistant: openai failed", (e as Error).message);
    throw new ApiError(503, "assistant_unavailable");
  } finally {
    clearTimeout(timer);
  }
}

assistantRoutes.post("/chat", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, chatSchema);
  const db = c.var.db;
  const s = await settings(db);
  const key = c.env.OPENAI_API_KEY;
  if (!key || !s.enabled) throw new ApiError(503, "assistant_off");
  // Limits: per person and for everyone, per day (costs stay under control).
  const [used] = (await db.execute(sql`SELECT coalesce((SELECT messages FROM assistant_usage WHERE user_id = ${user.id} AND day = current_date), 0)::int AS mine,
      coalesce((SELECT sum(messages) FROM assistant_usage WHERE day = current_date), 0)::int AS total`)) as unknown as { mine: number; total: number }[];
  if (used.mine >= s.dailyPerUser || used.total >= s.dailyTotal) throw new ApiError(429, "assistant_limit");

  const app = input.app as AssistantApp;
  const lang = input.lang ?? (user.language === "en" ? "en" : "fr");
  const tools = [...COMMON, ...TOOLS[app]];
  const system = [
    `Tu es « Assistant NOHIVO », l'assistant officiel de NOHIVO. Tu ne dis jamais que tu es ChatGPT, OpenAI ou un autre produit : tu es l'Assistant NOHIVO.`,
    `La personne utilise l'application ${APP_NAMES[app]}. Son prénom : ${scrub(user.firstName ?? "")}. Nous sommes le ${new Date().toISOString().slice(0, 10)}.`,
    `Réponds dans la langue de la personne (${lang === "en" ? "anglais" : "français"} par défaut), simplement, en phrases courtes, comme un conseiller aimable. Pas de jargon technique.`,
    `Tu expliques tout NOHIVO de A à Z grâce au guide ci-dessous. Pour un prix, un solde, un état de commande ou de course, utilise les outils : ils lisent les vraies données du compte de la personne. N'invente jamais un prix, un délai ou un état.`,
    `Tu n'agis jamais à la place de la personne : tu ne paies pas, ne réserves pas, n'envoies rien. Tu proposes des boutons qui ouvrent une page de cette application ; c'est la personne qui appuie et confirme.`,
    `Pour proposer un bouton, écris à la fin de ta réponse une ligne par bouton, au format exact : [[Libellé court|/chemin]] (3 boutons au plus). Chemins possibles dans cette application : ${APP_PAGES[app]}.`,
    `Ne propose jamais une page d'une autre application NOHIVO : pour un service d'une autre application, explique qu'il faut installer cette application.`,
    `Ne demande jamais de mot de passe, de code reçu par SMS ou e-mail, de numéro de carte ou de pièce d'identité. Si une question ne concerne pas NOHIVO, réponds brièvement et ramène vers NOHIVO.`,
    `Si tu ne sais pas, dis-le et propose la page qui aide (par exemple les remboursements ou les messages).`,
    NOHIVO_GUIDE,
  ].join("\n");
  const messages: OaMessage[] = [{ role: "system", content: system },
    ...input.messages.slice(-12).map((m) => ({ role: m.role, content: scrub(m.content) }))];
  const oaTools = tools.map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: { type: "object", properties: Object.fromEntries(Object.entries(t.params ?? {}).map(([k, d]) => [k, { type: "string", description: d }])), required: Object.keys(t.params ?? {}) } },
  }));

  let tokens = 0;
  let reply = "";
  for (let round = 0; round < 4; round++) {
    const out = await openai(key, { model: s.model, messages, tools: oaTools, temperature: 0.3, max_tokens: 700 });
    tokens += out.usage?.total_tokens ?? 0;
    const msg = out.choices[0]?.message;
    if (!msg) break;
    if (!msg.tool_calls?.length || round === 3) { reply = msg.content ?? ""; break; }
    messages.push({ role: "assistant", content: msg.content ?? null, tool_calls: msg.tool_calls });
    for (const call of msg.tool_calls.slice(0, 4)) {
      const tool = tools.find((t) => t.name === call.function.name);
      let result: unknown = { erreur: "outil inconnu" };
      if (tool) {
        let args: Record<string, string> = {};
        try { args = JSON.parse(call.function.arguments || "{}"); } catch { /* empty */ }
        result = await readAsPerson(c, tool.path(args));
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: scrubMail(JSON.stringify(result)).slice(0, 7000) });
    }
  }

  await db.execute(sql`INSERT INTO assistant_usage (user_id, day, messages, tokens) VALUES (${user.id}, current_date, 1, ${tokens})
    ON CONFLICT (user_id, day) DO UPDATE SET messages = assistant_usage.messages + 1, tokens = assistant_usage.tokens + ${tokens}`);

  // Buttons: only pages of the same application.
  const buttons: { label: string; to: string }[] = [];
  const text = reply.replace(/\[\[([^|\]]{1,60})\|([^\]]{1,120})\]\]/g, (_m, label: string, to: string) => {
    const path = to.trim();
    if (buttons.length < 3 && pathAllowed(app, path)) buttons.push({ label: label.trim(), to: path });
    return "";
  }).trim();
  return c.json({ reply: text || (lang === "en" ? "Sorry, I could not answer. Please try again." : "Désolé, je n'ai pas pu répondre. Réessayez."), buttons });
});

/** One GET through the API as the signed-in person; errors come back as a short word for the model. */
async function readAsPerson(c: Context<AppEnv>, path: string) {
  const url = new URL(`/api/v1${path}`, c.req.url);
  const headers = new Headers();
  for (const h of ["cookie", "authorization", "user-agent", "cf-connecting-ip", "accept-language"]) {
    const v = c.req.header(h);
    if (v) headers.set(h, v);
  }
  try {
    const res = await internalHandler()(new Request(url, { method: "GET", headers }), c.env, c.executionCtx as never);
    const data = await res.json().catch(() => null);
    if (!res.ok) return { erreur: (data as { error?: string } | null)?.error ?? `statut ${res.status}` };
    return trim(data);
  } catch (e) {
    console.error("assistant: read failed", path, (e as Error).message);
    return { erreur: "lecture impossible" };
  }
}

/* ---------------- ADMIN › Assistant NOHIVO ---------------- */

adminAssistantRoutes.get("/", async (c) => {
  requirePermission(c, "security.read", "security.manage", "stats.read");
  const s = await settings(c.var.db);
  const [today] = await c.var.db.execute(sql`SELECT coalesce(sum(messages), 0)::int AS messages, coalesce(sum(tokens), 0)::int AS tokens,
      count(*)::int AS people FROM assistant_usage WHERE day = current_date`);
  const days = await c.var.db.execute(sql`SELECT to_char(day, 'YYYY-MM-DD') AS day, sum(messages)::int AS messages, sum(tokens)::int AS tokens,
      count(*)::int AS people FROM assistant_usage WHERE day > current_date - 14 GROUP BY day ORDER BY day DESC`);
  return c.json({ settings: s, keySet: Boolean(c.env.OPENAI_API_KEY), models: MODELS, today, days });
});

adminAssistantRoutes.put("/", async (c) => {
  const admin = requirePermission(c, "security.manage");
  const input = await parseBody(c, z.object({
    enabled: z.boolean(), dailyPerUser: z.number().int().min(1).max(1000), dailyTotal: z.number().int().min(1).max(1_000_000), model: z.enum(MODELS),
  }));
  const before = await settings(c.var.db);
  await setSetting(c.var.db, "assistant", input, admin.id);
  await audit(c, "assistant.settings", "setting", null, { before, after: input });
  return c.json({ ok: true });
});
