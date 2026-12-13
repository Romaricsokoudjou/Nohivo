import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv, SessionUser } from "../env";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { audit } from "../lib/audit";
import { notify } from "../lib/notify";

/**
 * General administration dashboard and delegation of tasks between
 * administrative accounts. Mounted under /admin, behind the admin guard.
 */
export const adminOverviewRoutes = new Hono<AppEnv>();

const can = (u: SessionUser, p: string) => u.permissions.includes(p);

/* ---------------- General dashboard ---------------- */

adminOverviewRoutes.get("/overview", async (c) => {
  const user = requirePermission(c, "stats.read");
  const { days } = parseQuery(c, z.object({ days: z.coerce.number().int().refine((d) => [7, 30, 90].includes(d)).default(30) }));
  const db = c.var.db;

  // Items waiting for an action, limited to what this account is allowed to handle.
  const [q] = await db.execute<Record<string, unknown>>(sql`
    SELECT
      (SELECT count(*) FROM pro_profiles WHERE verification_status IN ('pending', 'in_review'))::int AS "pendingVerifications",
      (SELECT min(updated_at) FROM pro_profiles WHERE verification_status = 'pending') AS "oldestVerification",
      (SELECT count(*) FROM disputes WHERE status IN ('open', 'investigating'))::int AS "openDisputes",
      (SELECT count(*) FROM reports WHERE status = 'open')::int AS "openReports",
      (SELECT count(*) FROM commissions WHERE status = 'due')::int AS "commissionsDueCount",
      (SELECT coalesce(json_agg(json_build_object('currency', currency_code, 'amount', amount)), '[]'::json) FROM (
         SELECT currency_code, sum(amount_minor) AS amount FROM commissions WHERE status = 'due' GROUP BY currency_code) s) AS "commissionsDue",
      (SELECT count(*) FROM bookings WHERE status = 'completed' AND completed_at < now() - interval '3 days')::int AS "awaitingConfirmation",
      (SELECT count(*) FROM admin_tasks WHERE assignee_id = ${user.id} AND status IN ('todo', 'in_progress'))::int AS "myOpenTasks",
      (SELECT count(*) FROM admin_tasks WHERE status IN ('todo', 'in_progress') AND due_at < now())::int AS "overdueTasks"`);

  const queue: Record<string, unknown> = { myOpenTasks: q.myOpenTasks };
  if (can(user, "pros.verify")) Object.assign(queue, { pendingVerifications: q.pendingVerifications, oldestVerification: q.oldestVerification });
  if (can(user, "disputes.manage")) queue.openDisputes = q.openDisputes;
  if (can(user, "moderation.manage")) queue.openReports = q.openReports;
  if (can(user, "finance.read")) Object.assign(queue, { commissionsDueCount: q.commissionsDueCount, commissionsDue: q.commissionsDue });
  if (can(user, "bookings.read")) queue.awaitingConfirmation = q.awaitingConfirmation;
  if (can(user, "tasks.assign")) queue.overdueTasks = q.overdueTasks;

  // Key figures for the period, compared with the previous period of the same length.
  const [k] = await db.execute<Record<string, unknown>>(sql`
    WITH p AS (SELECT now() - make_interval(days => ${days}) AS start, now() - make_interval(days => ${days * 2}) AS prev)
    SELECT
      (SELECT count(*) FROM users, p WHERE created_at >= p.start)::int AS "newUsers",
      (SELECT count(*) FROM users, p WHERE created_at >= p.prev AND created_at < p.start)::int AS "newUsersPrev",
      (SELECT count(*) FROM pro_profiles, p WHERE created_at >= p.start)::int AS "newPros",
      (SELECT count(*) FROM pro_profiles, p WHERE created_at >= p.prev AND created_at < p.start)::int AS "newProsPrev",
      (SELECT count(*) FROM service_requests, p WHERE created_at >= p.start)::int AS requests,
      (SELECT count(*) FROM service_requests, p WHERE created_at >= p.prev AND created_at < p.start)::int AS "requestsPrev",
      (SELECT count(*) FROM bookings, p WHERE created_at >= p.start)::int AS bookings,
      (SELECT count(*) FROM bookings, p WHERE created_at >= p.prev AND created_at < p.start)::int AS "bookingsPrev",
      (SELECT count(*) FROM bookings, p WHERE confirmed_at >= p.start)::int AS confirmed,
      (SELECT count(*) FROM bookings, p WHERE confirmed_at >= p.prev AND confirmed_at < p.start)::int AS "confirmedPrev",
      (SELECT count(*) FROM bookings, p WHERE created_at >= p.start AND status = 'cancelled')::int AS cancelled,
      (SELECT count(*) FROM users)::int AS "totalUsers",
      (SELECT count(*) FROM pro_profiles WHERE verification_status = 'approved')::int AS "verifiedPros",
      (SELECT count(*) FROM companies)::int AS companies`);

  // Daily activity for the chart.
  const series = await db.execute(sql`
    SELECT to_char(d, 'YYYY-MM-DD') AS day,
      (SELECT count(*) FROM users WHERE created_at >= d AND created_at < d + interval '1 day')::int AS signups,
      (SELECT count(*) FROM service_requests WHERE created_at >= d AND created_at < d + interval '1 day')::int AS requests,
      (SELECT count(*) FROM bookings WHERE created_at >= d AND created_at < d + interval '1 day')::int AS bookings
    FROM generate_series(date_trunc('day', now()) - make_interval(days => ${days - 1}), date_trunc('day', now()), interval '1 day') d
    ORDER BY d`);

  const countries = await db.execute(sql`
    SELECT co.code, co.name_fr AS name,
      (SELECT count(*) FROM users u WHERE u.country_code = co.code)::int AS users,
      (SELECT count(*) FROM pro_profiles pp WHERE pp.country_code = co.code AND pp.verification_status = 'approved')::int AS pros,
      (SELECT count(*) FROM bookings b JOIN cities ci ON ci.id = b.city_id
        WHERE ci.country_code = co.code AND b.created_at >= now() - make_interval(days => ${days}))::int AS bookings
    FROM countries co
    WHERE EXISTS (SELECT 1 FROM users u WHERE u.country_code = co.code)
    ORDER BY users DESC, co.code LIMIT 8`);

  const trades = await db.execute(sql`
    SELECT coalesce(tt.name, t.slug) AS name, count(*)::int AS requests
    FROM service_requests r JOIN trades t ON t.id = r.trade_id
    LEFT JOIN trade_translations tt ON tt.trade_id = t.id AND tt.language = 'fr'
    WHERE r.created_at >= now() - make_interval(days => ${days})
    GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 6`);

  let revenue: unknown = null;
  if (can(user, "finance.read")) {
    revenue = await db.execute(sql`
      SELECT currency_code AS currency,
        coalesce(sum(amount_minor) FILTER (WHERE status = 'paid' AND paid_at >= now() - make_interval(days => ${days})), 0)::bigint AS paid,
        coalesce(sum(amount_minor) FILTER (WHERE created_at >= now() - make_interval(days => ${days})), 0)::bigint AS generated,
        coalesce(sum(amount_minor) FILTER (WHERE status = 'paid'), 0)::bigint AS "paidAllTime"
      FROM commissions GROUP BY currency_code ORDER BY currency_code`);
  }

  let recentAudit: unknown = null;
  if (can(user, "audit.read")) {
    recentAudit = await db.execute(sql`
      SELECT a.id, a.action, a.entity_type AS "entityType", a.created_at AS "createdAt",
             u.first_name || ' ' || u.last_name AS actor
      FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
      ORDER BY a.created_at DESC LIMIT 8`);
  }

  let team: unknown = null;
  if (can(user, "tasks.assign")) {
    team = await db.execute(sql`
      SELECT u.id, u.first_name || ' ' || u.last_name AS name, ar.name AS role,
        (SELECT count(*) FROM admin_tasks t WHERE t.assignee_id = u.id AND t.status IN ('todo', 'in_progress'))::int AS open,
        (SELECT count(*) FROM admin_tasks t WHERE t.assignee_id = u.id AND t.status IN ('todo', 'in_progress') AND t.due_at < now())::int AS overdue,
        (SELECT count(*) FROM admin_tasks t WHERE t.assignee_id = u.id AND t.status = 'done' AND t.completed_at >= now() - make_interval(days => ${days}))::int AS done
      FROM users u JOIN admin_roles ar ON ar.id = u.admin_role_id
      WHERE u.status = 'active'
      ORDER BY open DESC, name`);
  }

  // Withdrawals are validated in the wallet module; the slot stays empty until its table exists.
  let withdrawals: { pending: number; link: string } | null = null;
  if (can(user, "finance.read")) {
    const [w] = await db.execute<{ present: boolean }>(sql`SELECT to_regclass('public.withdrawals') IS NOT NULL AS present`);
    if (w?.present) {
      const [n] = await db.execute<{ pending: number }>(sql`SELECT count(*)::int AS pending FROM withdrawals WHERE status = 'pending'`);
      withdrawals = { pending: n.pending, link: "/admin/portefeuilles" };
    }
  }

  return c.json({
    days,
    queue,
    withdrawals,
    kpis: k,
    series,
    countries,
    trades,
    revenue,
    recentAudit,
    team,
  });
});

