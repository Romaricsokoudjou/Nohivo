import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { adminCountry, requirePermission, requireUser } from "../lib/session";
import { secondApprovalChecker } from "../lib/secondApproval";
import { getObject, putObject } from "../lib/storage";
import { randomToken } from "../lib/crypto";
import { notify } from "../lib/notify";
import { audit } from "../lib/audit";
import { getSetting, setSetting } from "../lib/money";
import {
  addEvent, autoRules, creditWallet, DEFAULT_RULES, eligibleSources, loadSource, lockRequest, matchingRule, REASONS,
  recordManualPayout, refundableMinor, SERVICE_NAME, SOURCE_TYPES, STATUSES, tellClient, type AutoRules,
} from "../lib/refunds";

/**
 * NOHIVO central refund system: the client's requests (/refunds) and ADMIN « Gestion des remboursements » (/admin/refunds).
 * Rules and money paths: lib/refunds.ts.
 */
export const refundRoutes = new Hono<AppEnv>();
export const adminRefundRoutes = new Hono<AppEnv>();
type Ctx = Context<AppEnv>;

const FILE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_FILES = 4;
const isUuid = (v: string | undefined) => !!v && z.string().uuid().safeParse(v).success;

const requestSelect = sql`rr.id, rr.number, rr.source_type AS "sourceType", rr.source_id AS "sourceId", rr.service, rr.source_ref AS "sourceRef",
  rr.currency_code AS currency, rr.paid_minor::float8 AS "paidMinor", rr.requested_minor::float8 AS "requestedMinor",
  rr.approved_minor::float8 AS "approvedMinor", rr.refunded_minor::float8 AS "refundedMinor", rr.reason, rr.description, rr.status,
  rr.method, rr.provider_reference AS "providerReference", rr.executed_via AS "executedVia", rr.auto_rule AS "autoRule",
  rr.created_at AS "createdAt", rr.updated_at AS "updatedAt", rr.executed_at AS "executedAt"`;

async function readFiles(c: Ctx) {
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ApiError(422, "validation_failed");
  const files: File[] = [];
  for (const f of form.getAll("files")) {
    if (typeof f === "string" || f.size === 0) continue;
    if (!FILE_TYPES[f.type]) throw new ApiError(422, "file_type_not_allowed");
    if (f.size > 10 * 1024 * 1024) throw new ApiError(422, "file_too_large");
    files.push(f);
  }
  if (files.length > MAX_FILES) throw new ApiError(422, "too_many_files");
  return { form, files };
}

async function saveFiles(c: Ctx, requestId: string, files: File[]) {
  for (const f of files) {
    const key = `private/refunds/${requestId}/${randomToken(16)}.${FILE_TYPES[f.type]}`;
    await putObject(c.env, c.var.db, key, f);
    await c.var.db.execute(sql`INSERT INTO refund_request_files (request_id, object_key, content_type, size, uploaded_by)
      VALUES (${requestId}, ${key}, ${f.type}, ${f.size}, ${c.var.user!.id})`);
  }
}

async function detail(c: Ctx, id: string, forClient: boolean) {
  const db = c.var.db;
  const [r] = (await db.execute(sql`SELECT ${requestSelect}, rr.user_id AS "userId", rr.payout_account AS "payoutAccount", rr.payout_name AS "payoutName",
      rr.last_error AS "lastError", u.first_name || ' ' || u.last_name AS "clientName", u.member_id AS "memberId", u.phone, u.email
    FROM refund_requests rr JOIN users u ON u.id = rr.user_id WHERE rr.id = ${id}`)) as unknown as Record<string, unknown>[];
  if (!r || (forClient && r.userId !== c.var.user!.id)) throw new ApiError(404, "refund_not_found");
  const events = await db.execute(sql`SELECT e.id, e.actor_role AS role, e.action, e.from_status AS "from", e.to_status AS "to",
      e.amount_minor::float8 AS "amountMinor", e.method, e.reference, e.note, e.created_at AS "createdAt",
      ${forClient ? sql`NULL::text` : sql`trim(coalesce(a.first_name, '') || ' ' || coalesce(a.last_name, ''))`} AS "actorName"
    FROM refund_request_events e LEFT JOIN users a ON a.id = e.actor_id WHERE e.request_id = ${id} ORDER BY e.created_at`);
  const files = await db.execute(sql`SELECT id, content_type AS "contentType", created_at AS "createdAt" FROM refund_request_files
    WHERE request_id = ${id} ORDER BY created_at`);
  const out: Record<string, unknown> = { ...r, events, files };
  if (forClient) {
    for (const k of ["phone", "email", "lastError", "memberId", "clientName"]) delete out[k];
  } else {
    const s = await loadSource(db, r.sourceType as never, String(r.sourceId));
    out.source = s ? {
      title: s.title, paidMinor: s.paidMinor, moduleRefundedMinor: s.moduleRefundedMinor, held: s.held, cancelled: s.cancelled,
      refundableMinor: await refundableMinor(db, s, id), createdAt: s.createdAt,
    } : null;
  }
  return out;
}

