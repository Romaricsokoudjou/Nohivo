import type { Env } from "../env";

/**
 * SMS sending, shared by every NOHIVO application (OTP codes, notifications).
 * The provider is chosen by configuration only:
 * - Twilio: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM (number or sender name);
 * - Africa's Talking: AT_USERNAME, AT_API_KEY and, optionally, AT_SENDER_ID.
 * Without any of them, SMS is "awaiting integration": nothing is sent and the caller says so.
 */
export type SmsProvider = "twilio" | "africastalking";

export function smsProvider(env: Env): SmsProvider | null {
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM) return "twilio";
  if (env.AT_USERNAME && env.AT_API_KEY) return "africastalking";
  return null;
}

/** Sends one SMS. Returns false when no provider is configured or the provider refused the message. */
export async function sendSms(env: Env, to: string, text: string): Promise<boolean> {
  const provider = smsProvider(env);
  if (!provider) return false;
  try {
    if (provider === "twilio") {
      const body = new URLSearchParams({ To: to, From: env.TWILIO_FROM!, Body: text });
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
        method: "POST",
        headers: { Authorization: "Basic " + btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`), "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      return res.ok;
    }
    const body = new URLSearchParams({ username: env.AT_USERNAME!, to, message: text });
    if (env.AT_SENDER_ID) body.set("from", env.AT_SENDER_ID);
    const host = env.AT_USERNAME === "sandbox" ? "api.sandbox.africastalking.com" : "api.africastalking.com";
    const res = await fetch(`https://${host}/version1/messaging`, {
      method: "POST",
      headers: { apiKey: env.AT_API_KEY!, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    return res.ok;
  } catch (e) {
    console.error("sms_failed", provider, e);
    return false;
  }
}
