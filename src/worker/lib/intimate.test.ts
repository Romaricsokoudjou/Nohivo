import { describe, expect, it } from "vitest";
import { adultOpen, ageOn, closedAdultCodes } from "./intimate";

describe("NOHIVO LINGERIE rules", () => {
  it("counts the age to the day", () => {
    const today = new Date(Date.UTC(2026, 11, 23));
    expect(ageOn("2008-12-23", today)).toBe(18);
    expect(ageOn("2008-12-24", today)).toBe(17);
    expect(ageOn("1990-02-30", today)).toBeNull();
    expect(ageOn("abc", today)).toBeNull();
  });
  it("opens adult categories only in the countries the administration opened", () => {
    const rules = { CM: { adult: true, closed: ["lingerie-gourmandises"] }, GA: { adult: false } };
    expect(adultOpen(rules, "cm", "lingerie-sextoys")).toBe(true);
    expect(adultOpen(rules, "CM", "lingerie-gourmandises")).toBe(false);
    expect(adultOpen(rules, "GA", "lingerie-sextoys")).toBe(false);
    expect(adultOpen(rules, "CA", "lingerie-sextoys")).toBe(false);
    expect(adultOpen(rules, null, "lingerie-sextoys")).toBe(false);
  });
  it("closes every adult category until the age is confirmed", () => {
    const rules = { CM: { adult: true } };
    const codes = ["lingerie-jeux", "lingerie-sextoys"];
    expect(closedAdultCodes(rules, "CM", false, codes)).toEqual(codes);
    expect(closedAdultCodes(rules, "CM", true, codes)).toEqual([]);
    expect(closedAdultCodes(rules, "GA", true, codes)).toEqual(codes);
  });
});