async function streamFile(c: Ctx, forClient: boolean) {
  const rows = await c.var.db.execute<{ key: string; userId: string }>(sql`SELECT f.object_key AS key, rr.user_id AS "userId"
    FROM refund_request_files f JOIN refund_requests rr ON rr.id = f.request_id WHERE f.id = ${c.req.param("fileId")} AND rr.id = ${c.req.param("id")}`);
  const row = rows[0];
  if (!row || (forClient && row.userId !== c.var.user!.id)) throw new ApiError(404, "file_missing");
  const object = await getObject(c.env, c.var.db, row.key);
  if (!object) throw new ApiError(404, "file_missing");
  return new Response(object.body, { headers: { "Content-Type": object.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

async function financeAdmins(c: Ctx) {
  return (await c.var.db.execute(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions p ON p.role_id = u.admin_role_id
    WHERE p.permission = 'finance.manage' AND u.status = 'active'`)) as unknown as { id: string }[];
}

/* ------------------------------------------------------------------ */
/* Client                                                              */
/* ------------------------------------------------------------------ */

refundRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT ${requestSelect} FROM refund_requests rr WHERE rr.user_id = ${user.id} ORDER BY rr.created_at DESC LIMIT 100`);
  return c.json({ requests: rows });
});

/** Paid operations of the client that can still be refunded, with the reasons offered for each service. */
refundRoutes.get("/eligible", async (c) => {
  const user = requireUser(c);
  return c.json({ operations: await eligibleSources(c.var.db, user.id), reasons: REASONS });
});

refundRoutes.post("/", async (c) => {
  const user = requireUser(c);
  const { form, files } = await readFiles(c);
  const input = z.object({
    sourceType: z.enum(SOURCE_TYPES),
    sourceId: z.string().uuid(),
    reason: z.string().trim().min(2).max(40),
    requestedMinor: z.coerce.number().int().positive().max(1e13),
    description: z.string().trim().min(10).max(2000),
  }).safeParse(Object.fromEntries(["sourceType", "sourceId", "reason", "requestedMinor", "description"].map((k) => [k, form.get(k) ?? undefined])));
  if (!input.success) throw new ApiError(422, "validation_failed");
  const db = c.var.db;
  const s = await loadSource(db, input.data.sourceType, input.data.sourceId);
  if (!s || s.clientId !== user.id) throw new ApiError(404, "refund_source_not_found");
  if (s.paidMinor <= 0) throw new ApiError(409, "refund_not_paid");
  if (!REASONS[s.service].includes(input.data.reason)) throw new ApiError(422, "validation_failed");
  const [open] = (await db.execute(sql`SELECT 1 AS x FROM refund_requests WHERE source_type = ${s.type} AND source_id = ${s.id}
    AND status IN ('pending', 'reviewing', 'info_requested', 'approved', 'processing') LIMIT 1`)) as unknown as { x: number }[];
  if (open) throw new ApiError(409, "refund_already_open");
  const refundable = await refundableMinor(db, s);
  if (refundable <= 0) throw new ApiError(409, "refund_nothing_left");
  if (input.data.requestedMinor > refundable) throw new ApiError(422, "refund_amount_too_high");
  const rule = await matchingRule(db, s, input.data.requestedMinor, refundable);
  let created: { id: string; number: string };
  try {
    created = await db.transaction(async (tx) => {
      const [row] = (await tx.execute(sql`INSERT INTO refund_requests (user_id, source_type, source_id, service, source_ref, currency_code, paid_minor,
          requested_minor, approved_minor, reason, description, status, auto_rule, decided_at)
        VALUES (${user.id}, ${s.type}, ${s.id}, ${s.service}, ${s.ref}, ${s.currency}, ${s.paidMinor}, ${input.data.requestedMinor},
          ${rule ? input.data.requestedMinor : null}, ${input.data.reason}, ${input.data.description}, ${rule ? "approved" : "pending"}, ${rule}, ${rule ? sql`now()` : null})
        RETURNING id, number`)) as unknown as { id: string; number: string }[];
      await addEvent(tx, { requestId: row.id, actorId: user.id, role: "client", action: "created", to: "pending", amountMinor: input.data.requestedMinor, note: input.data.description });
      if (rule) {
        await addEvent(tx, { requestId: row.id, actorId: null, role: "system", action: "auto_approved", from: "pending", to: "approved",
          amountMinor: input.data.requestedMinor, note: rule === "cancelled_unrefunded" ? "Opération annulée, payée et non remboursée" : "Petit montant" });
      }
      return row;
    });
  } catch (e) {
    const pg = (e as { cause?: { code?: string } }).cause ?? (e as { code?: string });
    if (pg?.code === "23505") throw new ApiError(409, "refund_already_open");
    throw e;
  }
  await saveFiles(c, created.id, files);
  await tellClient(db, user.id, created.id, created.number, rule ? "approved" : "pending", { minor: input.data.requestedMinor, currency: s.currency });
  for (const a of await financeAdmins(c)) {
    await notify(db, a.id, "refund.new", { fr: `Nouvelle demande de remboursement ${created.number}`, en: `New refund request ${created.number}` },
      { fr: `${SERVICE_NAME[s.service]} ${s.ref}`, en: `${SERVICE_NAME[s.service]} ${s.ref}` }, `/admin/remboursements?id=${created.id}`);
  }
  return c.json({ id: created.id, number: created.number, status: rule ? "approved" : "pending" }, 201);
});

refundRoutes.get("/:id", async (c) => {
  requireUser(c);
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "refund_not_found");
  return c.json(await detail(c, c.req.param("id"), true));
});

refundRoutes.get("/:id/files/:fileId", async (c) => {
  requireUser(c);
  if (!isUuid(c.req.param("id")) || !isUuid(c.req.param("fileId"))) throw new ApiError(404, "file_missing");
  return streamFile(c, true);
});

/** The client answers a request for information: a message and up to 4 files; the request goes back to review. */
refundRoutes.post("/:id/info", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!isUuid(id)) throw new ApiError(404, "refund_not_found");
  const { form, files } = await readFiles(c);
  const note = String(form.get("note") ?? "").trim().slice(0, 2000);
  if (note.length < 2 && !files.length) throw new ApiError(422, "validation_failed");
  await c.var.db.transaction(async (tx) => {
    const r = await lockRequest(tx, id);
    if (r.userId !== user.id) throw new ApiError(404, "refund_not_found");
    if (!["pending", "reviewing", "info_requested"].includes(r.status)) throw new ApiError(409, "refund_status_invalid");
    const next = r.status === "info_requested" ? "reviewing" : r.status;
    await tx.execute(sql`UPDATE refund_requests SET status = ${next}, updated_at = now() WHERE id = ${id}`);
    await addEvent(tx, { requestId: id, actorId: user.id, role: "client", action: "info_added", from: r.status, to: next, note: note || "(justificatif)" });
  });
  await saveFiles(c, id, files);
  return c.json({ ok: true });
});

/** The client withdraws a request that no administrator has approved yet. */
refundRoutes.post("/:id/cancel", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!isUuid(id)) throw new ApiError(404, "refund_not_found");
  await c.var.db.transaction(async (tx) => {
    const r = await lockRequest(tx, id);
    if (r.userId !== user.id) throw new ApiError(404, "refund_not_found");
    if (!["pending", "reviewing", "info_requested"].includes(r.status)) throw new ApiError(409, "refund_status_invalid");
    await tx.execute(sql`UPDATE refund_requests SET status = 'cancelled', updated_at = now() WHERE id = ${id}`);
    await addEvent(tx, { requestId: id, actorId: user.id, role: "client", action: "cancelled", from: r.status, to: "cancelled" });
  });
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* ADMIN « Gestion des remboursements »                                */
/* ------------------------------------------------------------------ */

adminRefundRoutes.get("/stats", async (c) => {
  requirePermission(c, "finance.read");
  const counts = await c.var.db.execute(sql`SELECT count(*)::int AS total,
      count(*) FILTER (WHERE status = 'pending')::int AS pending,
      count(*) FILTER (WHERE status IN ('reviewing', 'info_requested'))::int AS reviewing,
      count(*) FILTER (WHERE approved_minor IS NOT NULL AND status NOT IN ('rejected', 'cancelled'))::int AS approved,
      count(*) FILTER (WHERE status = 'rejected')::int AS rejected,
      count(*) FILTER (WHERE status = 'refunded')::int AS refunded
    FROM refund_requests`);
  const amounts = await c.var.db.execute(sql`SELECT currency_code AS currency,
      coalesce(sum(refunded_minor), 0)::float8 AS "refundedMinor",
      coalesce(sum(approved_minor - refunded_minor) FILTER (WHERE status IN ('approved', 'processing')), 0)::float8 AS "dueMinor"
    FROM refund_requests GROUP BY currency_code ORDER BY currency_code`);
  return c.json({ ...(counts[0] as object), amounts });
});

adminRefundRoutes.get("/", async (c) => {
  requirePermission(c, "finance.read");
  const q = parseQuery(c, z.object({
    status: z.enum([...STATUSES, "open", "all"]).default("open"),
    service: z.enum(["go", "delivery", "workers", "place", "store", "food"]).optional(),
    search: z.string().trim().max(60).optional(),
    page: z.coerce.number().int().min(1).max(500).default(1),
  }));
  const where = [
    q.status === "all" ? sql`true` : q.status === "open" ? sql`rr.status IN ('pending', 'reviewing', 'info_requested', 'approved', 'processing')` : sql`rr.status = ${q.status}`,
    q.service ? sql`rr.service = ${q.service}` : sql`true`,
    adminCountry(c) ? sql`u.country_code = ${adminCountry(c)}` : sql`true`,
    q.search ? sql`(rr.number ILIKE ${"%" + q.search + "%"} OR rr.source_ref ILIKE ${"%" + q.search + "%"} OR u.member_id ILIKE ${"%" + q.search + "%"}
      OR (u.first_name || ' ' || u.last_name) ILIKE ${"%" + q.search + "%"})` : sql`true`,
  ];
  const rows = await c.var.db.execute(sql`SELECT ${requestSelect}, u.first_name || ' ' || u.last_name AS "clientName", u.member_id AS "memberId", count(*) OVER()::int AS total
    FROM refund_requests rr JOIN users u ON u.id = rr.user_id WHERE ${sql.join(where, sql` AND `)}
    ORDER BY CASE WHEN rr.status IN ('pending', 'processing') THEN 0 ELSE 1 END, rr.created_at ${q.status === "open" ? sql`ASC` : sql`DESC`}
    LIMIT 50 OFFSET ${(q.page - 1) * 50}`);
  return c.json({ requests: rows, total: (rows[0] as { total?: number } | undefined)?.total ?? 0 });
});

adminRefundRoutes.get("/rules", async (c) => {
  requirePermission(c, "finance.read");
  return c.json(await autoRules(c.var.db));
});

adminRefundRoutes.put("/rules", async (c) => {
  const actor = requirePermission(c, "finance.manage", "rates.manage", "refunds.manage");
  const input = await parseBody(c, z.object({
    cancelledUnrefunded: z.boolean(), smallAmount: z.boolean(), smallAmountUsdCents: z.number().int().min(0).max(100000),
  }));
  const before = await getSetting<AutoRules>(c.var.db, "refund_auto_rules", DEFAULT_RULES);
  await setSetting(c.var.db, "refund_auto_rules", input, actor.id);
  await audit(c, "refund.rules_updated", "platform_setting", "refund_auto_rules", { before, after: input });
  return c.json(input);
});

adminRefundRoutes.get("/:id", async (c) => {
  requirePermission(c, "finance.read");
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "refund_not_found");
  return c.json(await detail(c, c.req.param("id"), false));
});

