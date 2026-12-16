import { Hono, type Context } from "hono";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { notify } from "../lib/notify";
import { audit } from "../lib/audit";
import { MAX_BANNER_BYTES, readImage } from "../lib/images";
import { putObject } from "../lib/storage";
import { randomToken } from "../lib/crypto";
import { proPubliclyVisibleSql } from "../lib/proAccount";

/**
 * Profiles, subscriptions and the news feed of the NOHIVO app (Romaric, 2026-12-15).
 * - Every account has a public profile at @identifiant: photo, name, bio, Abonnements / Abonnés / J'aime, its posts.
 *   Until a person picks an identifiant, it is their member number in lower case (« ul00042 »).
 *   A professional's profile also shows the WORKERS badge, trades, rating and a Commander button.
 * - Anyone signed in can follow a profile and publish a text or a photo, seen by everyone or only by their followers.
 * - Reports follow the house rule: from the second report a post shows in red to the administration, which is told;
 *   nothing happens by itself. The administrator keeps it, deletes it, or bars the author from publishing for 30 days.
 * Mounted under /social and /admin/social.
 */
export const socialRoutes = new Hono<AppEnv>();
export const adminSocialRoutes = new Hono<AppEnv>();
type Ctx = Context<AppEnv>;

const PAGE = 20;
const REPORTS_BEFORE_ALERT = 2;
const SUSPENSION_DAYS = 30;
const REPORT_REASONS = ["spam", "scam", "hate", "violence", "nudity", "other"] as const;
const HANDLE_RE = /^[a-z0-9._]{3,30}$/;
/** Identifiants shaped like a member number stay reserved: they are the default identifiant of every account. */
const MEMBER_LIKE_RE = /^(ad|pr|ul)\d+$/;

const handleSql = sql`coalesce(u.handle, lower(u.member_id))`;
const proSlugSql = sql`(SELECT pp.slug FROM pro_profiles pp WHERE pp.user_id = u.id AND ${proPubliclyVisibleSql} LIMIT 1)`;

/** A post the viewer may see (alias p, author alias u). */
function visibleSql(viewer: string | null): SQL {
  return sql`p.deleted_at IS NULL AND u.status = 'active' AND (p.audience = 'public'
    ${viewer ? sql`OR p.author_id = ${viewer} OR EXISTS (SELECT 1 FROM social_follows f WHERE f.follower_id = ${viewer} AND f.followee_id = p.author_id)` : sql``})`;
}

/** A story the viewer may see now (alias s, author u.id or s.author_id): not deleted, not expired, audience respected. */
function storyVisibleSql(viewer: string | null): SQL {
  return sql`s.deleted_at IS NULL AND s.expires_at > now() AND (s.audience = 'public'
    ${viewer ? sql`OR s.author_id = ${viewer} OR EXISTS (SELECT 1 FROM social_follows f WHERE f.follower_id = ${viewer} AND f.followee_id = s.author_id)` : sql``})`;
}

function postColumns(viewer: string | null): SQL {
  return sql`p.id, p.body, p.image_key AS "imageKey", p.audience, p.like_count AS "likes", p.comment_count AS "comments",
    p.created_at AS "createdAt",
    ${viewer ? sql`EXISTS (SELECT 1 FROM social_likes l WHERE l.post_id = p.id AND l.user_id = ${viewer})` : sql`false`} AS "liked",
    (p.author_id = ${viewer ?? null}::uuid) AS "mine",
    json_build_object('id', u.id, 'handle', ${handleSql}, 'firstName', u.first_name, 'lastName', u.last_name,
      'avatarKey', u.avatar_key, 'blueBadge', u.blue_badge_at IS NOT NULL, 'proSlug', ${proSlugSql}) AS author`;
}

function viewerId(c: Ctx): string | null {
  return c.var.user?.id ?? null;
}

function lang(c: Ctx): "fr" | "en" {
  return c.var.user?.language === "en" ? "en" : "fr";
}

async function findUserByHandle(db: Database, handle: string): Promise<string> {
  const h = handle.trim().toLowerCase().replace(/^@/, "");
  const [row] = (await db.execute(sql`SELECT u.id FROM users u
    WHERE (lower(u.handle) = ${h} OR (u.handle IS NULL AND lower(u.member_id) = ${h})) AND u.status = 'active' LIMIT 1`)) as unknown as { id: string }[];
  if (!row) throw new ApiError(404, "profile_not_found");
  return row.id;
}

