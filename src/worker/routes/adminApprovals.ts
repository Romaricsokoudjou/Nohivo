import { Hono, type MiddlewareHandler } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { assertAdminZone, isSuperAdmin, requireUser, requireSuperAdmin } from "../lib/session";
import { audit } from "../lib/audit";
import { notify } from "../lib/notify";

/**
 * « À valider par toi » (Romaric, 2026-12-22) : « Lorsque je confie l'administration à quelqu'un, il a directement le même pouvoir
 * que moi, sauf la gestion des finances, il peut ordonner un remboursement ou virement, je suis le seul qui peut confirmer ou valider
 * par un bouton chez moi. »
 *
 * Every route below moves money out of NOHIVO (or into a wallet). Asked by anyone but the super administrator, it does not run: the
 * request (path and body) is kept, the super administrator is told, and his « Valider » runs that same request as him. His
 * « Refuser » closes it with a reason for the person who asked. Nothing else changes in the routes themselves.
 */
type Rule = {
  kind: string;
  label: string;
  path: RegExp;
  /** Permissions of the route: someone without any of them gets the route's own refusal, not a request. */
  perms: string[];
  /** Some routes move money only for some answers (a withdrawal « payé », not « approuvé »). */
  when?: (body: Record<string, unknown>) => boolean;
};

const ID = "([0-9a-fA-F-]{36})";
export const MONEY_RULES: Rule[] = [
  { kind: "withdrawal", label: "Virement d'un retrait", path: new RegExp(`^/admin/wallet/withdrawals/${ID}$`), perms: ["finance.manage", "cash.manage"], when: (b) => b.action === "paid" },
  { kind: "topup", label: "Recharge à confirmer", path: new RegExp(`^/admin/wallet/topups/${ID}$`), perms: ["finance.manage", "cash.manage"], when: (b) => b.action === "approve" },
  { kind: "refund", label: "Remboursement", path: new RegExp(`^/admin/refunds/${ID}/execute$`), perms: ["finance.manage", "refunds.manage"] },
  { kind: "place_refund", label: "Remboursement PLACE", path: new RegExp(`^/admin/place/bookings/${ID}/refund$`), perms: ["place.finance"] },
  { kind: "place_release", label: "Versement à un établissement PLACE", path: new RegExp(`^/admin/place/bookings/${ID}/release$`), perms: ["place.finance"] },
  { kind: "ride_refund", label: "Remboursement d'une course", path: new RegExp(`^/admin/mobility/rides/${ID}/refund$`), perms: ["finance.manage", "refunds.manage"] },
  { kind: "ride_dispute", label: "Litige de course : argent versé", path: new RegExp(`^/admin/mobility/disputes/${ID}$`), perms: ["finance.manage", "refunds.manage"], when: (b) => b.action === "release" || b.action === "refund" },
  { kind: "ride_bonus", label: "Prime à un chauffeur ou livreur", path: /^\/admin\/mobility\/bonuses$/, perms: ["finance.manage"] },
  { kind: "case_bonus", label: "Prime à un professionnel", path: /^\/admin\/cases\/bonuses\/[a-z_]+$/, perms: ["finance.manage"] },
  { kind: "award", label: "Récompense payée", path: new RegExp(`^/admin/performance/programs/${ID}/awards$`), perms: ["finance.manage"], when: (b) => b.pay === true },
  { kind: "reward", label: "Gain de parrainage", path: new RegExp(`^/admin/finance/rewards/${ID}$`), perms: ["finance.manage"], when: (b) => b.action === "approve" },
];

const API_PREFIX = "/api/v1";
const relative = (path: string) => (path.startsWith(API_PREFIX) ? path.slice(API_PREFIX.length) : path);
const MAX_BODY = 8_000;

type Executor = AppEnv["Variables"]["db"];

