import { Hono } from "hono";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody } from "../lib/http";
import { adminZones, isSuperAdmin, requirePermission } from "../lib/session";
import { audit } from "../lib/audit";

/**
 * ADMIN › Notifier ma zone (Romaric, 2026-12-22) : « Un administrateur délégué peut envoyer une notification, comme un lien de
 * conférence, à sa ville, ou à son pays, ou aux villes ou pays sur lesquels il a le pouvoir. » The super administrator writes to
 * any country or city. Everyone else writes only inside his own zones, a few messages a day.
 */
export const DAILY_LIMIT = 3;

const target = z.object({ country: z.string().length(2).toUpperCase(), city: z.string().uuid().nullable().optional() });
const targetsSchema = z.object({ targets: z.array(target).min(1).max(20) });
const sendSchema = targetsSchema.extend({
  title: z.string().trim().min(3).max(120),
  message: z.string().trim().min(3).max(1000),
  link: z.string().trim().max(255).url().refine((u) => u.startsWith("https://"), "https_only").nullable().optional(),
});

type Target = { country: string; city: string | null };

/** Every target must sit inside one of the sender's zones; cities must belong to their country. */
async function checkTargets(c: Parameters<typeof requirePermission>[0], raw: z.infer<typeof target>[]): Promise<Target[]> {
  const targets: Target[] = [];
  for (const t of raw) {
    const x = { country: t.country, city: t.city ?? null };
    if (!targets.some((y) => y.country === x.country && y.city === x.city)) targets.push(x);
  }
  const zones = adminZones(c);
  if (zones.length) {
    for (const t of targets) {
      const ok = zones.some((zn) => zn.country === t.country && (zn.city === null || zn.city === t.city));
      if (!ok) throw new ApiError(403, "zone_outside");
    }
  }
  const cities = targets.filter((t) => t.city);
  if (cities.length) {
    const rows = (await c.var.db.execute(sql`
      SELECT count(*)::int AS n FROM cities ci
      WHERE (ci.id::text, ci.country_code) IN (${sql.join(cities.map((t) => sql`(${t.city}, ${t.country})`), sql`, `)})`)) as unknown as { n: number }[];
    if ((rows[0]?.n ?? 0) !== cities.length) throw new ApiError(422, "city_invalid");
  }
  return targets;
}

/** People living in the targets: active accounts, whole country or one city. */
function whereTargets(targets: Target[]): SQL {
  const parts = targets.map((t) => (t.city ? sql`(u.country_code = ${t.country} AND u.city_id = ${t.city}::uuid)` : sql`u.country_code = ${t.country}`));
  return sql`u.status = 'active' AND (${sql.join(parts, sql` OR `)})`;
}

async function sentToday(c: Parameters<typeof requirePermission>[0], userId: string) {
  const rows = (await c.var.db.execute(sql`
    SELECT count(*)::int AS n FROM admin_zone_messages WHERE sent_by = ${userId} AND created_at > now() - interval '24 hours'`)) as unknown as { n: number }[];
  return rows[0]?.n ?? 0;
}

export const adminZoneMessageRoutes = new Hono<AppEnv>();

adminZoneMessageRoutes.get("/", async (c) => {
  const user = requirePermission(c, "zone.notify");
  const own = isSuperAdmin(c);
  const zones = adminZones(c);
  const zoneRows = zones.length
    ? ((await c.var.db.execute(sql`
        SELECT z.country, z.city, ci.name AS city_name
        FROM jsonb_to_recordset(${JSON.stringify(zones)}::jsonb) AS z(country text, city uuid)
        LEFT JOIN cities ci ON ci.id = z.city`)) as unknown as { country: string; city: string | null; city_name: string | null }[])
    : [];
  const history = (await c.var.db.execute(sql`
    SELECT m.id, m.title, m.message, m.link, m.targets, m.recipients, m.created_at,
           trim(coalesce(s.first_name, '') || ' ' || coalesce(s.last_name, '')) AS sender
    FROM admin_zone_messages m JOIN users s ON s.id = m.sent_by
    WHERE ${own ? sql`true` : sql`m.sent_by = ${user.id}`}
    ORDER BY m.created_at DESC LIMIT 30`)) as unknown as {
    id: string; title: string; message: string; link: string | null; targets: Target[]; recipients: number; created_at: string; sender: string;
  }[];
  const cityIds = [...new Set(history.flatMap((h) => h.targets.map((t) => t.city)).filter((x): x is string => !!x))];
  const names = new Map<string, string>();
  if (cityIds.length) {
    const rows = (await c.var.db.execute(sql`SELECT id, name FROM cities WHERE id::text IN (${sql.join(cityIds.map((id) => sql`${id}`), sql`, `)})`)) as unknown as { id: string; name: string }[];
    for (const r of rows) names.set(r.id, r.name);
  }
  return c.json({
    superAdmin: own,
    zones: zoneRows.map((z) => ({ country: z.country, cityId: z.city, cityName: z.city_name })),
    limit: own ? null : DAILY_LIMIT,
    sentToday: own ? 0 : await sentToday(c, user.id),
    history: history.map((h) => ({ id: h.id, title: h.title, message: h.message, link: h.link, targets: h.targets.map((t) => ({ ...t, cityName: t.city ? names.get(t.city) ?? null : null })), recipients: h.recipients, createdAt: h.created_at, sender: h.sender })),
  });
});

/** How many people would receive it, shown before sending. */
adminZoneMessageRoutes.post("/count", async (c) => {
  requirePermission(c, "zone.notify");
  const body = await parseBody(c, targetsSchema);
  const targets = await checkTargets(c, body.targets);
  const rows = (await c.var.db.execute(sql`SELECT count(*)::int AS n FROM users u WHERE ${whereTargets(targets)}`)) as unknown as { n: number }[];
  return c.json({ recipients: rows[0]?.n ?? 0 });
});

adminZoneMessageRoutes.post("/", async (c) => {
  const user = requirePermission(c, "zone.notify");
  const body = await parseBody(c, sendSchema);
  const targets = await checkTargets(c, body.targets);
  if (!isSuperAdmin(c) && (await sentToday(c, user.id)) >= DAILY_LIMIT) throw new ApiError(429, "zone_message_limit");
  const link = body.link ?? null;
  const [msg] = (await c.var.db.execute(sql`
    INSERT INTO admin_zone_messages (sent_by, title, message, link, targets)
    VALUES (${user.id}, ${body.title}, ${body.message}, ${link}, ${JSON.stringify(targets)}::jsonb)
    RETURNING id`)) as unknown as { id: string }[];
  const sent = (await c.var.db.execute(sql`
    WITH n AS (
      INSERT INTO notifications (user_id, type, title, body, link)
      SELECT u.id, 'zone_message', ${body.title}, ${body.message}, ${link} FROM users u WHERE ${whereTargets(targets)}
      RETURNING 1)
    SELECT count(*)::int AS n FROM n`)) as unknown as { n: number }[];
  const recipients = sent[0]?.n ?? 0;
  await c.var.db.execute(sql`UPDATE admin_zone_messages SET recipients = ${recipients} WHERE id = ${msg!.id}`);
  await audit(c, "zone_message.send", "admin_zone_message", msg!.id, { targets, recipients, link });
  return c.json({ id: msg!.id, recipients }, 201);
});
