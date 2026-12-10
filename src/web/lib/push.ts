import { api } from "./api";

/**
 * Push notifications for incoming calls (Web Push).
 * Works in Chrome, Edge and Firefox (Android and computers) and in the site added to the
 * iPhone home screen (iOS 16.4 or later). Not available inside the Android app's WebView.
 */

export type PushStatus =
  | "unsupported" // this browser or app cannot receive push
  | "needs_install" // iPhone/iPad Safari: the site must first be added to the home screen
  | "denied" // the user blocked notifications for the site
  | "off" // possible but not turned on for this device
  | "on";

type CapacitorGlobal = { isNativePlatform?: () => boolean };

function isNativeApp() {
  const cap = (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor;
  return !!cap?.isNativePlatform?.() || /NohivoApp/.test(navigator.userAgent);
}

function isIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isAndroidApp() {
  return isNativeApp();
}

function supported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && !isNativeApp();
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (!existing) await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

function keyBytes(b64url: string) {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64url.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function pushStatus(): Promise<PushStatus> {
  if (isIos() && !isStandalone() && !isNativeApp()) return "needs_install";
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

async function send(sub: PushSubscription) {
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  await api.post("/me/push/subscriptions", { endpoint: json.endpoint, keys: json.keys });
}

/** Asks for permission (must run from a tap) and registers this device. */
export async function enablePush(): Promise<PushStatus> {
  if (!supported()) return pushStatus();
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const reg = await registration();
  const { publicKey } = await api.get<{ publicKey: string }>("/me/push/key");
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with another key (keys renewed) must be replaced.
  const current = sub?.options.applicationServerKey;
  if (sub && current && btoa(String.fromCharCode(...new Uint8Array(current))) !== btoa(String.fromCharCode(...keyBytes(publicKey)))) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await send(sub);
  return "on";
}

/** Turns ringing off on this device. */
export async function disablePush(): Promise<PushStatus> {
  const reg = await navigator.serviceWorker?.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await api.post("/me/push/subscriptions/remove", { endpoint: sub.endpoint }).catch(() => null);
    await sub.unsubscribe().catch(() => null);
  }
  return pushStatus();
}

/** At sign-in: re-sends this device's subscription (it may have changed, or belonged to another account). */
export async function syncPush() {
  try {
    if (!supported() || Notification.permission !== "granted") return;
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await send(sub);
  } catch {
    // Nothing to do: the card on the account page lets the user turn it on again.
  }
}

/** Before sign-out: this device must stop ringing for the account. */
export async function forgetPushDevice() {
  try {
    if (!supported()) return;
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await api.post("/me/push/subscriptions/remove", { endpoint: sub.endpoint });
  } catch {
    // Signed out anyway.
  }
}

export async function testPush() {
  return api.post<{ sent: number }>("/me/push/test");
}
