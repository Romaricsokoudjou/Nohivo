import { Hono } from "hono";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { schema } from "../db/client";
import { ApiError, parseBody } from "../lib/http";
import { loadUser, requireUser } from "../lib/session";

export const meRoutes = new Hono<AppEnv>();

meRoutes.patch("/", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(
    c,
    z.object({
      firstName: z.string().trim().min(1).max(80).optional(),
      lastName: z.string().trim().min(1).max(80).optional(),
      language: z.enum(["fr", "en"]).optional(),
      countryCode: z.string().length(2).toUpperCase().optional(),
      cityId: z.string().uuid().nullable().optional(),
    }),
  );
  if (input.cityId) {
    const country = input.countryCode ?? user.countryCode;
    const ok = await c.var.db.execute(sql`SELECT 1 FROM cities WHERE id = ${input.cityId} AND country_code = ${country} AND active`);
    if (!ok.length) throw new ApiError(422, "city_invalid");
  }
  if (input.countryCode) {
    const ok = await c.var.db.execute(sql`SELECT 1 FROM countries WHERE code = ${input.countryCode} AND active`);
    if (!ok.length) throw new ApiError(422, "country_unavailable");
  }
  await c.var.db.update(schema.users).set({ ...input, updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  return c.json({ user: await loadUser(c, user.id) });
});

meRoutes.get("/notifications", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db
    .select()
    .from(schema.notifications)
    .where(eq(schema.notifications.userId, user.id))
    .orderBy(desc(schema.notifications.createdAt))
    .limit(50);
  const [{ unread }] = (await c.var.db.execute(
    sql`SELECT count(*)::int AS unread FROM notifications WHERE user_id = ${user.id} AND read_at IS NULL`,
  )) as unknown as [{ unread: number }];
  return c.json({ notifications: rows, unread });
});

meRoutes.post("/notifications/read", async (c) => {
  const user = requireUser(c);
  await c.var.db
    .update(schema.notifications)
    .set({ readAt: new Date() })
    .where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt)));
  return c.json({ ok: true });
});
