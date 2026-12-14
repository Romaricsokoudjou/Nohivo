import { describe, expect, it } from "vitest";
import { findCity, mergePlaceAi, mergeProAi, parsePlaceRules, parseProRules, type ProVocab } from "./smartDomains";

const cities = [
  { id: "dla", name: "Douala", country: "CM" },
  { id: "yde", name: "Yaoundé", country: "CM" },
  { id: "kribi", name: "Kribi", country: "CM" },
  { id: "abj", name: "Abidjan", country: "CI" },
];
const vocab: ProVocab = {
  cities,
  trades: [
    { slug: "plombier", names: ["Plombier", "Plumber"], keywords: ["fuite", "robinet"] },
    { slug: "installateur-sanitaires", names: ["Installateur sanitaires"], keywords: [] },
    { slug: "mecanicien-automobile", names: ["Mécanicien automobile", "Car mechanic"], keywords: ["garage"] },
    { slug: "coiffeuse", names: ["Coiffeuse", "Hairdresser"], keywords: ["tresses"] },
    { slug: "coiffeur", names: ["Coiffeur", "Barber"], keywords: [] },
    { slug: "reparateur-refrigerateurs", names: ["Réparateur de réfrigérateurs"], keywords: [] },
    { slug: "technicien-climatisation", names: ["Technicien climatisation"], keywords: ["clim"] },
  ],
};

describe("cities", () => {
  it("finds a city written with or without accents, and one typo in a long name", () => {
    expect(findCity("hotel a yaounde", cities)?.id).toBe("yde");
    expect(findCity("plombier douala", cities)?.id).toBe("dla");
    expect(findCity("appart a abidjen", cities)?.id).toBe("abj");
    expect(findCity("plombier pas cher", cities)).toBeNull();
  });
});

describe("pro", () => {
  it("reads the trade, the city and at home", () => {
    const r = parseProRules("Plombier à Douala qui se déplace", vocab).criteria;
    expect(r.trades).toEqual(["plombier"]);
    expect(r.cityId).toBe("dla");
    expect(r.atHome).toBe(true);
  });
  it("understands a need without the trade's name", () => {
    expect(parseProRules("quelqu'un pour réparer mon frigo", vocab).criteria.trades).toEqual(["reparateur-refrigerateurs"]);
    expect(parseProRules("faire mes tresses à Yaoundé", vocab).criteria.trades).toContain("coiffeuse");
    expect(parseProRules("ma clim ne refroidit plus", vocab).criteria.trades).toEqual(["technicien-climatisation"]);
  });
  it("corrects a spelling mistake", () => {
    const r = parseProRules("plonbier pas cher", vocab);
    expect(r.criteria.trades).toEqual(["plombier"]);
    expect(r.corrected).toBe("plombier pas cher");
    expect(r.criteria.keywords).not.toContain("cher");
  });
  it("keeps from the AI only known trades and a city written in the phrase", () => {
    const rules = parseProRules("quelqu'un pour mon véhicule à Kribi", vocab).criteria;
    const merged = mergeProAi("quelqu'un pour mon véhicule à Kribi", rules, { trades: ["mecanicien-automobile", "astronaute"], city: "Douala" }, vocab);
    expect(merged.trades).toEqual(["mecanicien-automobile"]);
    expect(merged.cityId).toBe("kribi");
  });
});

describe("place", () => {
  it("reads type, equipment, city, guests and price", () => {
    const r = parsePlaceRules("Appart climatisé avec piscine à Kribi pour 4 personnes moins de 30 000", { cities }).criteria;
    expect(r.type).toBe("apartment");
    expect(r.amenities).toEqual(expect.arrayContaining(["air_conditioning", "pool"]));
    expect(r.cityId).toBe("kribi");
    expect(r.guests).toBe(4);
    expect(r.maxPrice).toBe(30000);
  });
  it("understands « pas chère » in the feminine and « pas cher »", () => {
    expect(parsePlaceRules("chambre pas chère à Douala", { cities }).criteria.cheap).toBe(true);
    expect(parsePlaceRules("hotel pas cher", { cities }).criteria.cheap).toBe(true);
    expect(parsePlaceRules("villa vue mer", { cities }).criteria).toMatchObject({ type: "villa", amenities: ["sea_view"] });
  });
  it("keeps from the AI only what the phrase says", () => {
    const raw = "un endroit calme pour un couple a yaounde";
    const rules = parsePlaceRules(raw, { cities }).criteria;
    const merged = mergePlaceAi(raw, rules, { type: "hotel", amenities: ["pool", "wifi"], guests: 2, maxPrice: 50000, city: "Yaoundé" }, { cities });
    expect(merged.type).toBe("hotel");
    expect(merged.amenities).toBeUndefined();
    expect(merged.maxPrice).toBeUndefined();
    expect(merged.guests).toBe(2);
    expect(merged.cityId).toBe("yde");
  });
});
