import { Hono } from "hono";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { schema } from "../db/client";
import { ApiError, parseBody } from "../lib/http";
import { loadUser, requireUser } from "../lib/session";
import { applyNameChange, isProAccount, lockNameChanges, nameRule } from "../lib/nameChanges";
import { MAX_AVATAR_BYTES, MAX_BANNER_BYTES, readImage } from "../lib/images";
import { deleteObject, putObject } from "../lib/storage";
import { randomToken } from "../lib/crypto";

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
  const firstName = input.firstName ?? user.firstName;
  const lastName = input.lastName ?? user.lastName;
  const nameChanged = firstName !== user.firstName || lastName !== user.lastName;
  await c.var.db.transaction(async (tx) => {
    if (nameChanged) {
      await lockNameChanges(tx, user.id);
      await applyNameChange(tx, {
        userId: user.id, roles: user.roles, subject: "user", subjectId: user.id,
        oldName: `${user.firstName} ${user.lastName}`, newName: `${firstName} ${lastName}`,
      });
    }
    await tx.update(schema.users).set({ ...input, updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  });
  return c.json({ user: await loadUser(c, user.id) });
});

/** What the account may do with its names right now (shown under the name fields). */
meRoutes.get("/name-rules", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const [pro] = (await db.execute(sql`SELECT id FROM pro_profiles WHERE user_id = ${user.id}`)) as unknown as { id: string }[];
  const [company] = (await db.execute(sql`SELECT id FROM companies WHERE owner_id = ${user.id} ORDER BY created_at LIMIT 1`)) as unknown as { id: string }[];
  return c.json({
    rule: isProAccount(user.roles) ? "pro" : "user",
    user: await nameRule(db, user.id, user.roles, "user", user.id),
    pro: pro ? await nameRule(db, user.id, user.roles, "pro", pro.id) : null,
    company: company ? await nameRule(db, user.id, user.roles, "company", company.id) : null,
  });
});

/* ---------------- Profile photo (every account) and banner (professionals and companies) ---------------- */

meRoutes.post("/avatar", async (c) => {
  const user = requireUser(c);
  const { file, ext } = await readImage(c, MAX_AVATAR_BYTES);
  const key = `public/avatars/${user.id}/${randomToken(12)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  const [previous] = await c.var.db.select({ avatarKey: schema.users.avatarKey }).from(schema.users).where(eq(schema.users.id, user.id));
  await c.var.db.update(schema.users).set({ avatarKey: key, updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  if (previous?.avatarKey) await deleteObject(c.env, c.var.db, previous.avatarKey).catch(() => undefined);
  return c.json({ avatarKey: key }, 201);
});

meRoutes.delete("/avatar", async (c) => {
  const user = requireUser(c);
  const [previous] = await c.var.db.select({ avatarKey: schema.users.avatarKey }).from(schema.users).where(eq(schema.users.id, user.id));
  await c.var.db.update(schema.users).set({ avatarKey: null, updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  if (previous?.avatarKey) await deleteObject(c.env, c.var.db, previous.avatarKey).catch(() => undefined);
  return c.json({ ok: true });
});

/** The banner belongs to the professional profile: simple user accounts have a profile photo only. */
async function ownProfileForBanner(c: Parameters<typeof requireUser>[0]) {
  const user = requireUser(c);
  if (!isProAccount(user.roles)) throw new ApiError(403, "banner_pro_only");
  const [profile] = await c.var.db
    .select({ id: schema.proProfiles.id, bannerKey: schema.proProfiles.bannerKey })
    .from(schema.proProfiles)
    .where(eq(schema.proProfiles.userId, user.id));
  if (!profile) throw new ApiError(422, "pro_profile_required");
  return profile;
}

meRoutes.post("/banner", async (c) => {
  const profile = await ownProfileForBanner(c);
  const { file, ext } = await readImage(c, MAX_BANNER_BYTES);
  const key = `public/banners/${profile.id}/${randomToken(12)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  await c.var.db.update(schema.proProfiles).set({ bannerKey: key, updatedAt: new Date() }).where(eq(schema.proProfiles.id, profile.id));
  if (profile.bannerKey) await deleteObject(c.env, c.var.db, profile.bannerKey).catch(() => undefined);
  return c.json({ bannerKey: key }, 201);
});

meRoutes.delete("/banner", async (c) => {
  const profile = await ownProfileForBanner(c);
  await c.var.db.update(schema.proProfiles).set({ bannerKey: null, updatedAt: new Date() }).where(eq(schema.proProfiles.id, profile.id));
  if (profile.bannerKey) await deleteObject(c.env, c.var.db, profile.bannerKey).catch(() => undefined);
  return c.json({ ok: true });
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