/* ---------------- Delegated tasks ---------------- */

export const taskCategories = ["verification", "dispute", "report", "finance", "catalog", "users", "support", "other"] as const;

/** Permission an assignee needs to actually carry out a task of this category. */
const categoryPermission: Record<(typeof taskCategories)[number], string | null> = {
  verification: "pros.verify",
  dispute: "disputes.manage",
  report: "moderation.manage",
  finance: "finance.manage",
  catalog: "catalog.manage",
  users: "users.manage",
  support: null,
  other: null,
};

const linkSchema = z
  .string()
  .trim()
  .max(255)
  .regex(/^\/admin(\/[A-Za-z0-9\-_/]*)?$/, "link_invalid")
  .nullish();

async function loadAssignee(c: Parameters<typeof requireUser>[0], id: string) {
  const [a] = await c.var.db.execute<{ id: string; status: string; admin_role: string | null; permissions: string[] | null }>(sql`
    SELECT u.id, u.status, ar.key AS admin_role,
      (SELECT array_agg(p.permission) FROM admin_role_permissions p WHERE p.role_id = u.admin_role_id) AS permissions
    FROM users u LEFT JOIN admin_roles ar ON ar.id = u.admin_role_id WHERE u.id = ${id}`);
  if (!a) throw new ApiError(404, "user_not_found");
  if (!a.admin_role || a.status !== "active") throw new ApiError(422, "assignee_not_admin");
  return a;
}

