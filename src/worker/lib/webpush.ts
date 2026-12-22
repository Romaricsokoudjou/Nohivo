import { sql } from "drizzle-orm";
import type { Database } from "../db/client";
import type { Env } from "../env";

/**
 * Web Push (RFC 8030) with VAPID (RFC 8292) and payload encryption (RFC 8291, aes128gcm),
 * written with WebCrypto only. It reaches the site installed on iPhone (iOS 16.4+),
 * Chrome and Edge on Android and computers, and Firefox, even when the app is closed.
 *
 * The VAPID key pair is read from the VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY secrets when set,
 * otherwise it is generated once and kept in the platform_keys table.
 */

/** Push services we agree to send to. Anything else is refused (no request to arbitrary hosts). */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

export function isAllowedPushEndpoint(endpoint: string, development = false): boolean {
  try {
    const url = new URL(endpoint);
    // Local tests use a stand-in push service.
    if (development && url.protocol === "http:" && url.hostname === "localhost") return true;
    return url.protocol === "https:" && PUSH_HOSTS.some((re) => re.test(url.hostname));
  } catch {
    return false;
  }
}

export function isApplePush(endpoint: string): boolean {
  try {
    return /(^|\.)push\.apple\.com$/.test(new URL(endpoint).hostname);
  } catch {
    return false;
  }
}

/* ---------------- base64url helpers ---------------- */

export function b64urlEncode(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(value: string): Uint8Array {
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const enc = new TextEncoder();

/* ---------------- VAPID keys ---------------- */

export interface VapidKeys {
  /** Uncompressed P-256 point, base64url (65 bytes): what the browser needs as applicationServerKey. */
  publicKey: string;
  /** Private key as a JWK (d, x, y). */
  privateJwk: JsonWebKey;
}

let cachedKeys: VapidKeys | null = null;

function keysFromPair(publicKey: string, privateKey: string): VapidKeys {
  const pub = b64urlDecode(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("VAPID_PUBLIC_KEY must be an uncompressed P-256 key");
  return {
    publicKey,
    privateJwk: { kty: "EC", crv: "P-256", d: privateKey, x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33, 65)), ext: true },
  };
}

export async function generateVapidKeys(): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = (await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  return { publicKey: b64urlEncode(raw), privateJwk: { kty: "EC", crv: "P-256", d: jwk.d, x: jwk.x, y: jwk.y, ext: true } };
}

export async function getVapidKeys(env: Env, db: Database): Promise<VapidKeys> {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) return keysFromPair(env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  if (cachedKeys) return cachedKeys;
  const read = async () => {
    const rows = await db.execute(sql`SELECT value FROM platform_keys WHERE name = 'vapid'`);
    return rows[0] ? (JSON.parse((rows[0] as { value: string }).value) as VapidKeys) : null;
  };
  let keys = await read();
  if (!keys) {
    const fresh = await generateVapidKeys();
    // Two requests may race: the first insert wins and both read it back.
    await db.execute(sql`INSERT INTO platform_keys (name, value) VALUES ('vapid', ${JSON.stringify(fresh)}) ON CONFLICT (name) DO NOTHING`);
    keys = await read();
  }
  cachedKeys = keys!;
  return cachedKeys;
}

/** Signed VAPID JWT for one push service origin (valid 12 hours). */
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string): Promise<string> {
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64urlEncode(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: subject,
  })));
  const key = await crypto.subtle.importKey("jwk", keys.privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  // WebCrypto returns the raw r||s signature, which is exactly the JWS ES256 format.
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64urlEncode(sig)}, k=${keys.publicKey}`;
}

/* ---------------- Payload encryption (RFC 8291) ---------------- */

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** Encrypts a payload for one subscription. Returns the aes128gcm body. */
export async function encryptPayload(payload: Uint8Array, p256dh: string, auth: string): Promise<Uint8Array> {
  const uaPublic = b64urlDecode(p256dh);
  const authSecret = b64urlDecode(auth);
  const local = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const asPublic = new Uint8Array((await crypto.subtle.exportKey("raw", local.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, local.privateKey, 256));

  const ikm = await hkdf(authSecret, ecdhSecret, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // Single record: payload followed by the 0x02 "last record" delimiter.
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, concat(payload, new Uint8Array([2]))));

  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

/* ---------------- Sending ---------------- */

export interface PushMessage {
  /** "call" rings, "call.missed" replaces it, "call.close" removes it, "test" checks the setup, "notice" is an ordinary alert,
   * "ride" rings for a new order sent to the nearest riders and drivers, "store" for a request sent to the NOHIVO STORE suppliers. */
  kind: "call" | "call.missed" | "call.close" | "test" | "notice" | "ride" | "store" | "mission" | "pay";
  title: string;
  body: string;
  /** Notifications sharing a tag replace each other (one per call). */
  tag: string;
  url: string;
  callId?: string;
  video?: boolean;
}

export interface PushOptions {
  /** Seconds the push service keeps the message if the device is offline. */
  ttl: number;
  urgency: "very-low" | "low" | "normal" | "high";
  /** Skip Apple devices (they must show every push, so silent "close" messages are not sent to them). */
  skipApple?: boolean;
}

interface SubscriptionRow { id: string; endpoint: string; p256dh: string; auth: string }

/**
 * Sends a push to every registered device of a user. Never throws.
 * Subscriptions the push service reports as gone (404/410) are deleted.
 * Returns how many devices accepted the message.
 */
export async function sendPushToUser(env: Env, db: Database, userId: string, message: PushMessage, options: PushOptions): Promise<number> {
  try {
    const subs = (await db.execute(sql`
      SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 10`)) as unknown as SubscriptionRow[];
    const targets = subs.filter((s) => !(options.skipApple && isApplePush(s.endpoint)));
    if (!targets.length) return 0;
    const keys = await getVapidKeys(env, db);
    const subject = env.VAPID_SUBJECT || "mailto:contact@nohivo.space";
    const body = enc.encode(JSON.stringify(message));
    const results = await Promise.all(targets.map(async (s) => {
      try {
        const res = await fetch(s.endpoint, {
          method: "POST",
          headers: {
            Authorization: await vapidAuthorization(s.endpoint, keys, subject),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            TTL: String(options.ttl),
            Urgency: options.urgency,
          },
          body: await encryptPayload(body, s.p256dh, s.auth),
        });
        if (res.status === 404 || res.status === 410) return { id: s.id, gone: true, ok: false };
        if (!res.ok) console.error("push refused", res.status, new URL(s.endpoint).hostname, (await res.text()).slice(0, 200));
        return { id: s.id, gone: false, ok: res.ok };
      } catch (e) {
        console.error("push failed", (e as Error).message);
        return { id: s.id, gone: false, ok: false };
      }
    }));
    const gone = results.filter((r) => r.gone).map((r) => r.id);
    const ok = results.filter((r) => r.ok).map((r) => r.id);
    for (const id of gone) await db.execute(sql`DELETE FROM push_subscriptions WHERE id = ${id}`);
    for (const id of ok) await db.execute(sql`UPDATE push_subscriptions SET last_success_at = now() WHERE id = ${id}`);
    return ok.length;
  } catch (e) {
    console.error("push error", (e as Error).message);
    return 0;
  }
}