async function profile(c: Ctx, userId: string) {
  const viewer = viewerId(c);
  const [p] = (await c.var.db.execute(sql`
    SELECT u.id, ${handleSql} AS handle, u.handle IS NOT NULL AS "handleChosen", u.first_name AS "firstName", u.last_name AS "lastName",
           u.avatar_key AS "avatarKey", u.bio, u.blue_badge_at IS NOT NULL AS "blueBadge",
           coalesce(u.cover_key, (SELECT pp.banner_key FROM pro_profiles pp WHERE pp.user_id = u.id AND ${proPubliclyVisibleSql} LIMIT 1)) AS "coverKey",
           u.cover_key IS NOT NULL AS "ownCover",
           (SELECT count(*) FROM social_stories s WHERE s.author_id = u.id AND ${storyVisibleSql(viewer)})::int AS stories,
           ${viewer ? sql`NOT EXISTS (SELECT 1 FROM social_stories s WHERE s.author_id = u.id AND ${storyVisibleSql(viewer)}
              AND NOT EXISTS (SELECT 1 FROM social_story_views v WHERE v.story_id = s.id AND v.viewer_id = ${viewer}))` : sql`false`} AS "storiesSeen",
           (SELECT count(*) FROM social_follows f JOIN users x ON x.id = f.follower_id AND x.status = 'active' WHERE f.followee_id = u.id)::int AS followers,
           (SELECT count(*) FROM social_follows f JOIN users x ON x.id = f.followee_id AND x.status = 'active' WHERE f.follower_id = u.id)::int AS following,
           (SELECT coalesce(sum(sp.like_count), 0) FROM social_posts sp WHERE sp.author_id = u.id AND sp.deleted_at IS NULL)::int AS likes,
           (u.id = ${viewer ?? null}::uuid) AS "isMe",
           ${viewer ? sql`EXISTS (SELECT 1 FROM social_follows f WHERE f.follower_id = ${viewer} AND f.followee_id = u.id)` : sql`false`} AS "iFollow",
           (SELECT json_build_object('slug', pp.slug, 'ratingAvg', pp.rating_avg::float8, 'ratingCount', pp.rating_count,
              'trades', (SELECT coalesce(json_agg(tt.name ORDER BY x.is_primary DESC, tt.name), '[]'::json) FROM pro_trades x
                 JOIN trade_translations tt ON tt.trade_id = x.trade_id AND tt.language = ${lang(c)} WHERE x.pro_id = pp.id))
            FROM pro_profiles pp WHERE pp.user_id = u.id AND ${proPubliclyVisibleSql} LIMIT 1) AS pro,
           CASE WHEN u.id = ${viewer ?? null}::uuid AND u.social_suspended_until > now() THEN u.social_suspended_until END AS "suspendedUntil"
    FROM users u WHERE u.id = ${userId} AND u.status = 'active'`)) as unknown as Record<string, unknown>[];
  if (!p) throw new ApiError(404, "profile_not_found");
  return p;
}

/* ---------------- Profiles ---------------- */

socialRoutes.get("/me", async (c) => {
  const user = requireUser(c);
  return c.json({ profile: await profile(c, user.id) });
});

socialRoutes.patch("/me", async (c) => {
  const user = requireUser(c);
  const body = await parseBody(c, z.object({
    handle: z.string().trim().toLowerCase().transform((s) => s.replace(/^@/, "")).optional(),
    bio: z.string().trim().max(160).nullable().optional(),
  }));
  if (body.handle !== undefined) {
    if (!HANDLE_RE.test(body.handle) || MEMBER_LIKE_RE.test(body.handle) || /^[._]|[._]$|\.\./.test(body.handle)) throw new ApiError(422, "handle_invalid");
    const [taken] = (await c.var.db.execute(sql`SELECT 1 FROM users WHERE lower(handle) = ${body.handle} AND id <> ${user.id}`)) as unknown[];
    if (taken) throw new ApiError(409, "handle_taken");
  }
  await c.var.db.execute(sql`UPDATE users SET
      handle = ${body.handle !== undefined ? sql`${body.handle}` : sql`handle`},
      bio = ${body.bio !== undefined ? sql`${body.bio || null}` : sql`bio`},
      updated_at = now()
    WHERE id = ${user.id}`).catch((e: unknown) => {
    const code = (e as { code?: string; cause?: { code?: string } })?.cause?.code ?? (e as { code?: string })?.code;
    if (code === "23505") throw new ApiError(409, "handle_taken");
    throw e;
  });
  return c.json({ profile: await profile(c, user.id) });
});