adminRefundRoutes.get("/:id/files/:fileId", async (c) => {
  requirePermission(c, "finance.read");
  if (!isUuid(c.req.param("id")) || !isUuid(c.req.param("fileId"))) throw new ApiError(404, "file_missing");
  return streamFile(c, false);
});

/** No one decides or pays a refund on their own request, or on an operation they were paid for. */
async function assertNotConcerned(c: Ctx, r: { userId: string; sourceType: string; sourceId: string }, actorId: string) {
  if (r.userId === actorId) throw new ApiError(403, "refund_own_request");
  const country = adminCountry(c);
  if (country) {
    const [u] = (await c.var.db.execute(sql`SELECT country_code AS country FROM users WHERE id = ${r.userId}`)) as unknown as { country: string }[];
    if (u?.country !== country) throw new ApiError(403, "admin_other_country");
  }
  const s = await loadSource(c.var.db, r.sourceType as never, r.sourceId);
  if (s?.providerUserId === actorId) throw new ApiError(403, "refund_own_request");
}

/** The administrator opens the file: « En vérification ». */
adminRefundRoutes.post("/:id/review", async (c) => {
  const actor = requirePermission(c, "finance.manage", "refunds.manage");
  const id = c.req.param("id");
  if (!isUuid(id)) throw new ApiError(404, "refund_not_found");
  const r = await c.var.db.transaction(async (tx) => {
    const r = await lockRequest(tx, id);
    if (r.status !== "pending") throw new ApiError(409, "refund_status_invalid");
    await tx.execute(sql`UPDATE refund_requests SET status = 'reviewing', updated_at = now() WHERE id = ${id}`);
    await addEvent(tx, { requestId: id, actorId: actor.id, role: "admin", action: "review", from: "pending", to: "reviewing" });
    return r;
  });
  await tellClient(c.var.db, r.userId, id, r.number, "reviewing");
  await audit(c, "refund.review", "refund_request", id);
  return c.json({ ok: true });
});

