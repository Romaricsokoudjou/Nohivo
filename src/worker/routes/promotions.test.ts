import { describe, expect, it } from "vitest";
import { doualaDay } from "./promotions";

describe("Black Friday day in Douala", () => {
  it("is Friday from Thursday 23:00 UTC to Friday 23:00 UTC", () => {
    expect(doualaDay(new Date("2026-12-24T22:59:00Z")).friday).toBe(false);
    const d = doualaDay(new Date("2026-12-24T23:05:00Z"));
    expect(d.friday).toBe(true);
    expect(d.date).toBe("2026-12-25");
    expect(d.endUtc.toISOString()).toBe("2026-12-25T23:00:00.000Z");
    expect(doualaDay(new Date("2026-12-25T22:59:00Z")).friday).toBe(true);
    expect(doualaDay(new Date("2026-12-25T23:01:00Z")).friday).toBe(false);
  });
});
