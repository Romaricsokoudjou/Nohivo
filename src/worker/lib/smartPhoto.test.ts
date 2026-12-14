import { describe, expect, it } from "vitest";
import { isPhotoDataUri, photoCriteria } from "./smartPhoto";
import type { ShopVocab } from "./smartQuery";

const vocab: ShopVocab = {
  categories: [
    { code: "samsung", parent: null, fr: "Samsung", en: "Samsung" },
    { code: "audio", parent: null, fr: "Audio et écouteurs", en: "Audio and earphones" },
    { code: "iphone", parent: null, fr: "iPhone", en: "iPhone" },
  ],
  brands: [{ code: "apple", name: "Apple" }, { code: "samsung", name: "Samsung" }, { code: "other", name: "Autre marque" }],
  synonyms: [],
  words: ["samsung", "galaxy", "iphone", "pro", "max", "ecouteurs"],
};

describe("photo search", () => {
  it("accepts only small photos in a known format", () => {
    expect(isPhotoDataUri("data:image/jpeg;base64,/9j/4AAQSkZJRg==")).toBe(true);
    expect(isPhotoDataUri("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(isPhotoDataUri("data:image/jpeg;base64,<script>")).toBe(false);
    expect(isPhotoDataUri(`data:image/jpeg;base64,${"A".repeat(1_400_001)}`)).toBe(false);
  });

  it("keeps only what the catalogue knows", () => {
    const r = photoCriteria({ product: true, category: "samsung", brand: "samsung", model: "galaxy a17", color: "noir", query: "Samsung Galaxy A17 noir" }, vocab)!;
    expect(r.product).toBe(true);
    expect(r.phrase).toBe("samsung galaxy a17 noir");
    expect(r.criteria.brand).toBe("samsung");
    expect(r.criteria.categories).toContain("samsung");
    const odd = photoCriteria({ product: true, category: "spaceships", brand: "acme", query: "ecouteurs sans fil blancs" }, vocab)!;
    expect(odd.criteria.brand).toBeUndefined();
    expect(odd.criteria.categories ?? []).not.toContain("spaceships");
  });

  it("says when the photo shows no device", () => {
    expect(photoCriteria({ product: false }, vocab)).toMatchObject({ product: false, phrase: "" });
    expect(photoCriteria({ product: true }, vocab)).toBeNull();
  });
});