/** Decision with a mandatory note: full or partial approval, refusal, or a request for more information. */
adminRefundRoutes.post("/:id/decide", async (c) => {
  const actor = requirePermission(c, "finance.manage", "refunds.manage");
  const id = c.req.param("id");
  if (!isUuid(id)) throw new ApiError(404, "refund_not_found");
  const input = await parseBody(c, z.object({
    decision: z.enum(["approve_full", "approve_partial", "reject", "request_info"]),
    amountMinor: z.number().int().positive().max(1e13).optional(),
    note: z.string().trim().min(3).max(1000),
  }));
  const db = c.var.db;
  const result = await db.transaction(async (tx) => {
    const r = await lockRequest(tx, id);
    if (!["pending", "reviewing", "info_requested", "approved"].includes(r.status)) throw new ApiError(409, "refund_status_invalid");
    await assertNotConcerned(c, r, actor.id);
    if (input.decision === "reject" || input.decision === "request_info") {
      const next = input.decision === "reject" ? "rejected" : "info_requested";
      await tx.execute(sql`UPDATE refund_requests SET status = ${next}, approved_minor = ${input.decision === "reject" ? null : r.approvedMinor},
          decided_by = ${actor.id}, decided_at = now(), updated_at = now() WHERE id = ${id}`);
      await addEvent(tx, { requestId: id, actorId: actor.id, role: "admin", action: input.decision, from: r.status, to: next, note: input.note });
      return { r, next, amount: null as number | null };
    }
    const s = await loadSource(tx, r.sourceType, r.sourceId);
    if (!s) throw new ApiError(404, "refund_source_not_found");
    const refundable = await refundableMinor(tx, s, id);
    const amount = input.decision === "approve_full" ? Math.min(r.requestedMinor, refundable) : input.amountMinor;
    if (!amount || amount <= 0) throw new ApiError(422, "refund_nothing_left");
    if (amount > refundable) throw new ApiError(422, "refund_amount_too_high");
    await tx.execute(sql`UPDATE refund_requests SET status = 'approved', approved_minor = ${amount}, decided_by = ${actor.id}, decided_at = now(),
        auto_rule = NULL, updated_at = now() WHERE id = ${id}`);
    await addEvent(tx, { requestId: id, actorId: actor.id, role: "admin", action: input.decision, from: r.status, to: "approved", amountMinor: amount, note: input.note });
    return { r, next: "approved", amount };
  });
  const what = result.next === "rejected" ? "rejected" : result.next === "info_requested" ? "info_requested" : "approved";
  await tellClient(db, result.r.userId, id, result.r.number, what, result.amount ? { minor: result.amount, currency: result.r.currency } : null, input.note);
  await audit(c, "refund." + input.decision, "refund_request", id, { amountMinor: result.amount, note: input.note });
  return c.json({ ok: true, status: result.next });
});