function checkCategory(category: (typeof taskCategories)[number], permissions: string[] | null) {
  const needed = categoryPermission[category];
  if (needed && !(permissions ?? []).includes(needed)) throw new ApiError(422, "assignee_lacks_permission");
}

async function loadTask(c: Parameters<typeof requireUser>[0], id: string) {
  const user = requireUser(c);
  if (!z.uuid().safeParse(id).success) throw new ApiError(404, "task_not_found");
  const [t] = await c.var.db.execute<{
    id: string; title: string; category: (typeof taskCategories)[number]; status: string;
    assigneeId: string; createdBy: string;
  }>(sql`SELECT id, title, category, status, assignee_id AS "assigneeId", created_by AS "createdBy" FROM admin_tasks WHERE id = ${id}`);
  if (!t) throw new ApiError(404, "task_not_found");
  const isManager = can(user, "tasks.assign") || t.createdBy === user.id;
  if (!isManager && t.assigneeId !== user.id) throw new ApiError(404, "task_not_found");
  return { user, task: t, isManager };
}

const taskColumns = sql`
  t.id, t.title, t.description, t.category, t.priority, t.status, t.link,
  t.due_at AS "dueAt", t.completed_at AS "completedAt", t.created_at AS "createdAt", t.updated_at AS "updatedAt",
  t.assignee_id AS "assigneeId", a.first_name || ' ' || a.last_name AS "assigneeName",
  t.created_by AS "createdById", cr.first_name || ' ' || cr.last_name AS "createdByName",
  (SELECT count(*) FROM admin_task_notes n WHERE n.task_id = t.id)::int AS notes`;

