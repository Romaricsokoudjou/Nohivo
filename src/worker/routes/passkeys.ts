import { Hono, type Context } from "hono";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import type { AppEnv } from "../env";
import { schema } from "../db/client";
import { ApiError, parseBody } from "../lib/http";
import { requireUser, signInResponse } from "../lib/session";
import { audit } from "../lib/audit";
import { passkeyOrigins } from "../lib/hosts";

/**
 * Sign-in with the fingerprint or face of a device (passkeys, WebAuthn). The device keeps the private key and
 * only unlocks it after its own fingerprint, face or screen lock; the server stores the public key.
 */

const CHALLENGE_MINUTES = 5;

/** Loaded on demand, so that the rest of the API never depends on the WebAuthn library. */
const webauthn = () => import("@simplewebauthn/server");
const helpers = () => import("@simplewebauthn/server/helpers");
const MAX_PASSKEYS = 10;

function relyingParty(c: Context<AppEnv>) {
  const url = new URL(c.env.APP_URL);
  return { rpID: url.hostname, origin: passkeyOrigins(c.env.APP_URL) };
}

async function saveChallenge(c: Context<AppEnv>, purpose: "register" | "login", challenge: string, userId: string | null) {
  const db = c.var.db;
  await db.execute(sql`DELETE FROM webauthn_challenges WHERE expires_at < now()`);
  const [row] = await db
    .insert(schema.webauthnChallenges)
    .values({ purpose, challenge, userId, expiresAt: new Date(Date.now() + CHALLENGE_MINUTES * 60_000) })
    .returning({ id: schema.webauthnChallenges.id });
  return row.id;
}

/** Takes a challenge once: it is deleted whether or not the answer is then accepted. */
async function takeChallenge(c: Context<AppEnv>, where: ReturnType<typeof and>) {
  const db = c.var.db;
  const [row] = await db.select().from(schema.webauthnChallenges).where(where).orderBy(desc(schema.webauthnChallenges.createdAt)).limit(1);
  if (!row) throw new ApiError(422, "passkey_expired");
  await db.delete(schema.webauthnChallenges).where(eq(schema.webauthnChallenges.id, row.id));
  return row;
}

/* ---------------- The signed-in owner manages the passkeys (mounted on /me/passkeys) ---------------- */

export const myPasskeyRoutes = new Hono<AppEnv>();

myPasskeyRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db
    .select({
      id: schema.passkeys.id,
      deviceName: schema.passkeys.deviceName,
      createdAt: schema.passkeys.createdAt,
      lastUsedAt: schema.passkeys.lastUsedAt,
    })
    .from(schema.passkeys)
    .where(eq(schema.passkeys.userId, user.id))
    .orderBy(desc(schema.passkeys.createdAt));
  return c.json({ passkeys: rows });
});

myPasskeyRoutes.post("/options", async (c) => {
  const user = requireUser(c);
  const { rpID } = relyingParty(c);
  const existing = await c.var.db
    .select({ credentialId: schema.passkeys.credentialId, transports: schema.passkeys.transports })
    .from(schema.passkeys)
    .where(eq(schema.passkeys.userId, user.id));
  if (existing.length >= MAX_PASSKEYS) throw new ApiError(422, "passkey_limit");
  const { generateRegistrationOptions } = await webauthn();
  const options = await generateRegistrationOptions({
    rpName: "NOHIVO",
    rpID,
    userName: user.email ?? user.memberId,
    userDisplayName: `${user.firstName} ${user.lastName}`,
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports ?? undefined })),
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", userVerification: "required" },
  });
  await saveChallenge(c, "register", options.challenge, user.id);
  return c.json({ options });
});

