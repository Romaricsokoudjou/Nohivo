import { fromHex, timingSafeEqual, toHex } from "./crypto";

// Workers cap PBKDF2 at 100 000 iterations.
const ITERATIONS = 100_000;
const KEY_LENGTH = 32;

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    KEY_LENGTH * 8,
  );
  return new Uint8Array(bits);
}

/** Format: pbkdf2_sha256$<iterations>$<salt hex>$<hash hex> */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, ITERATIONS);
  return `pbkdf2_sha256$${ITERATIONS}$${toHex(salt)}$${toHex(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iter, saltHex, hashHex] = stored.split("$");
  if (scheme !== "pbkdf2_sha256" || !iter || !saltHex || !hashHex) return false;
  const hash = await derive(password, fromHex(saltHex), Number(iter));
  return timingSafeEqual(hash, fromHex(hashHex));
}
