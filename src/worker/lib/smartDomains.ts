/**
 * NOHIVO SMART SEARCH — understanding of phrases for the professionals (PRO) and the lodgings (PLACE).
 * Pure functions, like smartQuery.ts: rules first, then a check of what the AI proposed. Nothing that the
 * phrase does not say is kept (no city, price or equipment is invented).
 */
import { STOP, correctSpelling, editDistance, extractPrices, normalize } from "./smartQuery";

export interface CityRef { id: string; name: string; country: string }

/* ------------------------------------------------------------------ */
/* Cities                                                              */
/* ------------------------------------------------------------------ */

/** The city written in the phrase (« à Douala », « yaounde »), the user's country first when a name exists twice. */
export function findCity(q: string, cities: CityRef[], country?: string): CityRef | null {
  const text = ` ${q} `;
  const found = cities
    .map((c) => ({ c, n: normalize(c.name) }))
    .filter(({ n }) => n.length >= 3 && text.includes(` ${n} `))
    .sort((a, b) => b.n.length - a.n.length || Number(b.c.country === country) - Number(a.c.country === country));
  if (found.length) return found[0].c;
  // One spelling mistake in a long city name (« douela », « yaounder »).
  for (const word of q.split(" ").filter((w) => w.length >= 6)) {
    const near = cities.filter((c) => !normalize(c.name).includes(" ") && editDistance(word, normalize(c.name)) === 1);
    if (near.length) return near.find((c) => c.country === country) ?? near[0];
  }
  return null;
}

const removeWords = (q: string, words: string) => ` ${q} `.replace(` ${words} `, " ").trim();

/* ------------------------------------------------------------------ */
/* PRO                                                                 */
/* ------------------------------------------------------------------ */

export interface TradeRef { slug: string; names: string[]; keywords: string[] }
export interface ProVocab { trades: TradeRef[]; cities: CityRef[] }

export interface ProCriteria {
  trades?: string[];
  cityId?: string;
  cityName?: string;
  atHome?: boolean;
  verified?: boolean;
  keywords: string[];
}