socialRoutes.get("/search", async (c) => {
  const { q } = parseQuery(c, z.object({ q: z.string().trim().min(1).max(60) }));
  const term = `%${q.replace(/^@/, "").replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const rows = await c.var.db.execute(sql`
    SELECT u.id, ${handleSql} AS handle, u.first_name AS "firstName", u.last_name AS "lastName", u.avatar_key AS "avatarKey",
           u.blue_badge_at IS NOT NULL AS "blueBadge", ${proSlugSql} AS "proSlug"
    FROM users u
    WHERE u.status = 'active' AND (${handleSql} ILIKE ${term} OR (u.first_name || ' ' || u.last_name) ILIKE ${term})
    ORDER BY (SELECT count(*) FROM social_follows f WHERE f.followee_id = u.id) DESC, u.first_name
    LIMIT 30`);
  return c.json({ profiles: rows });
});

socialRoutes.get("/profiles/:handle", async (c) => {
  const id = await findUserByHandle(c.var.db, c.req.param("handle"));
  return c.json({ profile: await profile(c, id) });
});

socialRoutes.get("/profiles/:handle/posts", async (c) => {
  const { before } = parseQuery(c, z.object({ before: z.string().datetime().optional() }));
  const id = await findUserByHandle(c.var.db, c.req.param("handle"));
  const viewer = viewerId(c);
  const rows = await c.var.db.execute(sql`SELECT ${postColumns(viewer)} FROM social_posts p JOIN users u ON u.id = p.author_id
    WHERE p.author_id = ${id} AND ${visibleSql(viewer)} ${before ? sql`AND p.created_at < ${before}` : sql``}
    ORDER BY p.created_at DESC LIMIT ${PAGE}`);
  return c.json({ posts: rows });
});

/** Posts the profile has liked (the J'aime tab). */
socialRoutes.get("/profiles/:handle/liked", async (c) => {
  const id = await findUserByHandle(c.var.db, c.req.param("handle"));
  const viewer = viewerId(c);
  const rows = await c.var.db.execute(sql`SELECT ${postColumns(viewer)} FROM social_likes lk
    JOIN social_posts p ON p.id = lk.post_id JOIN users u ON u.id = p.author_id
    WHERE lk.user_id = ${id} AND ${visibleSql(viewer)} ORDER BY lk.created_at DESC LIMIT 60`);
  return c.json({ posts: rows });
});

socialRoutes.get("/profiles/:handle/:list{followers|following}", async (c) => {
  const id = await findUserByHandle(c.var.db, c.req.param("handle"));
  const followers = c.req.param("list") === "followers";
  const rows = await c.var.db.execute(sql`
    SELECT u.id, ${handleSql} AS handle, u.first_name AS "firstName", u.last_name AS "lastName", u.avatar_key AS "avatarKey",
           u.blue_badge_at IS NOT NULL AS "blueBadge", ${proSlugSql} AS "proSlug"
    FROM social_follows f JOIN users u ON u.id = ${followers ? sql`f.follower_id` : sql`f.followee_id`}
    WHERE ${followers ? sql`f.followee_id` : sql`f.follower_id`} = ${id} AND u.status = 'active'
    ORDER BY f.created_at DESC LIMIT 200`);
  return c.json({ profiles: rows });
});

socialRoutes.post("/profiles/:handle/follow", async (c) => {
  const user = requireUser(c);
  const id = await findUserByHandle(c.var.db, c.req.param("handle"));
  if (id === user.id) throw new ApiError(422, "cannot_follow_self");
  const added = (await c.var.db.execute(sql`INSERT INTO social_follows (follower_id, followee_id) VALUES (${user.id}, ${id})
    ON CONFLICT DO NOTHING RETURNING 1`)) as unknown[];
  if (added.length) {
    const [me] = (await c.var.db.execute(sql`SELECT u.first_name || ' ' || u.last_name AS name, ${handleSql} AS handle FROM users u WHERE u.id = ${user.id}`)) as unknown as { name: string; handle: string }[];
    await notify(c.var.db, id, "social.follow", { fr: `${me.name} s'est abonné à votre profil`, en: `${me.name} followed you` }, null, `/u/${me.handle}`);
  }
  return c.json({ profile: await profile(c, id) });
});

socialRoutes.delete("/profiles/:handle/follow", async (c) => {
  const user = requireUser(c);
  const id = await findUserByHandle(c.var.db, c.req.param("handle"));
  await c.var.db.execute(sql`DELETE FROM social_follows WHERE follower_id = ${user.id} AND followee_id = ${id}`);
  return c.json({ profile: await profile(c, id) });
});

/* ---------------- Feed and posts ---------------- */

socialRoutes.get("/feed", async (c) => {
  const p = parseQuery(c, z.object({ tab: z.enum(["all", "following"]).default("all"), before: z.string().datetime().optional() }));
  const viewer = viewerId(c);
  if (p.tab === "following" && !viewer) throw new ApiError(401, "unauthenticated");
  const rows = await c.var.db.execute(sql`SELECT ${postColumns(viewer)} FROM social_posts p JOIN users u ON u.id = p.author_id
    WHERE ${visibleSql(viewer)}
      ${p.tab === "following" ? sql`AND (p.author_id = ${viewer} OR EXISTS (SELECT 1 FROM social_follows f WHERE f.follower_id = ${viewer} AND f.followee_id = p.author_id))` : sql``}
      ${p.before ? sql`AND p.created_at < ${p.before}` : sql``}
    ORDER BY p.created_at DESC LIMIT ${PAGE}`);
  return c.json({ posts: rows });
});

async function assertCanPublish(c: Ctx, userId: string) {
  const [row] = (await c.var.db.execute(sql`SELECT social_suspended_until AS until FROM users WHERE id = ${userId} AND social_suspended_until > now()`)) as unknown as { until: string }[];
  if (row) throw new ApiError(403, "social_suspended");
}

socialRoutes.post("/posts", async (c) => {
  const user = requireUser(c);
  await assertCanPublish(c, user.id);
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ApiError(422, "invalid_body");
  const text = String(form.get("body") ?? "").trim().slice(0, 2000) || null;
  const audience = form.get("audience") === "followers" ? "followers" : "public";
  const file = form.get("file");
  let imageKey: string | null = null;
  if (file && typeof file !== "string" && file.size > 0) {
    const img = await readImage(c, MAX_BANNER_BYTES);
    imageKey = `public/social/${user.id}/${randomToken(12)}.${img.ext}`;
    await putObject(c.env, c.var.db, imageKey, img.file);
  }
  if (!text && !imageKey) throw new ApiError(422, "post_empty");
  const [row] = (await c.var.db.execute(sql`INSERT INTO social_posts (author_id, body, image_key, audience)
    VALUES (${user.id}, ${text}, ${imageKey}, ${audience}) RETURNING id`)) as unknown as { id: string }[];
  return c.json({ id: row.id }, 201);
});

