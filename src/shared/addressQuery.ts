/**
 * NOHIVO SMART SEARCH, step 5: addresses typed the way people give them in Cameroon and around
 * (« en face de la pharmacie du centre », « carref Ndokoti », « derrière total bonamoussadi »).
 *
 * Pure and shared by the worker (NOHIVO's places, the map provider) and the app (Google suggestions):
 * it keeps the landmark to look for and the way the client places themselves from it, which the driver or
 * the rider still needs to read. Nothing is invented: words are only removed or spelled out.
 */

export interface AddressReading {
  /** What to look for on the map (« pharmacie du centre akwa »). */
  core: string;
  /** How the client places themselves from it, ready to show (« En face de »), when they said it. */
  relation: string | null;
  /** True when the core differs from what was typed. */
  changed: boolean;
}

export function normalizeAddress(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’`]/g, " ")
    .replace(/[^a-z0-9,.\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Short forms written in messages and what they stand for. */
const SHORT: [RegExp, string][] = [
  [/\b(carref|carrf|carr|crf|karfour|carefour|carrefoure)\b\.?/g, "carrefour"],
  [/\b(pharma|phcie|pharm|farmacie)\b\.?/g, "pharmacie"],
  [/\b(hosto|hopi|hop|hopitale|hospital)\b\.?/g, "hopital"],
  [/\b(stat|station essence|station service|stations? total)\b/g, "station"],
  [/\b(rond point|rondpoint|rd pt|rdpt)\b/g, "rond-point"],
  [/\b(bd|blvd|boul)\b\.?/g, "boulevard"],
  [/\b(av)\b\.?/g, "avenue"],
  [/\b(rte)\b\.?/g, "route"],
  [/\b(ets)\b\.?/g, "etablissements"],
  [/\b(st)\b\.?(?= [a-z])/g, "saint"],
  [/\b(ste)\b\.?(?= [a-z])/g, "sainte"],
  [/\b(univ|fac)\b\.?/g, "universite"],
  [/\b(sup)\b\.?/g, "supermarche"],
  [/\b(qtier|qrt|qt|quart)\b\.?/g, "quartier"],
];

/** Ways of placing oneself from a landmark, longest first, with the words shown to the driver. */
const RELATIONS: [RegExp, { fr: string; en: string }][] = [
  [/^(juste )?(en face de la|en face du|en face des|en face de|en face d|en face|face a la|face au|face aux|face a|face)\b/, { fr: "En face de", en: "Opposite" }],
  [/^(juste )?(derriere la|derriere le|derriere les|derriere l|derriere)\b/, { fr: "Derrière", en: "Behind" }],
  [/^(juste )?(a cote de la|a cote du|a cote des|a cote de|a cote d|a cote|cote)\b/, { fr: "À côté de", en: "Next to" }],
  [/^(juste )?(non loin de la|non loin du|non loin de|pas loin de la|pas loin du|pas loin de|pres de la|pres du|pres des|pres de|pres d|pres)\b/, { fr: "Près de", en: "Near" }],
  [/^(juste )?(apres la|apres le|apres les|apres l|apres)\b/, { fr: "Après", en: "After" }],
  [/^(juste )?(avant la|avant le|avant les|avant l|avant)\b/, { fr: "Avant", en: "Before" }],
  [/^(juste )?(devant la|devant le|devant les|devant l|devant)\b/, { fr: "Devant", en: "In front of" }],
  [/^(a l entree de la|a l entree du|a l entree de|entree de la|entree du|entree de|entree)\b/, { fr: "Entrée de", en: "Entrance of" }],
  [/^(au niveau de la|au niveau du|au niveau de|niveau)\b/, { fr: "Au niveau de", en: "At" }],
  [/^(opposite|behind|next to|near|in front of)\b/, { fr: "Près de", en: "Near" }],
];

/** Words that only lead to the place (« je suis à », « vers ») and never belong to its name. */
const LEAD = /^(je suis |on est |nous sommes |je pars de |je vais a |je vais au |je vais |aller a |aller au |direction |vers le |vers la |vers l |vers |chez |au |a la |a l |aux |a |le |la |les |l )+/;

/**
 * Reads an address: spells out the short forms, takes off the words of direction and keeps the landmark.
 * The first way of placing oneself that the client wrote is kept for the driver.
 */
export function readAddress(raw: string, lang: "fr" | "en" = "fr"): AddressReading {
  const typed = normalizeAddress(raw);
  let text = ` ${typed} `;
  for (const [re, to] of SHORT) text = text.replace(re, to);
  let relation: string | null = null;
  const parts: string[] = [];
  for (let seg of text.split(/\s*[,;]\s*|\s+-\s+|\s+\/\s+/)) {
    seg = seg.trim().replace(/\.$/, "");
    for (let i = 0; i < 3; i++) {
      const before = seg;
      seg = seg.replace(LEAD, "").trim();
      const hit = RELATIONS.find(([re]) => re.test(seg));
      if (hit) {
        relation ??= lang === "en" ? hit[1].en : hit[1].fr;
        seg = seg.replace(hit[0], "").trim();
      }
      if (seg === before) break;
    }
    seg = seg.replace(/^(quartier|lieu dit|lieudit)\s+/, "").trim();
    if (seg) parts.push(seg);
  }
  const core = parts.join(" ").split(" ").slice(0, 8).join(" ").trim() || typed;
  return { core, relation, changed: core !== typed };
}