adminOverviewRoutes.get("/tasks", async (c) => {
  const user = requireUser(c);
  const p = parseQuery(
    c,
    z.object({
      scope: z.enum(["mine", "created", "all"]).default("mine"),
      status: z.enum(["open", "done", "all"]).default("open"),
      assigneeId: z.uuid().optional(),
    }),
  );
  const filters = [sql`true`];
  if (p.scope === "mine") filters.push(sql`t.assignee_id = ${user.id}`);
  else if (p.scope === "created") filters.push(sql`t.created_by = ${user.id}`);
  else if (!can(user, "tasks.assign")) throw new ApiError(403, "forbidden");
  if (p.assigneeId) filters.push(sql`t.assignee_id = ${p.assigneeId}`);
  if (p.status === "open") filters.push(sql`t.status IN ('todo', 'in_progress')`);
  if (p.status === "done") filters.push(sql`t.status IN ('done', 'cancelled')`);
  const rows = await c.var.db.execute(sql`
    SELECT ${taskColumns}
    FROM admin_tasks t JOIN users a ON a.id = t.assignee_id JOIN users cr ON cr.id = t.created_by
    WHERE ${sql.join(filters, sql` AND `)}
    ORDER BY (t.status IN ('done', 'cancelled')),
             CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
             t.due_at NULLS LAST, t.created_at DESC
    LIMIT 200`);
  return c.json({ tasks: rows });
});

adminOverviewRoutes.get("/tasks/assignees", async (c) => {
  requirePermission(c, "tasks.assign");
  const rows = await c.var.db.execute(sql`
    SELECT u.id, u.first_name || ' ' || u.last_name AS name, u.email, ar.key AS role, ar.name AS "roleName",
      coalesce((SELECT array_agg(p.permission ORDER BY p.permission) FROM admin_role_permissions p WHERE p.role_id = u.admin_role_id), '{}') AS permissions
    FROM users u JOIN admin_roles ar ON ar.id = u.admin_role_id
    WHERE u.status = 'active'
    ORDER BY u.first_name, u.last_name`);
  return c.json({ assignees: rows, categoryPermission });
});

const createSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(4000).nullish(),
  category: z.enum(taskCategories).default("other"),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  assigneeId: z.uuid(),
  dueAt: z.iso.datetime({ offset: true }).nullish(),
  link: linkSchema,
});

adminOverviewRoutes.post("/tasks", async (c) => {
  const user = requirePermission(c, "tasks.assign");
  const body = await parseBody(c, createSchema);
  const assignee = await loadAssignee(c, body.assigneeId);
  checkCategory(body.category, assignee.permissions);
  const [task] = await c.var.db.execute<{ id: string }>(sql`
    INSERT INTO admin_tasks (title, description, category, priority, assignee_id, created_by, due_at, link)
    VALUES (${body.title}, ${body.description || null}, ${body.category}, ${body.priority}, ${assignee.id}, ${user.id},
            ${body.dueAt ?? null}, ${body.link || null})
    RETURNING id`);
  await audit(c, "admin_task.created", "admin_task", task.id, { assigneeId: assignee.id, category: body.category, title: body.title });
  if (assignee.id !== user.id) {
    await notify(
      c.var.db, assignee.id, "admin_task_assigned",
      { fr: "Nouvelle tâche confiée", en: "New task assigned to you" },
      { fr: `${user.firstName} ${user.lastName} : ${body.title}`, en: `${user.firstName} ${user.lastName}: ${body.title}` },
      `/admin/taches/${task.id}`,
    );
  }
  return c.json({ id: task.id }, 201);
});