/** Everyday words of a need and the trades that answer it. */
const NEEDS: [RegExp, string[]][] = [
  [/\b(plomberie|fuite|robinet|tuyau|canalisation|wc|toilettes?|evier|bouche)\b/, ["plombier", "installateur-sanitaires"]],
  [/\b(electricite|courant|disjoncteur|prise|cablage|coupure)\b/, ["electricien-batiment", "technicien-maintenance-electrique"]],
  [/\b(clim|climatiseur|climatisation|split)\b/, ["technicien-climatisation"]],
  [/\b(frigo|refrigerateur|congelateur)\b/, ["reparateur-refrigerateurs"]],
  [/\b(coiffure|tresses?|tissage|meches|cheveux|nattes)\b/, ["coiffeuse", "coiffeur"]],
  [/\b(barbe|degrade)\b/, ["barbier"]],
  [/\b(menage|nettoyer|nettoyage|femme de menage)\b/, ["menage-domicile", "nettoyage-professionnel"]],
  [/\b(garder|garde|bebe|enfants?)\b/, ["nounou", "baby-sitter", "garde-enfants"]],
  [/\b(voiture|moteur|garage|vidange|auto)\b/, ["mecanicien-automobile"]],
  [/\b(moto|mototaxi)\b/, ["reparateur-motos"]],
  [/\b(pneu|crevaison|roue)\b/, ["vulcanisateur"]],
  [/\b(ordinateur|pc|laptop)\b/, ["reparateur-ordinateurs-electronique", "technicien-informatique"]],
  [/\b(telephone|ecran casse|android)\b/, ["reparateur-android"]],
  [/\b(site web|site internet)\b/, ["developpeur-web"]],
  [/\b(application|appli)\b/, ["developpeur-applications"]],
  [/\b(camera|cameras|videosurveillance)\b/, ["installateur-cameras"]],
  [/\b(wifi|internet|starlink)\b/, ["installateur-wifi", "installateur-starlink-internet"]],
  [/\b(solaire|panneaux?)\b/, ["installateur-panneaux-solaires"]],
  [/\b(groupe electrogene|generateur)\b/, ["technicien-groupes-electrogenes"]],
  [/\b(peinture|peindre)\b/, ["peintre-batiment"]],
  [/\b(carrelage|carreaux)\b/, ["carreleur"]],
  [/\b(serrure|cle|porte bloquee)\b/, ["serrurier"]],
  [/\b(robe|couture|habits?|pagne)\b/, ["couturier", "tailleur"]],
  [/\b(maquillage|make up)\b/, ["maquilleur"]],
  [/\b(ongles|manucure|pedicure)\b/, ["prothesiste-ongulaire"]],
  [/\b(massage)\b/, ["masseur-bien-etre"]],
  [/\b(sport|musculation|maigrir)\b/, ["coach-sportif"]],
  [/\b(photos?|shooting)\b/, ["photographe"]],
  [/\b(video|film)\b/, ["videaste"]],
  [/\b(mariage|anniversaire|evenement|fete)\b/, ["organisateur-evenements", "decorateur-evenementiel", "traiteur"]],
  [/\b(cours|repetition|maths|devoirs)\b/, ["repetiteur", "enseignant-a-domicile"]],
  [/\b(demenager|demenagement)\b/, ["demenagement"]],
  [/\b(jardin|gazon|pelouse)\b/, ["jardinier"]],
  [/\b(forage|puits)\b/, ["technicien-forage"]],
  [/\b(chauffe eau)\b/, ["installateur-chauffe-eau"]],
  [/\b(cuisine|cuisinier|plats?)\b/, ["cuisinier-a-domicile"]],
  [/\b(repassage|repasser)\b/, ["repassage"]],
  [/\b(lessive|linge)\b/, ["blanchisserie"]],
];

export function parseProRules(raw: string, vocab: ProVocab, country?: string): { criteria: ProCriteria; corrected: string | null } {
  const base = normalize(raw);
  const words = new Set<string>();
  for (const t of vocab.trades) for (const n of [...t.names, ...t.keywords]) normalize(n).split(" ").forEach((w) => w.length >= 4 && words.add(w));
  const fixed = correctSpelling(base, { categories: [], brands: [], synonyms: [], words: [...words] });
  const corrected = fixed !== base && base.split(" ").some((w, i) => w !== fixed.split(" ")[i] && words.has(fixed.split(" ")[i])) ? fixed : null;
  const criteria: ProCriteria = { keywords: [] };
  const known = new Set(vocab.trades.map((t) => t.slug));

  // The city is read on the phrase as written: a city name must not be « corrected » into a trade word.
  const city = findCity(base, vocab.cities, country);
  let q = city ? removeWords(fixed, normalize(city.name)) : fixed;
  if (city) { criteria.cityId = city.id; criteria.cityName = city.name; }
  if (/\b(a domicile|chez moi|a la maison|se deplace|deplacement)\b/.test(q)) criteria.atHome = true;
  if (/\b(verifie|certifie|serieux|de confiance)\b/.test(q)) criteria.verified = true;

  const trades = new Set<string>();
  // The trade named in the phrase (« plombier », « mécanicien automobile »), whole name first.
  for (const t of vocab.trades) {
    for (const name of t.names.map(normalize)) {
      if (name.length >= 4 && ` ${q} `.includes(` ${name} `)) trades.add(t.slug);
    }
  }
  if (!trades.size) {
    // A need in everyday words (« frigo », « fuite », « tresses »).
    const needs = new Set<string>();
    for (const [re, slugs] of NEEDS) if (re.test(q)) slugs.forEach((s) => known.has(s) && needs.add(s));
    // The trade's keywords and the first word of its name; a first word shared by many trades
    // (« technicien », « réparateur ») only narrows what the need already says.
    const heads = new Map<string, number>();
    for (const t of vocab.trades) { const h = normalize(t.names[0] ?? "").split(" ")[0]; heads.set(h, (heads.get(h) ?? 0) + 1); }
    const precise = new Set<string>();
    const broad = new Set<string>();
    for (const t of vocab.trades) {
      const head = normalize(t.names[0] ?? "").split(" ")[0];
      if (head.length >= 5 && ` ${q} `.includes(` ${head} `)) ((heads.get(head) ?? 0) >= 3 ? broad : precise).add(t.slug);
      if (t.keywords.some((k) => normalize(k).split(" ").some((w) => w.length >= 4 && ` ${q} `.includes(` ${w} `)))) precise.add(t.slug);
    }
    const narrowed = [...needs].filter((s) => broad.has(s) || precise.has(s));
    const pick = narrowed.length ? narrowed : needs.size ? [...needs, ...precise] : precise.size ? [...precise] : [...broad];
    pick.forEach((s) => trades.add(s));
  }
  if (trades.size) criteria.trades = [...trades].slice(0, 6);
  criteria.keywords = q.replace(CHEAP_WORDS, " ").split(" ").filter((w) => w.length >= 3).slice(0, 10);
  return { criteria, corrected };
}

