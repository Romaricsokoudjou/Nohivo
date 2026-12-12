import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody } from "../lib/http";
import { requireUser } from "../lib/session";
import { getVapidKeys, isAllowedPushEndpoint, sendPushToUser } from "../lib/webpush";
import { tr } from "../lib/lang";

/** Registration of the devices that receive push notifications (incoming calls). */
export const pushRoutes = new Hono<AppEnv>();

/** Public key the browser needs to subscribe. */
pushRoutes.get("/key", async (c) => {
  const keys = await getVapidKeys(c.env, c.var.db);
  return c.json({ publicKey: keys.publicKey });
});

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({
    p256dh: z.string().min(80).max(200).regex(/^[A-Za-z0-9_-]+={0,2}$/),
    auth: z.string().min(16).max(64).regex(/^[A-Za-z0-9_-]+={0,2}$/),
  }),
});

/** Registers (or moves to the current user) this device's subscription. */
pushRoutes.post("/subscriptions", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, subscriptionSchema);
  if (!isAllowedPushEndpoint(input.endpoint, c.env.APP_ENV === "development")) throw new ApiError(422, "push_endpoint_not_allowed");
  const ua = (c.req.header("user-agent") ?? "").slice(0, 255) || null;
  const strip = (v: string) => v.replace(/=+$/, "");
  await c.var.db.execute(sql`
    INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
    VALUES (${user.id}, ${input.endpoint}, ${strip(input.keys.p256dh)}, ${strip(input.keys.auth)}, ${ua})
    ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
      user_agent = EXCLUDED.user_agent`);
  // A user keeps at most 10 devices: the oldest ones are dropped.
  await c.var.db.execute(sql`
    DELETE FROM push_subscriptions WHERE user_id = ${user.id} AND id NOT IN (
      SELECT id FROM push_subscriptions WHERE user_id = ${user.id} ORDER BY created_at DESC LIMIT 10)`);
  return c.json({ ok: true }, 201);
});

/** Removes this device (on logout, or when the user turns the ringing off). */
pushRoutes.post("/subscriptions/remove", async (c) => {
  const user = requireUser(c);
  const { endpoint } = await parseBody(c, z.object({ endpoint: z.string().max(1000) }));
  await c.var.db.execute(sql`DELETE FROM push_subscriptions WHERE endpoint = ${endpoint} AND user_id = ${user.id}`);
  return c.json({ ok: true });
});

/** Light per-instance throttle for test pushes. */
const lastTest = new Map<string, number>();

/** Sends a test ring to the user's devices, so they can check that it works with the app closed. */
pushRoutes.post("/test", async (c) => {
  const user = requireUser(c);
  const now = Date.now();
  const last = lastTest.get(user.id) ?? 0;
  if (now - last < 15_000) throw new ApiError(429, "too_many_requests");
  lastTest.set(user.id, now);
  const sent = await sendPushToUser(c.env, c.var.db, user.id, {
    kind: "test",
    title: tr(user.language, "NOHIVO : appel de test", "NOHIVO: test call"),
    body: tr(user.language, "La sonnerie fonctionne sur cet appareil.", "Ringing works on this device."),
    tag: "nohivo-test",
    url: "/compte",
  }, { ttl: 60, urgency: "high" });
  return c.json({ sent });
});