/** Amount and who it is for, to show on the list: best effort, never blocks the request. */
async function describe(db: Executor, kind: string, id: string | null, body: Record<string, unknown>) {
  const out: { amountMinor: number | null; currency: string | null; subject: string | null; userId: string | null } = {
    amountMinor: typeof body.amountMinor === "number" ? body.amountMinor : null,
    currency: typeof body.currency === "string" ? body.currency.toUpperCase().slice(0, 3) : null,
    subject: null,
    userId: null,
  };
  try {
    type Row = { amount: number | null; currency: string | null; subject: string | null; userId: string | null };
    const one = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as Row[])[0];
    let r: Row | undefined;
    if (kind === "withdrawal" && id) r = await one(sql`SELECT w.amount_minor::float8 AS amount, w.currency_code AS currency,
      trim(u.first_name || ' ' || u.last_name) || ' · ' || u.member_id AS subject, u.id AS "userId" FROM withdrawals w JOIN users u ON u.id = w.user_id WHERE w.id = ${id}`);
    else if (kind === "topup" && id) r = await one(sql`SELECT t.amount_minor::float8 AS amount, t.currency_code AS currency,
      trim(u.first_name || ' ' || u.last_name) || ' · ' || u.member_id AS subject, u.id AS "userId" FROM wallet_topups t JOIN users u ON u.id = t.user_id WHERE t.id = ${id}`);
    else if (kind === "refund" && id) r = await one(sql`SELECT rr.requested_minor::float8 AS amount, rr.currency_code AS currency,
      rr.number || ' · ' || trim(u.first_name || ' ' || u.last_name) AS subject, u.id AS "userId" FROM refund_requests rr JOIN users u ON u.id = rr.user_id WHERE rr.id = ${id}`);
    else if ((kind === "place_refund" || kind === "place_release") && id) r = await one(sql`SELECT
      ${kind === "place_release" ? sql`(b.owner_minor)::float8` : sql`NULL::float8`} AS amount, b.currency_code AS currency,
      trim(u.first_name || ' ' || u.last_name) AS subject, u.id AS "userId" FROM lodging_bookings b JOIN users u ON u.id = b.client_id WHERE b.id = ${id}`);
    else if (kind === "ride_refund" && id) r = await one(sql`SELECT r.price_minor::float8 AS amount, r.currency_code AS currency,
      trim(u.first_name || ' ' || u.last_name) AS subject, u.id AS "userId" FROM rides r JOIN users u ON u.id = r.client_id WHERE r.id = ${id}`);
    if (r) {
      out.amountMinor = out.amountMinor ?? (r.amount === null ? null : Number(r.amount));
      out.currency = out.currency ?? r.currency;
      out.subject = r.subject;
      out.userId = r.userId;
    }
  } catch {
    // A column or table named differently: the list shows the label alone.
  }
  return out;
}

async function superAdmins(db: Executor) {
  return (await db.execute(sql`SELECT u.id FROM users u JOIN admin_roles ar ON ar.id = u.admin_role_id
    WHERE ar.key = 'super_admin' AND u.status = 'active'`)) as unknown as { id: string }[];
}

/**
 * In front of the admin routes: a money route asked by anyone but the super administrator becomes a request « À valider par toi ».
 * The answer is 202 { pendingApproval: true } and the screen says so; nothing moves until he validates.
 */
export const moneyGate: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method !== "POST") return next();
  const path = relative(c.req.path);
  const rule = MONEY_RULES.find((r) => r.path.test(path));
  if (!rule) return next();
  const user = c.var.user;
  if (!user || !user.adminRole || isSuperAdmin(c)) return next();
  if (!rule.perms.some((p) => user.permissions.includes(p))) return next();
  const text = await c.req.raw.clone().text();
  if (text.length > MAX_BODY) throw new ApiError(400, "validation_failed");
  let body: Record<string, unknown> = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(400, "validation_failed");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new ApiError(400, "validation_failed");
  if (rule.when && !rule.when(body)) return next();

  const db = c.var.db;
  const [same] = (await db.execute(sql`SELECT id FROM admin_money_requests WHERE method = 'POST' AND path = ${path}
    AND body = ${JSON.stringify(body)}::jsonb AND status IN ('pending', 'running', 'failed') LIMIT 1`)) as unknown as { id: string }[];
  if (same) return c.json({ pendingApproval: true, requestId: same.id }, 202);
  const id = path.match(rule.path)?.[1] ?? null;
  const d = await describe(db, rule.kind, id, body);
  // Outside the administrator's zones: refused, as the route itself would.
  if (d.userId) await assertAdminZone(c, sql`${d.userId}::uuid`);
  // Asking to send a withdrawal is approving it: the super administrator's « Valider » is then the second person.
  if (rule.kind === "withdrawal" && id) {
    await db.execute(sql`UPDATE withdrawals SET approved_by = ${user.id}, approved_at = now() WHERE id = ${id} AND status = 'pending' AND approved_by IS NULL`);
  }
  const [row] = (await db.execute(sql`INSERT INTO admin_money_requests (kind, label, method, path, body, amount_minor, currency_code, subject, requested_by)
    VALUES (${rule.kind}, ${rule.label}, 'POST', ${path}, ${JSON.stringify(body)}::jsonb, ${d.amountMinor}, ${d.currency}, ${d.subject}, ${user.id})
    RETURNING id`)) as unknown as { id: string }[];
  await audit(c, "admin.money_requested", "admin_money_request", row.id, { kind: rule.kind, path });
  const who = `${user.firstName} ${user.lastName}`.trim();
  for (const s of await superAdmins(db)) {
    await notify(db, s.id, "admin_money_request", { fr: `À valider : ${rule.label}`, en: `To validate: ${rule.label}` },
      { fr: `Demandé par ${who}${d.subject ? ` · ${d.subject}` : ""}`, en: `Asked by ${who}${d.subject ? ` · ${d.subject}` : ""}` }, "/admin/a-valider");
  }
  return c.json({ pendingApproval: true, requestId: row.id }, 202);
};

const listSelect = sql`r.id, r.kind, r.label, r.path, r.amount_minor::float8 AS "amountMinor", r.currency_code AS currency, r.subject,
  r.status, r.reason, r.error, r.created_at AS "createdAt", r.decided_at AS "decidedAt",
  trim(q.first_name || ' ' || q.last_name) AS "requestedBy", q.member_id AS "requestedByMember",
  NULLIF(trim(coalesce(d.first_name, '') || ' ' || coalesce(d.last_name, '')), '') AS "decidedBy"`;