export function proPrompt(vocab: ProVocab): string {
  return [
    "Tu lis une recherche de prestataire de services au Cameroun (français, anglais, camfranglais, fautes possibles).",
    "Réponds seulement par un objet JSON sur une ligne, sans texte avant ni après, avec les champs utiles parmi :",
    '{"trades":["slug"],"city":"nom de ville","atHome":true,"corrected":"phrase corrigée"}',
    "Règles : n'invente rien, omets ce que la phrase ne dit pas. trades : 1 à 3 métiers de la liste qui répondent au besoin.",
    `Métiers : ${vocab.trades.map((t) => `${t.slug}=${t.names[0]}`).join("; ")}.`,
  ].join("\n");
}

export function mergeProAi(raw: string, rules: ProCriteria, ai: Record<string, unknown>, vocab: ProVocab, country?: string): ProCriteria {
  const q = normalize(raw);
  const out: ProCriteria = { ...rules, keywords: [...rules.keywords] };
  const known = new Set(vocab.trades.map((t) => t.slug));
  if (!out.trades && Array.isArray(ai.trades)) {
    const list = ai.trades.filter((t): t is string => typeof t === "string" && known.has(t)).slice(0, 3);
    if (list.length) out.trades = list;
  }
  if (!out.cityId && typeof ai.city === "string") {
    // The city must be written in the phrase.
    const c = findCity(normalize(ai.city), vocab.cities, country);
    if (c && findCity(q, [c], country)) { out.cityId = c.id; out.cityName = c.name; }
  }
  if (ai.atHome === true && /\b(domicile|chez moi|maison|deplace)\b/.test(q)) out.atHome = true;
  return out;
}

/* ------------------------------------------------------------------ */
/* PLACE                                                               */
/* ------------------------------------------------------------------ */

export const PLACE_TYPES = ["hotel", "residence", "apartment", "studio", "villa", "house", "guesthouse", "lodge", "hostel"] as const;
export const PLACE_AMENITIES = [
  "wifi", "air_conditioning", "parking", "pool", "restaurant", "security", "hot_water", "kitchen", "tv", "gym", "cleaning",
  "reception_24h", "breakfast", "airport_shuttle", "laundry", "generator", "balcony", "sea_view", "family", "pets", "accessible", "workspace",
] as const;

export interface PlaceCriteria {
  type?: string;
  amenities?: string[];
  cityId?: string;
  cityName?: string;
  guests?: number;
  minPrice?: number;
  maxPrice?: number;
  /** « pas cher », « pas chère », « bon marché »: cheapest first. */
  cheap?: boolean;
  /** Words that say the client wants a place to sleep (« chambre », « dormir », « nuit »). */
  stay?: boolean;
  keywords: string[];
}