async function loadPost(c: Ctx, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "post_not_found");
  const viewer = viewerId(c);
  const [post] = (await c.var.db.execute(sql`SELECT ${postColumns(viewer)}, p.author_id AS "authorId" FROM social_posts p JOIN users u ON u.id = p.author_id
    WHERE p.id = ${id} AND ${visibleSql(viewer)}`)) as unknown as (Record<string, unknown> & { authorId: string; body: string | null })[];
  if (!post) throw new ApiError(404, "post_not_found");
  return post;
}

socialRoutes.get("/posts/:id", async (c) => {
  const post = await loadPost(c, c.req.param("id"));
  const viewer = viewerId(c);
  const comments = await c.var.db.execute(sql`
    SELECT cm.id, cm.body, cm.created_at AS "createdAt", (cm.author_id = ${viewer ?? null}::uuid) AS mine,
           json_build_object('id', u.id, 'handle', ${handleSql}, 'firstName', u.first_name, 'lastName', u.last_name,
             'avatarKey', u.avatar_key, 'blueBadge', u.blue_badge_at IS NOT NULL) AS author
    FROM social_comments cm JOIN users u ON u.id = cm.author_id
    WHERE cm.post_id = ${post.id as string} AND cm.deleted_at IS NULL AND u.status = 'active'
    ORDER BY cm.created_at LIMIT 300`);
  const { authorId: _a, ...rest } = post;
  return c.json({ post: rest, comments });
});

socialRoutes.delete("/posts/:id", async (c) => {
  const user = requireUser(c);
  const rows = (await c.var.db.execute(sql`UPDATE social_posts SET deleted_at = now(), deleted_by = ${user.id}, deleted_reason = 'author'
    WHERE id = ${c.req.param("id")}::uuid AND author_id = ${user.id} AND deleted_at IS NULL RETURNING id`).catch(() => [])) as unknown[];
  if (!rows.length) throw new ApiError(404, "post_not_found");
  return c.json({ ok: true });
});

socialRoutes.post("/posts/:id/like", async (c) => {
  const user = requireUser(c);
  const post = await loadPost(c, c.req.param("id"));
  const [row] = (await c.var.db.execute(sql`
    WITH ins AS (INSERT INTO social_likes (post_id, user_id) VALUES (${post.id as string}, ${user.id}) ON CONFLICT DO NOTHING RETURNING 1)
    UPDATE social_posts SET like_count = like_count + (SELECT count(*) FROM ins) WHERE id = ${post.id as string}
    RETURNING like_count AS likes, (SELECT count(*) FROM ins)::int AS added`)) as unknown as { likes: number; added: number }[];
  if (row.added && post.authorId !== user.id) {
    await notify(c.var.db, post.authorId, "social.like",
      { fr: `${user.firstName} ${user.lastName} aime votre publication`, en: `${user.firstName} ${user.lastName} liked your post` },
      post.body ? { fr: post.body.slice(0, 120), en: post.body.slice(0, 120) } : null, `/fil/${post.id as string}`);
  }
  return c.json({ likes: row.likes, liked: true });
});

socialRoutes.delete("/posts/:id/like", async (c) => {
  const user = requireUser(c);
  const post = await loadPost(c, c.req.param("id"));
  const [row] = (await c.var.db.execute(sql`
    WITH del AS (DELETE FROM social_likes WHERE post_id = ${post.id as string} AND user_id = ${user.id} RETURNING 1)
    UPDATE social_posts SET like_count = greatest(0, like_count - (SELECT count(*) FROM del)) WHERE id = ${post.id as string}
    RETURNING like_count AS likes`)) as unknown as { likes: number }[];
  return c.json({ likes: row.likes, liked: false });
});

socialRoutes.post("/posts/:id/comments", async (c) => {
  const user = requireUser(c);
  await assertCanPublish(c, user.id);
  const post = await loadPost(c, c.req.param("id"));
  const { body } = await parseBody(c, z.object({ body: z.string().trim().min(1).max(500) }));
  const [row] = (await c.var.db.execute(sql`
    WITH ins AS (INSERT INTO social_comments (post_id, author_id, body) VALUES (${post.id as string}, ${user.id}, ${body}) RETURNING id)
    UPDATE social_posts SET comment_count = comment_count + 1 WHERE id = ${post.id as string}
    RETURNING (SELECT id FROM ins) AS id`)) as unknown as { id: string }[];
  if (post.authorId !== user.id) {
    await notify(c.var.db, post.authorId, "social.comment",
      { fr: `${user.firstName} ${user.lastName} a commenté votre publication`, en: `${user.firstName} ${user.lastName} commented on your post` },
      { fr: body.slice(0, 120), en: body.slice(0, 120) }, `/fil/${post.id as string}`);
  }
  return c.json({ id: row.id }, 201);
});

