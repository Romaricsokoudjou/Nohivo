import { describe, expect, it } from "vitest";
import type { Env } from "../env";
import { relayedChannels, relayEmail, relaySms } from "./proNotifications";

const env = { APP_URL: "https://nohivo.space/" } as Env;

describe("relayedChannels", () => {
  it("sends new requests by e-mail and SMS", () => {
    expect(relayedChannels("request.new")).toEqual(["email", "sms"]);
  });
  it("sends reviews by e-mail only", () => {
    expect(relayedChannels("review.new")).toEqual(["email"]);
  });
  it("never relays drivers, couriers, messages or admin tasks", () => {
    for (const type of ["ride.offer", "courier.approved", "message.new", "admin_task_assigned"]) {
      expect(relayedChannels(type)).toEqual([]);
    }
  });
});

describe("relayEmail", () => {
  it("builds an absolute link and escapes the text", () => {
    const mail = relayEmail(env, { title: "Nouvelle demande", body: "Fuite <urgent>", link: "/demandes/42", language: "fr" });
    expect(mail.subject).toBe("NOHIVO PRO : Nouvelle demande");
    expect(mail.text).toContain("https://nohivo.space/demandes/42");
    expect(mail.html).toContain("Fuite &lt;urgent&gt;");
    expect(mail.html).not.toContain("<urgent>");
  });
  it("speaks English to English speakers", () => {
    expect(relayEmail(env, { title: "New request", body: null, link: null, language: "en" }).text).toContain("Open in NOHIVO PRO");
  });
});

describe("relaySms", () => {
  it("stays short", () => {
    expect(relaySms({ title: "Nouvelle demande", body: "x".repeat(500) }).length).toBeLessThanOrEqual(300);
  });
});
