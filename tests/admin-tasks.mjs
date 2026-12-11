// Tableau de bord general et taches confiees entre comptes administrateurs.
// Usage : PSQL_URL=postgres://... node tests/admin-tasks.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

// Identifiant d'un membre actif, obligatoire à l'inscription (l'administrateur principal créé par npm run admin:create).
const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
// Contact WhatsApp, obligatoire à l'inscription (un numéro différent à chaque compte).
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
const stamp = Date.now();

function client() {
  let cookie = "";
  return async (method, path, body) => {
    const headers = { Origin: BASE };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(BASE + "/api/v1" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const data = res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text();
    // Sign-up waits for the e-mail code: outside production the code comes back in devCode and is confirmed straight away.
    if (method === "POST" && path === "/auth/register" && res.status === 201 && data?.devCode) {
      const done = await fetch(BASE + "/api/v1/auth/verify-email/complete", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ identifier: data.email, code: data.devCode }) });
      const set2 = done.headers.get("set-cookie");
      if (set2) cookie = set2.split(";")[0];
      return { status: 201, data: { ...data, ...(await done.json()) } };
    }
    return { status: res.status, data };
  };
}
const step = (name) => console.log("  ok -", name);
const sql = (q) => execSync(`psql "${PSQL}" -q -t -A -c "${q}"`).toString().trim();

async function account(name, role) {
  const c = client();
  const email = `${name}${stamp}@exemple.cm`;
  const r = await c("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: name, lastName: "Test", email, password: "motdepasse1", countryCode: "CM" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  if (role) sql(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = '${role}') WHERE lower(email) = lower('${email}')`);
  return { c, id: r.data.user.id };
}

const boss = await account("Chef", "super_admin");
const modo = await account("Modo", "moderator");
const support = await account("Aide", "support");
const plain = await account("Simple", null);

// Tableau de bord general
let r = await boss.c("GET", "/admin/overview?days=30");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.series.length, 30);
assert.ok("pendingVerifications" in r.data.queue && "commissionsDue" in r.data.queue && "overdueTasks" in r.data.queue);
assert.ok(r.data.withdrawals === null || typeof r.data.withdrawals.pending === "number");
assert.ok(Array.isArray(r.data.revenue) && Array.isArray(r.data.team) && Array.isArray(r.data.recentAudit));
step("tableau de bord complet pour le super administrateur");
r = await boss.c("GET", "/admin/overview?days=12");
assert.equal(r.status, 422);
r = await modo.c("GET", "/admin/overview?days=7");
assert.equal(r.status, 200);
assert.equal(r.data.series.length, 7);
assert.ok("pendingVerifications" in r.data.queue);
assert.ok(!("commissionsDue" in r.data.queue));
assert.equal(r.data.revenue, null);
assert.equal(r.data.team, null);
step("le moderateur ne voit que ce qui releve de son role");
r = await support.c("GET", "/admin/overview");
assert.equal(r.status, 403);
r = await plain.c("GET", "/admin/overview");
assert.equal(r.status, 403);
step("acces refuse sans statistiques ou sans role admin");

// Delegation
r = await boss.c("GET", "/admin/tasks/assignees");
assert.equal(r.status, 200);
assert.ok(r.data.assignees.some((a) => a.id === modo.id));
assert.ok(!r.data.assignees.some((a) => a.id === plain.id));
r = await modo.c("POST", "/admin/tasks", { title: "Essai", assigneeId: support.id });
assert.equal(r.status, 403);
r = await boss.c("POST", "/admin/tasks", { title: "Compte sans role", assigneeId: plain.id });
assert.equal(r.status, 422);
assert.equal(r.data.error, "assignee_not_admin");
r = await boss.c("POST", "/admin/tasks", { title: "Verifier", category: "verification", assigneeId: support.id });
assert.equal(r.data.error, "assignee_lacks_permission");
r = await boss.c("POST", "/admin/tasks", { title: "Lien externe", assigneeId: modo.id, link: "https://exemple.com" });
assert.equal(r.status, 422);
step("seul un compte autorise confie, a un administrateur actif ayant le bon role");

const due = new Date(Date.now() - 3600_000).toISOString();
r = await boss.c("POST", "/admin/tasks", {
  title: "Verifier les electriciens de Douala", description: "Priorite aux dossiers complets.", category: "verification",
  priority: "high", assigneeId: modo.id, dueAt: due, link: "/admin/verifications",
});
assert.equal(r.status, 201, JSON.stringify(r.data));
const taskId = r.data.id;
r = await modo.c("GET", "/me/notifications");
if (r.status === 200) assert.ok(JSON.stringify(r.data).includes(`/admin/taches/${taskId}`));
r = await modo.c("GET", "/admin/tasks");
assert.ok(r.data.tasks.some((t) => t.id === taskId));
r = await support.c("GET", `/admin/tasks/${taskId}`);
assert.equal(r.status, 404);
r = await boss.c("GET", "/admin/overview");
assert.ok(r.data.queue.overdueTasks >= 1);
assert.ok(r.data.team.find((m) => m.id === modo.id).overdue >= 1);
step("tache confiee, notifiee, visible du seul destinataire et signalee en retard");

r = await modo.c("POST", `/admin/tasks/${taskId}/status`, { status: "cancelled" });
assert.equal(r.status, 403);
r = await modo.c("POST", `/admin/tasks/${taskId}/status`, { status: "in_progress" });
assert.equal(r.status, 200);
r = await modo.c("POST", `/admin/tasks/${taskId}/notes`, { body: "Trois dossiers traites." });
assert.equal(r.status, 201);
r = await modo.c("POST", `/admin/tasks/${taskId}/reassign`, { assigneeId: boss.id });
assert.equal(r.status, 403);
r = await modo.c("POST", `/admin/tasks/${taskId}/status`, { status: "done", note: "Termine." });
assert.equal(r.status, 200);
r = await boss.c("GET", `/admin/tasks/${taskId}`);
assert.equal(r.data.task.status, "done");
assert.ok(r.data.task.completedAt);
assert.equal(r.data.notes.length, 2);
r = await boss.c("GET", "/admin/tasks?scope=created&status=done");
assert.ok(r.data.tasks.some((t) => t.id === taskId));
step("le destinataire demarre, commente et termine ; le createur suit");

r = await boss.c("POST", "/admin/tasks", { title: "Relancer un client", category: "support", assigneeId: modo.id });
const t2 = r.data.id;
r = await boss.c("POST", `/admin/tasks/${t2}/reassign`, { assigneeId: support.id });
assert.equal(r.status, 200);
r = await support.c("GET", "/admin/tasks");
assert.ok(r.data.tasks.some((t) => t.id === t2));
r = await support.c("GET", "/admin/tasks?scope=all");
assert.equal(r.status, 403);
r = await boss.c("POST", `/admin/tasks/${t2}/status`, { status: "cancelled" });
assert.equal(r.status, 200);
assert.ok(Number(sql(`SELECT count(*) FROM audit_logs WHERE entity_type = 'admin_task' AND entity_id = '${t2}'`)) >= 3);
step("reaffectation, annulation et journal d'audit");

console.log("\nTous les tests sont passes.");