socialRoutes.delete("/comments/:id", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "comment_not_found");
  // The author of a comment, or the author of the post, can take it down.
  const rows = (await c.var.db.execute(sql`
    WITH del AS (UPDATE social_comments cm SET deleted_at = now() FROM social_posts p
      WHERE cm.id = ${id} AND p.id = cm.post_id AND cm.deleted_at IS NULL AND (cm.author_id = ${user.id} OR p.author_id = ${user.id})
      RETURNING cm.post_id)
    UPDATE social_posts SET comment_count = greatest(0, comment_count - 1) WHERE id IN (SELECT post_id FROM del) RETURNING id`)) as unknown[];
  if (!rows.length) throw new ApiError(404, "comment_not_found");
  return c.json({ ok: true });
});

/** Reports counted for the alert: those made since the administration last kept the post. */
const openReportsSql = sql`(SELECT count(*) FROM social_reports r WHERE r.post_id = p.id AND r.created_at > coalesce(p.reviewed_at, '-infinity'::timestamptz))::int`;

socialRoutes.post("/posts/:id/report", async (c) => {
  const user = requireUser(c);
  const post = await loadPost(c, c.req.param("id"));
  if (post.authorId === user.id) throw new ApiError(422, "cannot_report_own_post");
  const { reason } = await parseBody(c, z.object({ reason: z.enum(REPORT_REASONS) }));
  const added = (await c.var.db.execute(sql`INSERT INTO social_reports (post_id, reporter_id, reason) VALUES (${post.id as string}, ${user.id}, ${reason})
    ON CONFLICT (post_id, reporter_id) DO NOTHING RETURNING 1`)) as unknown[];
  if (added.length) {
    const [row] = (await c.var.db.execute(sql`SELECT ${openReportsSql} AS n FROM social_posts p WHERE p.id = ${post.id as string}`)) as unknown as { n: number }[];
    // Told once, when the post reaches the threshold.
    if (row?.n === REPORTS_BEFORE_ALERT) {
      const admins = (await c.var.db.execute(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions ap ON ap.role_id = u.admin_role_id
        WHERE ap.permission = 'moderation.manage' AND u.status = 'active'`)) as unknown as { id: string }[];
      for (const a of admins) {
        await notify(c.var.db, a.id, "social.flagged", { fr: `Fil d'actualité : publication signalée ${row.n} fois`, en: `News feed: post reported ${row.n} times` },
          { fr: "Publication en rouge, à examiner.", en: "Post flagged, to review." }, "/admin/fil");
      }
    }
  }
  return c.json({ ok: true });
});

/* ---------------- Stories (Romaric, 2026-12-16) ----------------
 * A photo with a short text if wanted, seen for 24 hours by everyone or by the followers only.
 * The author sees how many people watched it, and who. Reports follow the same rule as posts. */

const STORY_CAPTION_MAX = 100;

const authorJson = sql`json_build_object('id', u.id, 'handle', ${handleSql}, 'firstName', u.first_name, 'lastName', u.last_name,
  'avatarKey', u.avatar_key, 'blueBadge', u.blue_badge_at IS NOT NULL)`;

/** The row of rounds at the top of the feed: my own stories first, then followed profiles with stories not yet seen first. */
socialRoutes.get("/stories/tray", async (c) => {
  const viewer = viewerId(c);
  if (!viewer) return c.json({ authors: [] });
  const rows = await c.var.db.execute(sql`
    SELECT ${authorJson} AS author, count(*)::int AS count, max(s.created_at) AS "latestAt",
           bool_and(EXISTS (SELECT 1 FROM social_story_views v WHERE v.story_id = s.id AND v.viewer_id = ${viewer}) OR s.author_id = ${viewer}) AS seen,
           (u.id = ${viewer}) AS mine
    FROM social_stories s JOIN users u ON u.id = s.author_id AND u.status = 'active'
    WHERE ${storyVisibleSql(viewer)}
      AND (s.author_id = ${viewer} OR EXISTS (SELECT 1 FROM social_follows f WHERE f.follower_id = ${viewer} AND f.followee_id = s.author_id))
    GROUP BY u.id
    ORDER BY (u.id = ${viewer}) DESC, seen, max(s.created_at) DESC
    LIMIT 60`);
  return c.json({ authors: rows });
});

/** The stories of one profile, oldest first, as they play. */
socialRoutes.get("/profiles/:handle/stories", async (c) => {
  const id = await findUserByHandle(c.var.db, c.req.param("handle"));
  const viewer = viewerId(c);
  const rows = await c.var.db.execute(sql`
    SELECT s.id, s.image_key AS "imageKey", s.caption, s.audience, s.created_at AS "createdAt", s.expires_at AS "expiresAt",
           (s.author_id = ${viewer ?? null}::uuid) AS mine,
           ${viewer ? sql`EXISTS (SELECT 1 FROM social_story_views v WHERE v.story_id = s.id AND v.viewer_id = ${viewer})` : sql`false`} AS seen,
           CASE WHEN s.author_id = ${viewer ?? null}::uuid THEN (SELECT count(*) FROM social_story_views v WHERE v.story_id = s.id)::int END AS views,
           ${authorJson} AS author
    FROM social_stories s JOIN users u ON u.id = s.author_id AND u.status = 'active'
    WHERE s.author_id = ${id} AND ${storyVisibleSql(viewer)}
    ORDER BY s.created_at LIMIT 50`);
  return c.json({ stories: rows });
});

