import { api } from "./api";
import type { User } from "./types";

/**
 * Fingerprint or face sign-in (passkeys). Works in the browser (phone or computer) when the device has a
 * fingerprint, face or screen lock; not in the Android app, whose view cannot use passkeys yet.
 */
export async function passkeysAvailable(): Promise<boolean> {
  if (typeof window === "undefined" || !window.PublicKeyCredential) return false;
  const cap = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/** Short name of this device, shown in the list of passkeys. */
export function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Téléphone Android" : "Tablette Android";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "PC Windows";
  return "Ordinateur";
}

/** Adds a passkey for this device: the device asks for its fingerprint, face or screen lock. */
export async function addPasskey(): Promise<void> {
  const { startRegistration } = await import("@simplewebauthn/browser");
  const { options } = await api.post<{ options: Parameters<typeof startRegistration>[0]["optionsJSON"] }>("/me/passkeys/options");
  const response = await startRegistration({ optionsJSON: options });
  await api.post("/me/passkeys", { response, deviceName: deviceName() });
}

/** Signs in with a passkey of this device. */
export async function signInWithPasskey(): Promise<User> {
  const { startAuthentication } = await import("@simplewebauthn/browser");
  const { options, challengeId } = await api.post<{ options: Parameters<typeof startAuthentication>[0]["optionsJSON"]; challengeId: string }>("/auth/passkey/options");
  const response = await startAuthentication({ optionsJSON: options });
  const { user } = await api.post<{ user: User }>("/auth/passkey", { challengeId, response });
  return user;
}

/** True when the person closed the device's prompt or it timed out: nothing to report. */
export function passkeyCancelled(e: unknown): boolean {
  const name = (e as { name?: string })?.name;
  return name === "NotAllowedError" || name === "AbortError";
}
