import { describe, expect, it } from "vitest";
import { compareModel, correctSpelling, extractPrices, mergeAiCriteria, normalize, parseJsonObject, parseShopRules, worthAskingAi, type ShopVocab } from "./smartQuery";

const vocab: ShopVocab = {
  categories: [
    { code: "iphone", parent: null, fr: "iPhone", en: "iPhone" }, { code: "iphone-pro", parent: "iphone", fr: "iPhone Pro et Pro Max", en: "iPhone Pro and Pro Max" },
    { code: "samsung", parent: null, fr: "Samsung", en: "Samsung" }, { code: "smartphones", parent: null, fr: "Smartphones autres marques", en: "Other smartphones" },
    { code: "laptops", parent: null, fr: "Ordinateurs portables", en: "Laptops" }, { code: "laptops-gaming", parent: "laptops", fr: "Gaming", en: "Gaming" },
    { code: "macbook", parent: null, fr: "MacBook", en: "MacBook" }, { code: "desktops", parent: null, fr: "Ordinateurs de bureau", en: "Desktop computers" },
    { code: "earbuds", parent: "audio", fr: "Écouteurs sans fil", en: "Wireless earbuds" }, { code: "audio", parent: null, fr: "Audio et écouteurs", en: "Audio and earphones" },
    { code: "ipad", parent: null, fr: "iPad", en: "iPad" }, { code: "samsung-tablets", parent: null, fr: "Tablettes Samsung", en: "Samsung tablets" },
    { code: "tablets", parent: null, fr: "Autres tablettes", en: "Other tablets" },
  ],
  brands: [{ code: "apple", name: "Apple" }, { code: "samsung", name: "Samsung" }, { code: "tecno", name: "Tecno" }, { code: "hp", name: "HP" }, { code: "other", name: "Autre marque" }],
  synonyms: [
    { term: "tel", expandsTo: "telephone" }, { term: "phone", expandsTo: "telephone" }, { term: "ordi", expandsTo: "ordinateur" },
    { term: "laptop", expandsTo: "ordinateur portable" }, { term: "promax", expandsTo: "pro max" }, { term: "galaxy", expandsTo: "samsung" },
  ],
  words: ["iphone", "pro", "max", "samsung", "galaxy", "ultra", "macbook", "air", "tecno", "camon", "spark", "airpods", "ordinateurs", "portables", "apple"],
};

describe("normalize", () => {
  it("removes accents and joins thousands", () => {
    expect(normalize("Téléphone à 300.000 FCFA")).toBe("telephone a 300000 fcfa");
    expect(normalize("Galaxy S26+")).toBe("galaxy s26 plus");
  });
});

describe("prices", () => {
  it("reads budgets written in many ways", () => {
    expect(extractPrices("telephone moins de 300k").maxPrice).toBe(300000);
    expect(extractPrices("telephone moins de 300 000 fcfa").maxPrice).toBe(300000);
    expect(extractPrices("budget 1,5 million").maxPrice).toBe(1500000);
    expect(extractPrices("entre 100k et 200k").minPrice).toBe(100000);
    expect(extractPrices("entre 100k et 200k").maxPrice).toBe(200000);
    expect(extractPrices("iphone a 450000 f").maxPrice).toBe(450000);
  });
  it("does not take a model number for a price", () => {
    expect(extractPrices("iphone 15 pro").maxPrice).toBeUndefined();
    expect(extractPrices("samsung a 15").maxPrice).toBeUndefined();
  });
});

describe("rules", () => {
  it("understands a model with its storage", () => {
    const { criteria } = parseShopRules("iPhone 15 Pro Max 256go noir", vocab);
    expect(criteria.model).toBe("iphone 15 pro max");
    expect(criteria.storage).toBe("256GB");
    expect(criteria.color).toBe("noir");
    expect(criteria.brand).toBe("apple");
    expect(criteria.categories).toContain("iphone");
  });
  it("understands everyday words and camfranglais", () => {
    const { criteria } = parseShopRules("je cherche un tel qui fait de belles photos", vocab);
    expect(criteria.categories).toEqual(expect.arrayContaining(["iphone", "samsung", "smartphones"]));
    expect(criteria.features).toContain("photo");
    expect(criteria.maxPrice).toBeUndefined();
  });
  it("understands a powerful laptop for work", () => {
    const { criteria } = parseShopRules("Je veux un ordinateur portable puissant pour travailler", vocab);
    expect(criteria.categories).toEqual(expect.arrayContaining(["laptops", "macbook"]));
    expect(criteria.categories).not.toContain("desktops");
    expect(criteria.features).toEqual(expect.arrayContaining(["performance", "travail"]));
  });
  it("corrects spelling against the catalogue words", () => {
    const r = parseShopRules("samsumg galaxi s24 ultra", vocab);
    expect(r.corrected).toBe("samsung galaxy s24 ultra");
    expect(r.criteria.brand).toBe("samsung");
    expect(r.criteria.model).toBe("galaxy s24 ultra");
  });
  it("reads RAM apart from storage", () => {
    const { criteria } = parseShopRules("laptop 16go ram 512 go", vocab);
    expect(criteria.ram).toBe("16GB");
    expect(criteria.storage).toBe("512GB");
  });
  it("does not invent what was not said", () => {
    const { criteria } = parseShopRules("airpods", vocab);
    expect(criteria.maxPrice).toBeUndefined();
    expect(criteria.color).toBeUndefined();
    expect(criteria.storage).toBeUndefined();
  });
  it("leaves short words alone", () => {
    expect(correctSpelling("tel hp", vocab)).toBe("tel hp");
  });
});

