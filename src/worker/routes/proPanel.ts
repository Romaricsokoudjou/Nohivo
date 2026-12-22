import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody } from "../lib/http";
import { requirePermission } from "../lib/session";
import { audit } from "../lib/audit";
import { notify } from "../lib/notify";

/**
 * The panel that opens under a professional in every ADMIN list (Romaric, 2026-12-21: « je dois avoir la possibilité
 * de toucher, et un déroulé s'ouvre … Même une fois validé, je peux supprimer quand je veux … bâche bleue … couronne en
 * or de mérite … Ainsi que pour tous les pros »). Validating and refusing use each list's own route; this file gives
 * the owner's badges and the removal, which hides the professional from NOHIVO and keeps every record in the database.
 */
export const adminProPanelRoutes = new Hono<AppEnv>();

const KINDS = ["workers", "claim", "lingo", "supplier", "place", "courier", "care"] as const;
type Kind = (typeof KINDS)[number];

const PERMS: Record<Kind, [string, ...string[]]> = {
  workers: ["pros.verify"],
  claim: ["pros.verify", "place.manage"],
  lingo: ["pros.verify", "lingo.manage"],
  supplier: ["store.sellers"],
  place: ["place.manage"],
  courier: ["pros.verify", "ride.manage"],
  care: ["care.manage"],
};

/** Owner of the row, its status in its own list and whether it is already removed from NOHIVO. */
const OWNER: Record<Kind, (id: string) => ReturnType<typeof sql>> = {
  workers: (id) => sql`SELECT pp.user_id AS "userId", pp.display_name AS name, pp.verification_status::text AS status,
      (pp.verification_status = 'rejected' AND NOT pp.published) AS removed FROM pro_profiles pp WHERE pp.id = ${id}`,
  claim: (id) => sql`SELECT bc.user_id AS "userId", coalesce(kb.name, bc.proposed_name) AS name, bc.status,
      bc.status = 'rejected' AS removed FROM business_claims bc LEFT JOIN known_businesses kb ON kb.id = bc.known_business_id WHERE bc.id = ${id}`,
  lingo: (id) => sql`SELECT pp.user_id AS "userId", pp.display_name AS name, o.status::text AS status, o.status = 'rejected' AS removed
      FROM teacher_offers o JOIN pro_profiles pp ON pp.id = o.pro_id WHERE o.id = ${id}`,
  supplier: (id) => sql`SELECT s.user_id AS "userId", trim(u.first_name || ' ' || u.last_name) AS name, s.status, s.status = 'suspended' AS removed
      FROM store_suppliers s JOIN users u ON u.id = s.user_id WHERE s.user_id = ${id}`,
  place: (id) => sql`SELECT owner_id AS "userId", trade_name AS name, status::text AS status, status::text IN ('suspended', 'refused') AS removed
      FROM lodging_establishments WHERE id = ${id}`,
  courier: (id) => sql`SELECT co.user_id AS "userId", trim(u.first_name || ' ' || u.last_name) AS name, co.verification_status::text AS status,
      co.verification_status = 'rejected' AS removed FROM couriers co JOIN users u ON u.id = co.user_id WHERE co.id = ${id}`,
  care: (id) => sql`SELECT cc.user_id AS "userId", trim(u.first_name || ' ' || u.last_name) AS name, cc.status, cc.status IN ('suspended', 'rejected') AS removed
      FROM care_candidates cc JOIN users u ON u.id = cc.user_id WHERE cc.id = ${id}`,
};

type Owner = { userId: string; name: string; status: string; removed: boolean };

function target(c: Context<AppEnv>) {
  const kind = z.enum(KINDS).safeParse(c.req.param("kind"));
  const id = z.string().uuid().safeParse(c.req.param("id"));
  if (!kind.success || !id.success) throw new ApiError(404, "not_found");
  const actor = requirePermission(c, ...PERMS[kind.data]);
  return { kind: kind.data, id: id.data, actor };
}

async function loadOwner(c: Context<AppEnv>, kind: Kind, id: string): Promise<Owner> {
  const rows = (await c.var.db.execute(OWNER[kind](id))) as unknown as Owner[];
  if (!rows[0]) throw new ApiError(404, "not_found");
  return rows[0];
}

adminProPanelRoutes.get("/:kind/:id", async (c) => {
  const { kind, id } = target(c);
  const owner = await loadOwner(c, kind, id);
  const [marks] = (await c.var.db.execute(sql`
    SELECT blue_badge_at IS NOT NULL AS "blueBadge", merit_crown_at IS NOT NULL AS "meritCrown", member_id AS "memberId"
    FROM users WHERE id = ${owner.userId} AND deleted_at IS NULL`)) as unknown as { blueBadge: boolean; meritCrown: boolean; memberId: string }[];
  if (!marks) throw new ApiError(404, "user_not_found");
  return c.json({ ...owner, ...marks });
});