myPasskeyRoutes.post("/", async (c) => {
  const user = requireUser(c);
  const { response, deviceName } = await parseBody(
    c,
    z.object({ response: z.record(z.string(), z.unknown()), deviceName: z.string().trim().max(80).optional() }),
  );
  const challenge = await takeChallenge(
    c,
    and(
      eq(schema.webauthnChallenges.userId, user.id),
      eq(schema.webauthnChallenges.purpose, "register"),
      gt(schema.webauthnChallenges.expiresAt, new Date()),
    ),
  );
  const { rpID, origin } = relyingParty(c);
  const { verifyRegistrationResponse } = await webauthn();
  const { isoBase64URL } = await helpers();
  let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
  try {
    verification = await verifyRegistrationResponse({
      response: response as unknown as RegistrationResponseJSON,
      expectedChallenge: challenge.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
  } catch {
    throw new ApiError(422, "passkey_failed");
  }
  if (!verification.verified) throw new ApiError(422, "passkey_failed");
  const { credential } = verification.registrationInfo;
  const db = c.var.db;
  const taken = await db.execute(sql`SELECT 1 FROM passkeys WHERE credential_id = ${credential.id}`);
  if (taken.length) throw new ApiError(409, "passkey_exists");
  await db.insert(schema.passkeys).values({
    userId: user.id,
    credentialId: credential.id,
    publicKey: isoBase64URL.fromBuffer(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports ?? null,
    deviceName: deviceName || null,
  });
  await audit(c, "user.passkey_added", "user", user.id, { deviceName: deviceName ?? null });
  return c.json({ ok: true }, 201);
});

myPasskeyRoutes.delete("/:id", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "not_found");
  const removed = await c.var.db
    .delete(schema.passkeys)
    .where(and(eq(schema.passkeys.id, id), eq(schema.passkeys.userId, user.id)))
    .returning({ id: schema.passkeys.id });
  if (!removed.length) throw new ApiError(404, "not_found");
  await audit(c, "user.passkey_removed", "user", user.id, {});
  return c.json({ ok: true });
});

/* ---------------- Sign-in with a passkey (mounted on /auth/passkey) ---------------- */

export const passkeyAuthRoutes = new Hono<AppEnv>();

passkeyAuthRoutes.post("/options", async (c) => {
  const { rpID } = relyingParty(c);
  const { generateAuthenticationOptions } = await webauthn();
  const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
  const challengeId = await saveChallenge(c, "login", options.challenge, null);
  return c.json({ options, challengeId });
});

passkeyAuthRoutes.post("/", async (c) => {
  const { challengeId, response } = await parseBody(
    c,
    z.object({ challengeId: z.string().uuid(), response: z.record(z.string(), z.unknown()) }),
  );
  const challenge = await takeChallenge(
    c,
    and(
      eq(schema.webauthnChallenges.id, challengeId),
      eq(schema.webauthnChallenges.purpose, "login"),
      gt(schema.webauthnChallenges.expiresAt, new Date()),
    ),
  );
  const answer = response as unknown as AuthenticationResponseJSON;
  if (typeof answer.id !== "string") throw new ApiError(401, "passkey_failed");
  const db = c.var.db;
  const [key] = await db.select().from(schema.passkeys).where(eq(schema.passkeys.credentialId, answer.id)).limit(1);
  if (!key) throw new ApiError(401, "passkey_unknown");
  const { rpID, origin } = relyingParty(c);
  const { verifyAuthenticationResponse } = await webauthn();
  const { isoBase64URL } = await helpers();
  let verification: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
  try {
    verification = await verifyAuthenticationResponse({
      response: answer,
      expectedChallenge: challenge.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: key.credentialId,
        publicKey: isoBase64URL.toBuffer(key.publicKey),
        counter: key.counter,
        transports: key.transports ?? undefined,
      },
    });
  } catch {
    throw new ApiError(401, "passkey_failed");
  }
  if (!verification.verified) throw new ApiError(401, "passkey_failed");
  const [account] = await db
    .select({ status: schema.users.status, deletedAt: schema.users.deletedAt })
    .from(schema.users)
    .where(eq(schema.users.id, key.userId));
  if (!account || account.deletedAt) throw new ApiError(401, "passkey_unknown");
  if (account.status !== "active") throw new ApiError(403, "account_" + account.status);
  await db
    .update(schema.passkeys)
    .set({ counter: verification.authenticationInfo.newCounter, lastUsedAt: new Date() })
    .where(eq(schema.passkeys.id, key.id));
  await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, key.userId));
  return signInResponse(c, key.userId, "passkey");
});