socialRoutes.post("/stories", async (c) => {
  const user = requireUser(c);
  await assertCanPublish(c, user.id);
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ApiError(422, "invalid_body");
  const caption = String(form.get("caption") ?? "").trim().slice(0, STORY_CAPTION_MAX) || null;
  const audience = form.get("audience") === "followers" ? "followers" : "public";
  const img = await readImage(c, MAX_BANNER_BYTES);
  const key = `public/stories/${user.id}/${randomToken(12)}.${img.ext}`;
  await putObject(c.env, c.var.db, key, img.file);
  const [row] = (await c.var.db.execute(sql`INSERT INTO social_stories (author_id, image_key, caption, audience)
    VALUES (${user.id}, ${key}, ${caption}, ${audience}) RETURNING id`)) as unknown as { id: string }[];
  return c.json({ id: row.id }, 201);
});

async function loadStory(c: Ctx, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "story_not_found");
  const viewer = viewerId(c);
  const [row] = (await c.var.db.execute(sql`SELECT s.id, s.author_id AS "authorId" FROM social_stories s JOIN users u ON u.id = s.author_id AND u.status = 'active'
    WHERE s.id = ${id} AND ${storyVisibleSql(viewer)}`)) as unknown as { id: string; authorId: string }[];
  if (!row) throw new ApiError(404, "story_not_found");
  return row;
}

socialRoutes.post("/stories/:id/view", async (c) => {
  const user = requireUser(c);
  const story = await loadStory(c, c.req.param("id"));
  if (story.authorId !== user.id) {
    await c.var.db.execute(sql`INSERT INTO social_story_views (story_id, viewer_id) VALUES (${story.id}, ${user.id}) ON CONFLICT DO NOTHING`);
  }
  return c.json({ ok: true });
});

/** Who watched my story. */
socialRoutes.get("/stories/:id/viewers", async (c) => {
  const user = requireUser(c);
  const story = await loadStory(c, c.req.param("id"));
  if (story.authorId !== user.id) throw new ApiError(404, "story_not_found");
  const rows = await c.var.db.execute(sql`
    SELECT u.id, ${handleSql} AS handle, u.first_name AS "firstName", u.last_name AS "lastName", u.avatar_key AS "avatarKey",
           u.blue_badge_at IS NOT NULL AS "blueBadge", ${proSlugSql} AS "proSlug"
    FROM social_story_views v JOIN users u ON u.id = v.viewer_id AND u.status = 'active'
    WHERE v.story_id = ${story.id} ORDER BY v.viewed_at DESC LIMIT 500`);
  return c.json({ profiles: rows });
});

socialRoutes.delete("/stories/:id", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "story_not_found");
  const rows = (await c.var.db.execute(sql`UPDATE social_stories SET deleted_at = now(), deleted_by = ${user.id}, deleted_reason = 'author'
    WHERE id = ${id} AND author_id = ${user.id} AND deleted_at IS NULL RETURNING id`)) as unknown[];
  if (!rows.length) throw new ApiError(404, "story_not_found");
  return c.json({ ok: true });
});

const openStoryReportsSql = sql`(SELECT count(*) FROM social_story_reports r WHERE r.story_id = s.id AND r.created_at > coalesce(s.reviewed_at, '-infinity'::timestamptz))::int`;

