import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { getSetting, setSetting } from "../lib/money";
import { audit } from "../lib/audit";

/**
 * Training video: the last step of the sign-up of professionals (NOHIVO PRO), drivers and riders (NOHIVO RIDE)
 * and home staff (NOHIVO HOME SERVICES), once every other step is passed. The video is hosted on YouTube and played
 * inside the NOHIVO apps; the administration enters its link. Each worker confirms once that they watched it.
 * Two videos only: one for drivers and riders (RIDE), one for professionals, also shown to home staff (HOME SERVICES).
 */
export const trainingRoutes = new Hono<AppEnv>();
export const trainingAdminRoutes = new Hono<AppEnv>();

export const TRAINING_KINDS = ["pro", "ride", "care"] as const;
type Kind = (typeof TRAINING_KINDS)[number];
type Videos = Record<Kind, string | null>;
const KEY = "training_videos";
/** Video each application shows: home staff watch the professionals' video. */
const VIDEO_OF: Record<Kind, "pro" | "ride"> = { pro: "pro", ride: "ride", care: "pro" };
const EMPTY: Videos = { pro: null, ride: null, care: null };

/** Identifier of a YouTube video from any usual link (watch, youtu.be, shorts, embed, live), or null. */
export function youtubeId(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    const host = u.hostname.replace(/^www\.|^m\./, "");
    let id: string | null = null;
    if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      id = u.searchParams.get("v") ?? u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/)?.[1] ?? null;
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

const kindParam = (k: string | undefined): Kind => {
  if (!TRAINING_KINDS.includes(k as Kind)) throw new ApiError(404, "not_found");
  return k as Kind;
};

trainingRoutes.get("/:kind", async (c) => {
  const user = requireUser(c);
  const kind = kindParam(c.req.param("kind"));
  const videos = { ...EMPTY, ...(await getSetting<Partial<Videos>>(c.var.db, KEY, EMPTY)) };
  const url = videos[VIDEO_OF[kind]];
  const [seen] = (await c.var.db.execute(sql`SELECT watched_at AS "watchedAt" FROM training_views WHERE user_id = ${user.id} AND kind = ${kind}`)) as unknown as { watchedAt: string }[];
  return c.json({ videoId: youtubeId(url), watchedAt: seen?.watchedAt ?? null });
});

trainingRoutes.post("/:kind/watched", async (c) => {
  const user = requireUser(c);
  const kind = kindParam(c.req.param("kind"));
  const videos = { ...EMPTY, ...(await getSetting<Partial<Videos>>(c.var.db, KEY, EMPTY)) };
  const url = videos[VIDEO_OF[kind]];
  if (!youtubeId(url)) throw new ApiError(409, "training_video_missing");
  await c.var.db.execute(sql`INSERT INTO training_views (user_id, kind, video_url) VALUES (${user.id}, ${kind}, ${url})
    ON CONFLICT (user_id, kind) DO UPDATE SET video_url = EXCLUDED.video_url, watched_at = now()`);
  return c.json({ ok: true });
});

trainingAdminRoutes.get("/", async (c) => {
  requirePermission(c, "pros.verify");
  const videos = { ...EMPTY, ...(await getSetting<Partial<Videos>>(c.var.db, KEY, EMPTY)) };
  const counts = (await c.var.db.execute(sql`SELECT kind, count(*)::int AS count FROM training_views GROUP BY kind`)) as unknown as { kind: Kind; count: number }[];
  const count = (k: Kind) => counts.find((r) => r.kind === k)?.count ?? 0;
  return c.json({ videos: { pro: videos.pro, ride: videos.ride }, watched: { pro: count("pro") + count("care"), ride: count("ride") } });
});

trainingAdminRoutes.put("/", async (c) => {
  const actor = requirePermission(c, "pros.verify");
  const link = z.string().trim().max(300).nullable().optional();
  const input = await parseBody(c, z.object({ pro: link, ride: link }));
  const before = { ...EMPTY, ...(await getSetting<Partial<Videos>>(c.var.db, KEY, EMPTY)) };
  const after: Videos = { ...before };
  for (const k of ["pro", "ride"] as const) {
    const v = input[k];
    if (v === undefined) continue;
    if (v && !youtubeId(v)) throw new ApiError(422, "youtube_link_invalid");
    after[k] = v || null;
  }
  await setSetting(c.var.db, KEY, after, actor.id);
  await audit(c, "training.videos_updated", "setting", KEY, { before, after });
  return c.json({ ok: true, videos: after });
});