/** Blue badge of verification and gold crown of merit, both on the owner's account so they show in every app. */
adminProPanelRoutes.post("/:kind/:id/marks", async (c) => {
  const { kind, id, actor } = target(c);
  const body = await parseBody(c, z.object({ blueBadge: z.boolean().optional(), meritCrown: z.boolean().optional() }));
  if (body.blueBadge === undefined && body.meritCrown === undefined) throw new ApiError(422, "validation_failed");
  const owner = await loadOwner(c, kind, id);
  const sets = [];
  if (body.blueBadge !== undefined) {
    sets.push(body.blueBadge ? sql`blue_badge_at = coalesce(blue_badge_at, now()), blue_badge_by = ${actor.id}` : sql`blue_badge_at = NULL, blue_badge_by = NULL`);
  }
  if (body.meritCrown !== undefined) {
    sets.push(body.meritCrown ? sql`merit_crown_at = coalesce(merit_crown_at, now()), merit_crown_by = ${actor.id}` : sql`merit_crown_at = NULL, merit_crown_by = NULL`);
  }
  const done = await c.var.db.execute(sql`UPDATE users SET ${sql.join(sets, sql`, `)}, updated_at = now()
    WHERE id = ${owner.userId} AND deleted_at IS NULL RETURNING id`);
  if (!done[0]) throw new ApiError(404, "user_not_found");
  if (body.blueBadge !== undefined) await audit(c, body.blueBadge ? "user.blue_badge_granted" : "user.blue_badge_removed", "user", owner.userId, { from: kind });
  if (body.meritCrown !== undefined) {
    await audit(c, body.meritCrown ? "user.merit_crown_granted" : "user.merit_crown_removed", "user", owner.userId, { from: kind });
    if (body.meritCrown) {
      await notify(c.var.db, owner.userId, "user.merit_crown", { fr: "Vous recevez la couronne en or NOHIVO", en: "You receive the NOHIVO gold crown" },
        { fr: "Elle récompense la qualité de votre travail et s'affiche près de votre nom.", en: "It rewards the quality of your work and shows next to your name." }, null);
    }
  }
  return c.json({ ok: true });
});

/**
 * Removes the professional from NOHIVO at any time, validated or not, with a reason sent to them. Nothing is erased:
 * the row moves to its list's refused or suspended state, so its history stays and the decision can be revisited.
 */
adminProPanelRoutes.post("/:kind/:id/remove", async (c) => {
  const { kind, id, actor } = target(c);
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(1000) }));
  const db = c.var.db;
  const owner = await loadOwner(c, kind, id);
  let link = "/pro";
  await db.transaction(async (tx) => {
    switch (kind) {
      case "workers":
        await tx.execute(sql`UPDATE pro_profiles SET verification_status = 'rejected', published = false, verified_at = NULL, verified_by = NULL,
          rejection_reason = ${reason}, updated_at = now() WHERE id = ${id}`);
        break;
      case "claim": {
        const [claim] = (await tx.execute(sql`SELECT kind, status, known_business_id AS "knownBusinessId", pro_id AS "proId"
          FROM business_claims WHERE id = ${id} FOR UPDATE`)) as unknown as { kind: string; status: string; knownBusinessId: string | null; proId: string | null }[];
        if (claim.status === "approved" && claim.knownBusinessId) {
          // The listing becomes free to claim again; the pressing's profile or the hotel's PLACE listing leaves NOHIVO.
          const [kb] = (await tx.execute(sql`SELECT claimed_pro_id AS "proId", claimed_establishment_id AS "establishmentId"
            FROM known_businesses WHERE id = ${claim.knownBusinessId} FOR UPDATE`)) as unknown as { proId: string | null; establishmentId: string | null }[];
          await tx.execute(sql`UPDATE known_businesses SET status = 'unclaimed', claimed_pro_id = NULL, claimed_at = NULL,
            claimed_establishment_id = NULL WHERE id = ${claim.knownBusinessId}`);
          const proId = kb?.proId ?? claim.proId;
          if (claim.kind === "pressing" && proId) {
            await tx.execute(sql`UPDATE pro_profiles SET published = false, updated_at = now() WHERE id = ${proId}`);
          }
          if (claim.kind === "hotel" && kb?.establishmentId) {
            await tx.execute(sql`UPDATE lodging_establishments SET status = 'suspended', status_note = ${reason}, updated_at = now() WHERE id = ${kb.establishmentId}`);
          }
        }
        await tx.execute(sql`UPDATE business_claims SET status = 'rejected', review_note = ${reason}, reviewed_by = ${actor.id}, reviewed_at = now() WHERE id = ${id}`);
        link = claim.kind === "hotel" ? "/place" : "/pro";
        break;
      }
      case "lingo":
        await tx.execute(sql`UPDATE teacher_offers SET status = 'rejected', review_note = ${reason}, reviewed_by = ${actor.id}, reviewed_at = now(), updated_at = now()
          WHERE id = ${id}`);
        link = "/lingo";
        break;
      case "supplier":
        await tx.execute(sql`UPDATE store_suppliers SET status = 'suspended', updated_at = now() WHERE user_id = ${id}`);
        link = "/store";
        break;
      case "place":
        await tx.execute(sql`UPDATE lodging_establishments SET status = 'suspended', status_note = ${reason}, updated_at = now() WHERE id = ${id}`);
        link = "/place";
        break;
      case "courier":
        await tx.execute(sql`UPDATE couriers SET verification_status = 'rejected', verified_at = NULL, verified_by = NULL, rejection_reason = ${reason},
          available = false, updated_at = now() WHERE id = ${id}`);
        link = "/ride";
        break;
      case "care":
        await tx.execute(sql`UPDATE care_candidates SET status = 'suspended', status_reason = ${reason}, suspended_at = now(), suspended_by = ${actor.id},
          updated_at = now() WHERE id = ${id}`);
        link = "/pro/home-services";
        break;
    }
  });
  await audit(c, "pro_panel.removed", kind, id, { reason, name: owner.name });
  await notify(db, owner.userId, "pro.removed_by_admin", { fr: `${owner.name} : retiré de NOHIVO`, en: `${owner.name}: removed from NOHIVO` },
    { fr: reason, en: reason }, link);
  return c.json({ ok: true });
});