/**
 * Execution, after the administrator's confirmation in the page. The same execution key twice does nothing more.
 * - wallet: the client's NOHIVO wallet is credited at once (see creditWallet), then « Remboursé ».
 * - mobile_money / other: « Remboursement en cours » until the administrator has sent the money and entered its reference.
 * A failure keeps the request « Remboursement en cours » with the error, and can be tried again.
 */
adminRefundRoutes.post("/:id/execute", async (c) => {
  const actor = requirePermission(c, "finance.manage", "refunds.manage");
  const id = c.req.param("id");
  if (!isUuid(id)) throw new ApiError(404, "refund_not_found");
  const input = await parseBody(c, z.object({
    method: z.enum(["wallet", "mobile_money", "other"]),
    executionKey: z.string().uuid(),
    confirm: z.literal(true),
    payoutAccount: z.string().trim().min(4).max(64).optional(),
    payoutName: z.string().trim().min(2).max(120).optional(),
  }));
  if (input.method !== "wallet" && (!input.payoutAccount || !input.payoutName)) throw new ApiError(422, "payout_account_required");
  const db = c.var.db;
  type Out = { kind: "done" | "already" | "waiting"; r: Awaited<ReturnType<typeof lockRequest>>; amount: number };
  let out: Out;
  try {
    out = await db.transaction(async (tx): Promise<Out> => {
      const r = await lockRequest(tx, id);
      if (r.executionKey === input.executionKey && (r.status === "refunded" || r.status === "processing")) return { kind: "already", r, amount: 0 };
      if (r.status !== "approved" && !(r.status === "processing" && r.method === "wallet")) throw new ApiError(409, "refund_status_invalid");
      await assertNotConcerned(c, r, actor.id);
      const amount = (r.approvedMinor ?? 0) - r.refundedMinor;
      if (amount <= 0) throw new ApiError(409, "refund_nothing_left");
      // Large refunds: the administrator who pays is not the one who decided.
      if (r.decidedBy === actor.id && (await secondApprovalChecker(tx, "refund"))(amount, r.currency)) throw new ApiError(403, "second_admin_must_differ");
      const s = await loadSource(tx, r.sourceType, r.sourceId);
      if (!s) throw new ApiError(404, "refund_source_not_found");
      if (s.paidMinor <= 0) throw new ApiError(409, "refund_not_paid");
      if (amount > (await refundableMinor(tx, s, id))) throw new ApiError(409, "refund_amount_too_high");
      if (input.method === "wallet") {
        const via = await creditWallet(tx, r, s, amount, actor.id);
        await tx.execute(sql`UPDATE refund_requests SET status = 'refunded', method = 'wallet', refunded_minor = refunded_minor + ${amount}, executed_via = ${via},
            execution_key = ${input.executionKey}, executed_by = ${actor.id}, executed_at = now(), last_error = NULL, updated_at = now() WHERE id = ${id}`);
        await addEvent(tx, { requestId: id, actorId: actor.id, role: "admin", action: "refunded", from: r.status, to: "refunded", amountMinor: amount,
          method: "wallet", note: via === "service" ? "Paiement retenu rendu par le service" : "Payé par le portefeuille NOHIVO" });
        return { kind: "done", r, amount };
      }
      await tx.execute(sql`UPDATE refund_requests SET status = 'processing', method = ${input.method}, payout_account = ${input.payoutAccount!},
          payout_name = ${input.payoutName!}, execution_key = ${input.executionKey}, last_error = NULL, updated_at = now() WHERE id = ${id}`);
      await addEvent(tx, { requestId: id, actorId: actor.id, role: "admin", action: "processing", from: r.status, to: "processing", amountMinor: amount, method: input.method });
      return { kind: "waiting", r, amount };
    });
  } catch (e) {
    if (e instanceof ApiError && !["insufficient_funds", "place_clawback_insufficient"].includes(e.code)) throw e;
    // The money could not move: the request stays approved / in progress with the error, and can be tried again.
    const code = e instanceof ApiError ? e.code : "refund_failed";
    const [r] = (await db.execute(sql`UPDATE refund_requests SET status = CASE WHEN status = 'approved' THEN 'processing' ELSE status END,
        method = coalesce(method, ${input.method}), last_error = ${code}, updated_at = now()
      WHERE id = ${id} AND status IN ('approved', 'processing') RETURNING user_id AS "userId", number, status`)) as unknown as { userId: string; number: string; status: string }[];
    if (r) {
      await addEvent(db, { requestId: id, actorId: actor.id, role: "admin", action: "execution_failed", to: r.status, method: input.method, note: code });
      await tellClient(db, r.userId, id, r.number, "failed");
    }
    await audit(c, "refund.execution_failed", "refund_request", id, { code });
    throw new ApiError(409, code === "insufficient_funds" ? "refund_platform_insufficient" : code);
  }
  if (out.kind === "already") return c.json({ ok: true, status: out.r.status });
  await tellClient(db, out.r.userId, id, out.r.number, out.kind === "done" ? "refunded" : "processing", { minor: out.amount, currency: out.r.currency });
  await audit(c, "refund.execute", "refund_request", id, { method: input.method, amountMinor: out.amount });
  return c.json({ ok: true, status: out.kind === "done" ? "refunded" : "processing" });
});

