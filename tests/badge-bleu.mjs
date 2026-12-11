// Badge bleu : l'administration le donne ou le retire à n'importe quel compte, vérifié ou non.
// Fiche du compte et suppression par l'administration.
// Usage : PSQL_URL=postgresql://... node tests/badge-bleu.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
if (!PSQL) throw new Error("PSQL_URL manquant");
const stamp = Date.now();
const sqlRun = (q) => execSync(`psql "${PSQL}" -q -v ON_ERROR_STOP=1 -c "${q}"`, { stdio: ["ignore", "pipe", "pipe"] });
const sqlValue = (q) => execSync(`psql "${PSQL}" -At -c "${q}"`).toString().trim();

function client() {
  let cookie = "";
  return async (method, path, body) => {
    const headers = { Origin: BASE };
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (body !== undefined) { payload = JSON.stringify(body); headers["Content-Type"] = "application/json"; }
    const res = await fetch(BASE + "/api/v1" + path, { method, headers, body: payload });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const data = res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text();
    // Outside production the sign-up code comes back in devCode and is confirmed straight away.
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

const cities = await client()("GET", "/ref/countries/CM/cities");
const douala = cities.data.cities.find((c) => c.slug === "douala");
const register = (who, name) =>
  who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: name, lastName: "Test", email: `${name.toLowerCase()}.badge${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });

const eva = client();
let r = await register(eva, "Eva");
assert.equal(r.status, 201, JSON.stringify(r.data));
const evaId = r.data.user.id;
assert.equal(r.data.user.blueBadge, false);

const boss = client();
r = await register(boss, "Chef");
sqlRun(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE id = '${r.data.user.id}'`);

r = await eva("POST", `/admin/users/${evaId}/blue-badge`, { on: true });
assert.equal(r.status, 403);
step("un compte sans rôle d'administration ne peut pas donner le badge");

// Compte simple, non activé et sans profil professionnel vérifié : le badge est quand même accordé.
r = await boss("POST", `/admin/users/${evaId}/blue-badge`, { on: true });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await eva("GET", "/auth/me");
assert.equal(r.data.user.blueBadge, true);
r = await boss("GET", `/admin/users?q=${encodeURIComponent(`eva.badge${stamp}`)}`);
assert.equal(r.data.users[0].blueBadge, true);
assert.equal(sqlValue(`SELECT count(*) FROM audit_logs WHERE action = 'user.blue_badge_granted' AND entity_id = '${evaId}'`), "1");
step("l'administration donne le badge bleu à un compte non vérifié, action tracée");

r = await boss("POST", `/admin/users/${evaId}/blue-badge`, { on: false });
assert.equal(r.status, 200);
r = await eva("GET", "/auth/me");
assert.equal(r.data.user.blueBadge, false);
assert.equal(sqlValue(`SELECT count(*) FROM audit_logs WHERE action = 'user.blue_badge_removed' AND entity_id = '${evaId}'`), "1");
step("l'administration retire le badge bleu");

r = await boss("POST", `/admin/users/00000000-0000-0000-0000-000000000000/blue-badge`, { on: true });
assert.equal(r.status, 404);
step("compte inconnu : 404");

// ---------- Fiche du compte et suppression ----------
r = await boss("GET", `/admin/users/${evaId}`);
assert.equal(r.status, 200);
assert.equal(r.data.user.firstName, "Eva");
step("fiche du compte ouverte depuis la liste");

const evaMember = sqlValue(`SELECT member_id FROM users WHERE id = '${evaId}'`);
r = await boss("POST", `/admin/users/${evaId}/delete`, { confirm: "XX00000", reason: "Test" });
assert.equal(r.status, 422);
r = await eva("POST", `/admin/users/${evaId}/delete`, { confirm: evaMember, reason: "Test" });
assert.equal(r.status, 403);
r = await boss("POST", `/admin/users/${evaId}/delete`, { confirm: evaMember, reason: "Demande du membre" });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(sqlValue(`SELECT status || '|' || coalesce(email, '-') || '|' || first_name || '|' || (deleted_at IS NOT NULL) FROM users WHERE id = '${evaId}'`), "disabled|-|Compte|true");
assert.equal(sqlValue(`SELECT count(*) FROM sessions WHERE user_id = '${evaId}'`), "0");
assert.equal(sqlValue(`SELECT count(*) FROM audit_logs WHERE action = 'user.deleted' AND entity_id = '${evaId}'`), "1");
r = await boss("POST", `/admin/users/${evaId}/status`, { status: "active", reason: "Essai" });
assert.equal(r.status, 422);
step("suppression : identifiant retapé, données personnelles effacées, sessions fermées, réactivation impossible");

r = await register(client(), "Eva");
assert.equal(r.status, 201, JSON.stringify(r.data));
step("la même adresse e-mail peut créer un nouveau compte");
console.log("Badge bleu : OK");