export const CHEAP_WORDS = /\b(pas (trop )?cheres?|pas (trop )?chers?|moins cheres?|moins chers?|bon marche|cheap|petits? prix|abordables?|economiques?)\b/;

const STAY_WORDS = /\b(chambres?|logements?|hebergements?|sejours?|dormir|nuits?|nuitees?|loger|louer|location|room|stay)\b/;
const PLACE_STOP = new Set(["avec", "pour", "dans", "sans", "une", "des", "les", "personnes", "personne", "par", "nuit", "calme", "propre", "bien", "bon", "bonne"]);

const TYPE_WORDS: [RegExp, string][] = [
  [/\b(auberge de jeunesse|hostel)\b/, "hostel"], [/\b(hotels?|hotel)\b/, "hotel"], [/\b(residences?|residence hoteliere)\b/, "residence"],
  [/\b(appartements?|appart|apparts|flat|apartment)\b/, "apartment"], [/\b(studios?)\b/, "studio"], [/\b(villas?)\b/, "villa"],
  [/\b(maison d hotes|chambre d hotes|guesthouse|auberge)\b/, "guesthouse"], [/\b(maisons?|house)\b/, "house"], [/\b(lodge|campement)\b/, "lodge"],
];
const AMENITY_WORDS: [RegExp, string][] = [
  [/\b(wifi|wi fi|internet|connexion)\b/, "wifi"], [/\b(clim|climatise|climatisee|climatisation|air conditionne)\b/, "air_conditioning"],
  [/\b(parking|garage)\b/, "parking"], [/\b(piscine|pool)\b/, "pool"], [/\b(restaurant|resto)\b/, "restaurant"],
  [/\b(securise|securisee|securite|gardien|vigile)\b/, "security"], [/\b(eau chaude)\b/, "hot_water"], [/\b(cuisine|kitchen)\b/, "kitchen"],
  [/\b(tele|tv|television|canal)\b/, "tv"], [/\b(salle de sport|gym|fitness)\b/, "gym"], [/\b(menage)\b/, "cleaning"],
  [/\b(reception 24h|24h 24)\b/, "reception_24h"], [/\b(petit dejeuner|petit dej|breakfast)\b/, "breakfast"],
  [/\b(navette|aeroport)\b/, "airport_shuttle"], [/\b(laverie|lessive|linge)\b/, "laundry"], [/\b(groupe electrogene|generateur|groupe)\b/, "generator"],
  [/\b(balcon|terrasse)\b/, "balcony"], [/\b(vue mer|vue sur la mer|bord de mer|plage)\b/, "sea_view"], [/\b(famille|enfants)\b/, "family"],
  [/\b(animaux|chien|chat)\b/, "pets"], [/\b(handicape|fauteuil roulant|accessible)\b/, "accessible"], [/\b(bureau|teletravail|travailler)\b/, "workspace"],
];