/** `api` is the /api/v1 application itself: « Valider » runs the kept request through it, as the super administrator. */
export function adminApprovalRoutes(api: Hono<AppEnv>) {
  const routes = new Hono<AppEnv>();

  /** The super administrator sees every request; anyone else sees the ones they asked for. */
  routes.get("/", async (c) => {
    const user = requireUser(c);
    if (!user.adminRole) throw new ApiError(403, "forbidden");
    const { status } = parseQuery(c, z.object({ status: z.enum(["open", "closed"]).default("open") }));
    const rows = await c.var.db.execute(sql`SELECT ${listSelect}
      FROM admin_money_requests r JOIN users q ON q.id = r.requested_by LEFT JOIN users d ON d.id = r.decided_by
      WHERE ${status === "open" ? sql`r.status IN ('pending', 'running', 'failed')` : sql`r.status IN ('done', 'refused', 'cancelled')`}
        AND (${isSuperAdmin(c)} OR r.requested_by = ${user.id})
      ORDER BY r.created_at ${status === "open" ? sql`ASC` : sql`DESC`} LIMIT 200`);
    return c.json({ requests: rows, superAdmin: isSuperAdmin(c) });
  });

  routes.post("/:id/validate", async (c) => {
    const actor = requireSuperAdmin(c);
    const id = z.string().uuid().parse(c.req.param("id"));
    const db = c.var.db;
    const [r] = (await db.execute(sql`UPDATE admin_money_requests SET status = 'running', updated_at = now()
      WHERE id = ${id} AND status IN ('pending', 'failed')
      RETURNING method, path, body, requested_by AS "requestedBy", label`)) as unknown as { method: string; path: string; body: unknown; requestedBy: string; label: string }[];
    if (!r) throw new ApiError(409, "approval_not_pending");
    const headers = new Headers({ "content-type": "application/json" });
    for (const h of ["cookie", "authorization", "user-agent", "cf-connecting-ip", "x-nohivo-client"]) {
      const v = c.req.header(h);
      if (v) headers.set(h, v);
    }
    const url = new URL(c.req.url);
    let status = 500;
    let error: string | null = null;
    try {
      const res = await api.fetch(new Request(`${url.origin}${r.path}`, { method: r.method, headers, body: JSON.stringify(r.body) }), c.env, c.executionCtx);
      status = res.status;
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        error = (data?.error ?? `http_${res.status}`).slice(0, 120);
      }
    } catch {
      error = "request_failed";
    }
    const done = !error && status < 300;
    await db.execute(sql`UPDATE admin_money_requests SET status = ${done ? "done" : "failed"}, error = ${error},
      decided_by = ${actor.id}, decided_at = now(), updated_at = now() WHERE id = ${id}`);
    await audit(c, done ? "admin.money_validated" : "admin.money_failed", "admin_money_request", id, { path: r.path, error });
    if (done && r.requestedBy !== actor.id) {
      await notify(db, r.requestedBy, "admin_money_validated", { fr: `Validé : ${r.label}`, en: `Validated: ${r.label}` }, null, "/admin/a-valider");
    }
    if (!done) throw new ApiError(409, error ?? "request_failed");
    return c.json({ ok: true });
  });

  routes.post("/:id/refuse", async (c) => {
    const actor = requireSuperAdmin(c);
    const id = z.string().uuid().parse(c.req.param("id"));
    const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(500) }));
    const db = c.var.db;
    const [r] = (await db.execute(sql`UPDATE admin_money_requests SET status = 'refused', reason = ${reason}, decided_by = ${actor.id},
        decided_at = now(), updated_at = now()
      WHERE id = ${id} AND status IN ('pending', 'failed') RETURNING requested_by AS "requestedBy", label`)) as unknown as { requestedBy: string; label: string }[];
    if (!r) throw new ApiError(409, "approval_not_pending");
    await audit(c, "admin.money_refused", "admin_money_request", id, { reason });
    await notify(db, r.requestedBy, "admin_money_refused", { fr: `Refusé : ${r.label}`, en: `Refused: ${r.label}` }, { fr: reason, en: reason }, "/admin/a-valider");
    return c.json({ ok: true });
  });

  /** The person who asked may take their request back while it waits. */
  routes.post("/:id/cancel", async (c) => {
    const user = requireUser(c);
    const id = z.string().uuid().parse(c.req.param("id"));
    const done = await c.var.db.execute(sql`UPDATE admin_money_requests SET status = 'cancelled', updated_at = now()
      WHERE id = ${id} AND requested_by = ${user.id} AND status IN ('pending', 'failed') RETURNING id`);
    if (!done.length) throw new ApiError(409, "approval_not_pending");
    await audit(c, "admin.money_cancelled", "admin_money_request", id);
    return c.json({ ok: true });
  });

  return routes;
}