/** Money sent by hand (Mobile Money or another way): the administrator enters its reference, then « Remboursé ». */
adminRefundRoutes.post("/:id/sent", async (c) => {
  const actor = requirePermission(c, "finance.manage", "refunds.manage");
  const id = c.req.param("id");
  if (!isUuid(id)) throw new ApiError(404, "refund_not_found");
  const input = await parseBody(c, z.object({ reference: z.string().trim().min(3).max(120), note: z.string().trim().max(500).optional() }));
  const db = c.var.db;
  const out = await db.transaction(async (tx) => {
    const r = await lockRequest(tx, id);
    if (r.status !== "processing" || r.method === "wallet" || !r.method) throw new ApiError(409, "refund_status_invalid");
    await assertNotConcerned(c, r, actor.id);
    const amount = (r.approvedMinor ?? 0) - r.refundedMinor;
    if (amount <= 0) throw new ApiError(409, "refund_nothing_left");
    // Large refunds: the administrator who pays is not the one who decided.
    if (r.decidedBy === actor.id && (await secondApprovalChecker(tx, "refund"))(amount, r.currency)) throw new ApiError(403, "second_admin_must_differ");
    const s = await loadSource(tx, r.sourceType, r.sourceId);
    if (!s) throw new ApiError(404, "refund_source_not_found");
    if (amount > (await refundableMinor(tx, s, id))) throw new ApiError(409, "refund_amount_too_high");
    await recordManualPayout(tx, r, s, amount, actor.id, input.reference);
    await tx.execute(sql`UPDATE refund_requests SET status = 'refunded', refunded_minor = refunded_minor + ${amount}, executed_via = 'nohivo',
        provider_reference = ${input.reference}, executed_by = ${actor.id}, executed_at = now(), last_error = NULL, updated_at = now() WHERE id = ${id}`);
    await addEvent(tx, { requestId: id, actorId: actor.id, role: "admin", action: "refunded", from: "processing", to: "refunded", amountMinor: amount,
      method: r.method, reference: input.reference, note: input.note ?? null });
    return { r, amount };
  }).catch(async (e) => {
    if (e instanceof ApiError && e.code === "insufficient_funds") {
      await db.execute(sql`UPDATE refund_requests SET last_error = 'insufficient_funds', updated_at = now() WHERE id = ${id}`);
      await addEvent(db, { requestId: id, actorId: actor.id, role: "admin", action: "execution_failed", to: "processing", note: "insufficient_funds" });
      throw new ApiError(409, "refund_platform_insufficient");
    }
    throw e;
  });
  await tellClient(db, out.r.userId, id, out.r.number, "refunded", { minor: out.amount, currency: out.r.currency }, `Référence : ${input.reference}`);
  await audit(c, "refund.sent", "refund_request", id, { reference: input.reference, amountMinor: out.amount });
  return c.json({ ok: true, status: "refunded" });
});