socialRoutes.post("/stories/:id/report", async (c) => {
  const user = requireUser(c);
  const story = await loadStory(c, c.req.param("id"));
  if (story.authorId === user.id) throw new ApiError(422, "cannot_report_own_post");
  const { reason } = await parseBody(c, z.object({ reason: z.enum(REPORT_REASONS) }));
  const added = (await c.var.db.execute(sql`INSERT INTO social_story_reports (story_id, reporter_id, reason) VALUES (${story.id}, ${user.id}, ${reason})
    ON CONFLICT (story_id, reporter_id) DO NOTHING RETURNING 1`)) as unknown[];
  if (added.length) {
    const [row] = (await c.var.db.execute(sql`SELECT ${openStoryReportsSql} AS n FROM social_stories s WHERE s.id = ${story.id}`)) as unknown as { n: number }[];
    if (row?.n === REPORTS_BEFORE_ALERT) {
      const admins = (await c.var.db.execute(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions ap ON ap.role_id = u.admin_role_id
        WHERE ap.permission = 'moderation.manage' AND u.status = 'active'`)) as unknown as { id: string }[];
      for (const a of admins) {
        await notify(c.var.db, a.id, "social.flagged", { fr: `Story signalée ${row.n} fois`, en: `Story reported ${row.n} times` },
          { fr: "Story en rouge, à examiner.", en: "Story flagged, to review." }, "/admin/fil");
      }
    }
  }
  return c.json({ ok: true });
});

/* ---------------- Administration ---------------- */

adminSocialRoutes.get("/stats", async (c) => {
  requirePermission(c, "moderation.manage");
  const [row] = await c.var.db.execute(sql`SELECT
    (SELECT count(*) FROM social_posts WHERE created_at > date_trunc('day', now()))::int AS today,
    (SELECT count(*) FROM social_posts p WHERE p.deleted_at IS NULL AND ${openReportsSql} >= ${REPORTS_BEFORE_ALERT})::int AS flagged,
    (SELECT count(*) FROM social_posts WHERE deleted_at > now() - interval '7 days' AND deleted_reason IS DISTINCT FROM 'author')::int AS "deletedWeek",
    (SELECT count(*) FROM users WHERE social_suspended_until > now())::int AS suspended`);
  return c.json(row);
});

adminSocialRoutes.get("/posts", async (c) => {
  requirePermission(c, "moderation.manage");
  const p = parseQuery(c, z.object({ view: z.enum(["reported", "all", "deleted"]).default("reported"), page: z.coerce.number().int().min(1).default(1) }));
  const where = p.view === "reported"
    ? sql`p.deleted_at IS NULL AND ${openReportsSql} > 0`
    : p.view === "deleted" ? sql`p.deleted_at IS NOT NULL AND p.deleted_reason IS DISTINCT FROM 'author'` : sql`p.deleted_at IS NULL`;
  const order = p.view === "reported" ? sql`${openReportsSql} DESC, p.created_at DESC` : p.view === "deleted" ? sql`p.deleted_at DESC` : sql`p.created_at DESC`;
  const rows = await c.var.db.execute(sql`
    SELECT p.id, p.body, p.image_key AS "imageKey", p.audience, p.created_at AS "createdAt", p.deleted_at AS "deletedAt", p.deleted_reason AS "deletedReason",
           p.like_count AS likes, p.comment_count AS comments, ${openReportsSql} AS reports,
           (SELECT coalesce(json_agg(DISTINCT r.reason), '[]'::json) FROM social_reports r WHERE r.post_id = p.id AND r.created_at > coalesce(p.reviewed_at, '-infinity'::timestamptz)) AS reasons,
           u.id AS "authorId", ${handleSql} AS handle, u.first_name || ' ' || u.last_name AS "authorName", u.member_id AS "memberId",
           u.social_suspended_until > now() AS "authorSuspended",
           count(*) OVER() AS total
    FROM social_posts p JOIN users u ON u.id = p.author_id
    WHERE ${where} ORDER BY ${order} LIMIT 50 OFFSET ${(p.page - 1) * 50}`);
  return c.json({ posts: rows.map(({ total: _t, ...r }) => r), total: rows.length ? Number((rows[0] as { total: number }).total) : 0 });
});

async function adminPost(c: Ctx, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "post_not_found");
  const [row] = (await c.var.db.execute(sql`SELECT id, author_id AS "authorId", body, deleted_at AS "deletedAt" FROM social_posts WHERE id = ${id}`)) as unknown as
    { id: string; authorId: string; body: string | null; deletedAt: string | null }[];
  if (!row) throw new ApiError(404, "post_not_found");
  return row;
}

const excerpt = (b: string | null) => (b ? `« ${b.length > 80 ? `${b.slice(0, 80)}…` : b} »` : "");

adminSocialRoutes.post("/posts/:id/keep", async (c) => {
  const actor = requirePermission(c, "moderation.manage");
  const post = await adminPost(c, c.req.param("id"));
  await c.var.db.execute(sql`UPDATE social_posts SET reviewed_at = now(), reviewed_by = ${actor.id} WHERE id = ${post.id}`);
  await audit(c, "social.post_kept", "social_post", post.id);
  return c.json({ ok: true });
});

adminSocialRoutes.post("/posts/:id/delete", async (c) => {
  const actor = requirePermission(c, "moderation.manage");
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(300) }));
  const post = await adminPost(c, c.req.param("id"));
  if (post.deletedAt) throw new ApiError(409, "post_already_deleted");
  await c.var.db.execute(sql`UPDATE social_posts SET deleted_at = now(), deleted_by = ${actor.id}, deleted_reason = ${reason},
    reviewed_at = now(), reviewed_by = ${actor.id} WHERE id = ${post.id}`);
  await notify(c.var.db, post.authorId, "social.post_deleted",
    { fr: "Votre publication a été retirée du fil", en: "Your post was removed from the feed" },
    { fr: `${excerpt(post.body)} Motif : ${reason}`.trim(), en: `${excerpt(post.body)} Reason: ${reason}`.trim() }, "/profil");
  await audit(c, "social.post_deleted", "social_post", post.id, { reason });
  return c.json({ ok: true });
});

adminSocialRoutes.post("/posts/:id/restore", async (c) => {
  requirePermission(c, "moderation.manage");
  const post = await adminPost(c, c.req.param("id"));
  await c.var.db.execute(sql`UPDATE social_posts SET deleted_at = NULL, deleted_by = NULL, deleted_reason = NULL
    WHERE id = ${post.id} AND deleted_reason IS DISTINCT FROM 'author'`);
  await audit(c, "social.post_restored", "social_post", post.id);
  return c.json({ ok: true });
});

/** Bars the author from publishing and commenting for 30 days; the rest of the account stays open. */
adminSocialRoutes.post("/posts/:id/suspend-author", async (c) => {
  const actor = requirePermission(c, "moderation.manage");
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(300) }));
  const post = await adminPost(c, c.req.param("id"));
  await c.var.db.execute(sql`UPDATE users SET social_suspended_until = now() + make_interval(days => ${SUSPENSION_DAYS}) WHERE id = ${post.authorId}`);
  if (!post.deletedAt) {
    await c.var.db.execute(sql`UPDATE social_posts SET deleted_at = now(), deleted_by = ${actor.id}, deleted_reason = ${reason},
      reviewed_at = now(), reviewed_by = ${actor.id} WHERE id = ${post.id}`);
  }
  await notify(c.var.db, post.authorId, "social.suspended",
    { fr: `Publication suspendue ${SUSPENSION_DAYS} jours`, en: `Posting suspended for ${SUSPENSION_DAYS} days` },
    { fr: `Vous ne pouvez plus publier ni commenter dans le fil pendant ${SUSPENSION_DAYS} jours. Motif : ${reason}`,
      en: `You cannot post or comment in the feed for ${SUSPENSION_DAYS} days. Reason: ${reason}` }, "/profil");
  await audit(c, "social.author_suspended", "user", post.authorId, { reason, postId: post.id });
  return c.json({ ok: true });
});

adminSocialRoutes.post("/users/:id/unsuspend", async (c) => {
  requirePermission(c, "moderation.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "user_not_found");
  await c.var.db.execute(sql`UPDATE users SET social_suspended_until = NULL WHERE id = ${id}`);
  await notify(c.var.db, id, "social.unsuspended", { fr: "Vous pouvez de nouveau publier dans le fil", en: "You can post in the feed again" }, null, "/fil");
  await audit(c, "social.author_unsuspended", "user", id);
  return c.json({ ok: true });
});

/* ---------------- Administration: stories ---------------- */

adminSocialRoutes.get("/stories", async (c) => {
  requirePermission(c, "moderation.manage");
  const rows = await c.var.db.execute(sql`
    SELECT s.id, s.image_key AS "imageKey", s.caption, s.audience, s.created_at AS "createdAt", s.expires_at AS "expiresAt",
           ${openStoryReportsSql} AS reports,
           (SELECT coalesce(json_agg(DISTINCT r.reason), '[]'::json) FROM social_story_reports r WHERE r.story_id = s.id AND r.created_at > coalesce(s.reviewed_at, '-infinity'::timestamptz)) AS reasons,
           u.id AS "authorId", ${handleSql} AS handle, u.first_name || ' ' || u.last_name AS "authorName", u.member_id AS "memberId",
           u.social_suspended_until > now() AS "authorSuspended"
    FROM social_stories s JOIN users u ON u.id = s.author_id
    WHERE s.deleted_at IS NULL AND ${openStoryReportsSql} > 0
    ORDER BY ${openStoryReportsSql} DESC, s.created_at DESC LIMIT 100`);
  return c.json({ stories: rows });
});

async function adminStory(c: Ctx, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "story_not_found");
  const [row] = (await c.var.db.execute(sql`SELECT id, author_id AS "authorId", caption, deleted_at AS "deletedAt" FROM social_stories WHERE id = ${id}`)) as unknown as
    { id: string; authorId: string; caption: string | null; deletedAt: string | null }[];
  if (!row) throw new ApiError(404, "story_not_found");
  return row;
}

adminSocialRoutes.post("/stories/:id/keep", async (c) => {
  const actor = requirePermission(c, "moderation.manage");
  const story = await adminStory(c, c.req.param("id"));
  await c.var.db.execute(sql`UPDATE social_stories SET reviewed_at = now(), reviewed_by = ${actor.id} WHERE id = ${story.id}`);
  await audit(c, "social.story_kept", "social_story", story.id);
  return c.json({ ok: true });
});

adminSocialRoutes.post("/stories/:id/delete", async (c) => {
  const actor = requirePermission(c, "moderation.manage");
  const { reason, suspend } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(300), suspend: z.boolean().default(false) }));
  const story = await adminStory(c, c.req.param("id"));
  if (!story.deletedAt) {
    await c.var.db.execute(sql`UPDATE social_stories SET deleted_at = now(), deleted_by = ${actor.id}, deleted_reason = ${reason},
      reviewed_at = now(), reviewed_by = ${actor.id} WHERE id = ${story.id}`);
  }
  if (suspend) {
    await c.var.db.execute(sql`UPDATE users SET social_suspended_until = now() + make_interval(days => ${SUSPENSION_DAYS}) WHERE id = ${story.authorId}`);
    await notify(c.var.db, story.authorId, "social.suspended",
      { fr: `Publication suspendue ${SUSPENSION_DAYS} jours`, en: `Posting suspended for ${SUSPENSION_DAYS} days` },
      { fr: `Vous ne pouvez plus publier, commenter ni ajouter de story pendant ${SUSPENSION_DAYS} jours. Motif : ${reason}`,
        en: `You cannot post, comment or add stories for ${SUSPENSION_DAYS} days. Reason: ${reason}` }, "/profil");
    await audit(c, "social.author_suspended", "user", story.authorId, { reason, storyId: story.id });
  } else {
    await notify(c.var.db, story.authorId, "social.post_deleted",
      { fr: "Votre story a été retirée", en: "Your story was removed" },
      { fr: `Motif : ${reason}`, en: `Reason: ${reason}` }, "/profil");
  }
  await audit(c, "social.story_deleted", "social_story", story.id, { reason, suspend });
  return c.json({ ok: true });
});
