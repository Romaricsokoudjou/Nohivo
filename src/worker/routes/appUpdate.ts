import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { parseBody } from "../lib/http";
import { requireUser } from "../lib/session";

/**
 * Newest NOHIVO Android build, read from version.json, which the Android build publishes beside the APKs
 * once all six are uploaded. Until then (or when GitHub cannot be reached) the build is null and no
 * application is told to update, so a phone never downloads an APK that is not there yet.
 */
const VERSION_URL = "https://github.com/Romaricsokoudjou/Nohivo/releases/download/android/version.json";
const CACHE_MS = 5 * 60_000;
let cached: { build: number | null; at: number } | null = null;

export async function latestAndroidBuild(): Promise<number | null> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.build;
  let build: number | null = null;
  try {
    const res = await fetch(VERSION_URL, { redirect: "follow", headers: { accept: "application/json" } });
    if (res.ok) {
      const data = (await res.json()) as { build?: unknown };
      if (typeof data.build === "number" && Number.isInteger(data.build) && data.build > 0) build = data.build;
    }
  } catch {
    build = cached?.build ?? null;
  }
  cached = { build, at: Date.now() };
  return build;
}

/** GET /app/android-version: the newest build, public. */
export const appVersionRoutes = new Hono<AppEnv>();
appVersionRoutes.get("/android-version", async (c) => {
  c.header("Cache-Control", "public, max-age=300");
  return c.json({ build: await latestAndroidBuild() });
});

const APP_NAMES = {
  nohivo: "NOHIVO",
  pro: "Nohivo Workers",
  ride: "NOHIVO RIDE",
  store: "NOHIVO STORE",
  place: "NOHIVO PLACE",
  lingo: "NOHIVO LINGO",
  lingerie: "NOHIVO LINGERIE",
  admin: "NOHIVO ADMIN",
} as const;

const updateSchema = z.object({
  app: z.enum(["nohivo", "pro", "ride", "store", "place", "admin", "lingo", "lingerie"]),
  installed: z.number().int().min(1).max(100000),
});

/**
 * POST /me/app-update: the application tells the account that it is older than the newest build.
 * One notification per account, application and build, in the account's language.
 */
export const appUpdateRoutes = new Hono<AppEnv>();
appUpdateRoutes.post("/", async (c) => {
  const user = requireUser(c);
  const { app, installed } = await parseBody(c, updateSchema);
  const latest = await latestAndroidBuild();
  if (latest === null || installed >= latest) return c.json({ ok: true });
  const name = APP_NAMES[app];
  const type = `app.update.${app}.${latest}`;
  // Builds 1 are signed for testing: they must be uninstalled once. Later builds update with one tap.
  const manual = installed < 2;
  const titleFr = `Nouvelle version de ${name}`;
  const titleEn = `New version of ${name}`;
  const bodyFr = manual
    ? "Ouvrez l'application et suivez les étapes : télécharger, désinstaller l'ancienne, installer la nouvelle, puis vous reconnecter. C'est la dernière réinstallation : ensuite, les mises à jour se feront d'une seule touche."
    : "Ouvrez l'application : elle télécharge la mise à jour toute seule, puis touchez « Mettre à jour ».";
  const bodyEn = manual
    ? "Open the app and follow the steps: download, uninstall the old app, install the new one, then sign in again. This is the last reinstall: later updates take a single tap."
    : "Open the app: it downloads the update by itself, then tap “Update”.";
  await c.var.db.execute(sql`
    INSERT INTO notifications (user_id, type, title, body, link)
    SELECT u.id, ${type},
           CASE WHEN u.language = 'en' THEN ${titleEn} ELSE ${titleFr} END,
           CASE WHEN u.language = 'en' THEN ${bodyEn} ELSE ${bodyFr} END,
           NULL
    FROM users u
    WHERE u.id = ${user.id}
      AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = u.id AND n.type = ${type})`);

  return c.json({ ok: true });
});