describe("AI answer", () => {
  it("is asked only for long or unclear phrases", () => {
    expect(worthAskingAi("iphone 16", parseShopRules("iphone 16", vocab).criteria)).toBe(false);
    const raw = "je cherche un truc pour ecouter la musique sans fil";
    expect(worthAskingAi(raw, parseShopRules(raw, vocab).criteria)).toBe(true);
  });
  it("keeps only what the phrase supports", () => {
    const raw = "un truc pour ecouter la musique sans fil";
    const rules = parseShopRules(raw, vocab).criteria;
    const { criteria } = mergeAiCriteria(raw, rules, {
      categories: ["earbuds", "made-up"], brand: "apple", maxPrice: 50000, color: "noir", storage: "128GB", features: ["musique"],
    }, vocab);
    expect(criteria.categories).toEqual(["earbuds"]);
    expect(criteria.brand).toBeUndefined(); // Apple is not in the phrase
    expect(criteria.maxPrice).toBeUndefined(); // no number in the phrase
    expect(criteria.color).toBeUndefined();
    expect(criteria.storage).toBeUndefined();
    expect(criteria.features).toContain("musique");
  });
  it("accepts a budget written in words the rules missed", () => {
    const raw = "telephone samsung pour 150 mille environ";
    const rules = { keywords: [] };
    const { criteria } = mergeAiCriteria(raw, rules, { maxPrice: 150000, brand: "samsung" }, vocab);
    expect(criteria.maxPrice).toBe(150000);
    expect(criteria.brand).toBe("samsung");
  });
  it("refuses a model whose numbers are not in the phrase", () => {
    const { criteria } = mergeAiCriteria("le dernier iphone", { keywords: [] }, { model: "iPhone 17 Pro" }, vocab);
    expect(criteria.model).toBeUndefined();
  });
  it("reads the JSON inside the model's text", () => {
    expect(parseJsonObject('Voici : {"brand":"apple"} merci')).toEqual({ brand: "apple" });
    expect(parseJsonObject("rien")).toBeNull();
    expect(parseJsonObject('Voici les résultats :\n\n```json\n{\n  "categories": ["laptops"], // portables\n  "features": ["travail",],\n}\n```')).toEqual({ categories: ["laptops"], features: ["travail"] });
    expect(parseJsonObject('```json\n{"categories": ["laptops", "macbook"], "features": ["travail"')).toEqual({ categories: ["laptops", "macbook"], features: ["travail"] });
  });
});

describe("model comparison", () => {
  it("never presents a close model as the one asked for", () => {
    expect(compareModel("iphone 15 pro max", "iPhone 15 Pro Max iPhone 15 Pro Max")).toBe("exact");
    expect(compareModel("iphone 15 pro max", "iPhone 15 Pro")).toBe("close");
    expect(compareModel("iphone 15 pro", "iPhone 15 Pro Max")).toBe("close");
    expect(compareModel("iphone 15", "iPhone 15 Plus")).toBe("close");
    expect(compareModel("galaxy s24 ultra", "Samsung Galaxy S24 Ultra")).toBe("exact");
    expect(compareModel("galaxy s24 ultra", "MacBook Air")).toBe("other");
  });
});

describe("local ways of writing", () => {
  it("knows « ifone » and « portable »", () => {
    expect(parseShopRules("ifone 16", vocab).criteria.model).toBe("iphone 16");
    expect(parseShopRules("ordi portable", vocab).criteria.categories).toEqual(expect.arrayContaining(["laptops", "macbook"]));
    expect(parseShopRules("ordi portable", vocab).criteria.categories).not.toContain("iphone");
    expect(parseShopRules("un bon portable samsung", vocab).criteria.categories).toContain("samsung");
  });
  it("reads a bare storage number after a model", () => {
    const { criteria } = parseShopRules("s26 ultra 512", vocab);
    expect(criteria.model).toBe("s26 ultra");
    expect(criteria.storage).toBe("512GB");
  });
  it("understands « pas chère » in the feminine like « pas cher »", () => {
    expect(parseShopRules("tablette pas chère", vocab).criteria.features).toContain("prix bas");
    expect(parseShopRules("laptop pas trop cher", vocab).criteria.features).toContain("prix bas");
  });
});