adminOverviewRoutes.get("/tasks/:id", async (c) => {
  const { task, isManager } = await loadTask(c, c.req.param("id"));
  const [row] = await c.var.db.execute(sql`
    SELECT ${taskColumns}
    FROM admin_tasks t JOIN users a ON a.id = t.assignee_id JOIN users cr ON cr.id = t.created_by
    WHERE t.id = ${task.id}`);
  const notes = await c.var.db.execute(sql`
    SELECT n.id, n.body, n.created_at AS "createdAt", n.author_id AS "authorId", u.first_name || ' ' || u.last_name AS "authorName"
    FROM admin_task_notes n JOIN users u ON u.id = n.author_id
    WHERE n.task_id = ${task.id} ORDER BY n.created_at`);
  return c.json({ task: row, notes, canManage: isManager });
});

adminOverviewRoutes.post("/tasks/:id/status", async (c) => {
  const { user, task, isManager } = await loadTask(c, c.req.param("id"));
  const { status, note } = await parseBody(
    c,
    z.object({ status: z.enum(["todo", "in_progress", "done", "cancelled"]), note: z.string().trim().max(2000).nullish() }),
  );
  // Only the person who handed the task over (or a task manager) can cancel it.
  if (status === "cancelled" && !isManager) throw new ApiError(403, "forbidden");
  await c.var.db.execute(sql`
    UPDATE admin_tasks SET status = ${status}, updated_at = now(),
      completed_at = CASE WHEN ${status} IN ('done', 'cancelled') THEN now() ELSE NULL END
    WHERE id = ${task.id}`);
  if (note) await c.var.db.execute(sql`INSERT INTO admin_task_notes (task_id, author_id, body) VALUES (${task.id}, ${user.id}, ${note})`);
  await audit(c, "admin_task.status_changed", "admin_task", task.id, { from: task.status, to: status });
  if (status === "done" && task.createdBy !== user.id) {
    await notify(
      c.var.db, task.createdBy, "admin_task_done",
      { fr: "Tâche terminée", en: "Task completed" },
      { fr: `${user.firstName} ${user.lastName} a terminé : ${task.title}`, en: `${user.firstName} ${user.lastName} completed: ${task.title}` },
      `/admin/taches/${task.id}`,
    );
  }
  return c.json({ ok: true });
});

adminOverviewRoutes.post("/tasks/:id/reassign", async (c) => {
  const { user, task, isManager } = await loadTask(c, c.req.param("id"));
  if (!isManager || !can(user, "tasks.assign")) throw new ApiError(403, "forbidden");
  const { assigneeId } = await parseBody(c, z.object({ assigneeId: z.uuid() }));
  const assignee = await loadAssignee(c, assigneeId);
  checkCategory(task.category, assignee.permissions);
  await c.var.db.execute(sql`UPDATE admin_tasks SET assignee_id = ${assignee.id}, updated_at = now() WHERE id = ${task.id}`);
  await audit(c, "admin_task.reassigned", "admin_task", task.id, { from: task.assigneeId, to: assignee.id });
  if (assignee.id !== user.id) {
    await notify(
      c.var.db, assignee.id, "admin_task_assigned",
      { fr: "Nouvelle tâche confiée", en: "New task assigned to you" },
      { fr: `${user.firstName} ${user.lastName} : ${task.title}`, en: `${user.firstName} ${user.lastName}: ${task.title}` },
      `/admin/taches/${task.id}`,
    );
  }
  return c.json({ ok: true });
});

adminOverviewRoutes.post("/tasks/:id/notes", async (c) => {
  const { user, task } = await loadTask(c, c.req.param("id"));
  const { body } = await parseBody(c, z.object({ body: z.string().trim().min(1).max(2000) }));
  await c.var.db.execute(sql`INSERT INTO admin_task_notes (task_id, author_id, body) VALUES (${task.id}, ${user.id}, ${body})`);
  await c.var.db.execute(sql`UPDATE admin_tasks SET updated_at = now() WHERE id = ${task.id}`);
  const other = user.id === task.assigneeId ? task.createdBy : task.assigneeId;
  if (other !== user.id) {
    await notify(
      c.var.db, other, "admin_task_note",
      { fr: "Nouveau commentaire sur une tâche", en: "New comment on a task" },
      { fr: task.title, en: task.title },
      `/admin/taches/${task.id}`,
    );
  }
  return c.json({ ok: true }, 201);
});