export function parsePlaceRules(raw: string, vocab: { cities: CityRef[] }, country?: string): { criteria: PlaceCriteria; corrected: string | null } {
  let q = normalize(raw);
  const criteria: PlaceCriteria = { keywords: [] };
  const prices = extractPrices(q);
  q = prices.rest;
  if (prices.minPrice !== undefined) criteria.minPrice = prices.minPrice;
  if (prices.maxPrice !== undefined) criteria.maxPrice = prices.maxPrice;
  const guests = /\b(?:pour\s)?(\d{1,2})\s?(?:personnes|personne|pers|adultes|people|persons|places)\b/.exec(q);
  if (guests) { criteria.guests = Math.min(50, Number(guests[1])); q = q.replace(guests[0], " "); }
  else if (/\b(couple|a deux|pour deux)\b/.test(q)) criteria.guests = 2;
  if (CHEAP_WORDS.test(q)) { criteria.cheap = true; q = q.replace(CHEAP_WORDS, " "); }
  q = q.replace(/\s+/g, " ").trim();
  const city = findCity(q, vocab.cities, country);
  if (city) { criteria.cityId = city.id; criteria.cityName = city.name; q = removeWords(q, normalize(city.name)); }
  const type = TYPE_WORDS.find(([re]) => re.test(q));
  if (type) { criteria.type = type[1]; q = q.replace(type[0], " "); }
  const amenities = AMENITY_WORDS.filter(([re]) => re.test(q));
  if (amenities.length) criteria.amenities = [...new Set(amenities.map(([, a]) => a))];
  for (const [re] of amenities) q = q.replace(re, " ");
  if (STAY_WORDS.test(q)) { criteria.stay = true; q = q.replace(new RegExp(STAY_WORDS.source, "g"), " "); }
  // What is left: a name or a district (« la falaise », « bonapriso »).
  criteria.keywords = q.split(" ").filter((w) => w.length >= 3 && !STOP.has(w) && !PLACE_STOP.has(w)).slice(0, 10);
  return { criteria, corrected: null };
}

export function placePrompt(): string {
  return [
    "Tu lis une recherche d'hébergement (hôtel, appartement, villa…) en Afrique (français, anglais, camfranglais, fautes possibles).",
    "Réponds seulement par un objet JSON sur une ligne, sans texte avant ni après, avec les champs utiles parmi :",
    '{"type":"apartment","amenities":["pool"],"city":"nom de ville","guests":2,"maxPrice":30000,"corrected":"phrase corrigée"}',
    "Règles : n'invente rien, omets ce que la phrase ne dit pas. Prix par nuit en FCFA (30k = 30000).",
    `type parmi : ${PLACE_TYPES.join(", ")}. amenities parmi : ${PLACE_AMENITIES.join(", ")}.`,
  ].join("\n");
}

export function mergePlaceAi(raw: string, rules: PlaceCriteria, ai: Record<string, unknown>, vocab: { cities: CityRef[] }, country?: string): PlaceCriteria {
  const q = normalize(raw);
  const out: PlaceCriteria = { ...rules, keywords: [...rules.keywords] };
  if (!out.type && typeof ai.type === "string" && (PLACE_TYPES as readonly string[]).includes(ai.type)) out.type = ai.type;
  if (Array.isArray(ai.amenities)) {
    // An equipment is kept only when a word of the phrase points to it.
    const said = new Set(AMENITY_WORDS.filter(([re]) => re.test(q)).map(([, a]) => a));
    const extra = ai.amenities.filter((a): a is string => typeof a === "string" && said.has(a));
    if (extra.length) out.amenities = [...new Set([...(out.amenities ?? []), ...extra])];
  }
  if (!out.cityId && typeof ai.city === "string") {
    const c = findCity(normalize(ai.city), vocab.cities, country);
    if (c && findCity(q, [c], country)) { out.cityId = c.id; out.cityName = c.name; }
  }
  const digits = (n: number) => q.includes(String(n)) || q.includes(`${n / 1000}k`) || q.includes(`${n / 1000} mille`);
  if (out.guests === undefined && typeof ai.guests === "number" && ai.guests > 0 && ai.guests <= 50 && q.includes(String(ai.guests))) out.guests = ai.guests;
  if (out.maxPrice === undefined && typeof ai.maxPrice === "number" && ai.maxPrice >= 1000 && digits(ai.maxPrice)) out.maxPrice = ai.maxPrice;
  return out;
}

/** True when the phrase is long enough for the AI to add something to the rules. */
export function placeOrProWorthAi(raw: string, structured: number): boolean {
  const words = normalize(raw).split(" ").filter((w) => w.length > 2);
  return words.length >= 4 || (words.length >= 2 && structured === 0);
}
