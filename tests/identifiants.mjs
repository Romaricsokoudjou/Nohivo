// Identifiants de membre (AD, PR, UL), intermédiaire obligatoire à l'inscription, activation à la première commande payée.
// Prérequis : l'administrateur principal (AD00001) existe (npm run admin:create sur une base neuve).
// Usage : PSQL_URL=postgresql://... node tests/identifiants.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
const stamp = Date.now();

let ipCounter = 10;
function client(ip = `10.30.${Math.floor(stamp / 1000) % 250}.${ipCounter++}`) {
  let cookie = "";
  return async (method, path, body) => {
    const headers = { Origin: BASE, "CF-Connecting-IP": ip };
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (body !== undefined) { payload = JSON.stringify(body); headers["Content-Type"] = "application/json"; }
    const res = await fetch(BASE + "/api/v1" + path, { method, headers, body: payload });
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
const sqlRun = (q) => execSync(`psql "${PSQL}" -q -v ON_ERROR_STOP=1 -c "${q}"`, { stdio: ["ignore", "pipe", "pipe"] });
const sqlValue = (q) => execSync(`psql "${PSQL}" -At -c "${q}"`).toString().trim();
const num = (id) => Number(id.slice(2));

// Contact WhatsApp, obligatoire à l'inscription (un numéro différent à chaque compte).
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const person = (first, extra = {}) => ({
  whatsapp: WA(), firstName: first, lastName: "Kamga", email: `${first.toLowerCase()}.id${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", ...extra,
});

let r;

// ---------- Administrateur principal ----------
assert.equal(sqlValue(`SELECT count(*) FROM users WHERE member_id = 'AD00001' AND admin_role_id IS NOT NULL AND activated_at IS NOT NULL AND status = 'active'`), "1");
const adminName = sqlValue(`SELECT first_name || ' ' || upper(left(last_name, 1)) || '.' FROM users WHERE member_id = 'AD00001'`);
r = await client()("GET", "/auth/intermediary/ad00001");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.deepEqual(r.data, { memberId: "AD00001", name: adminName });
step(`AD00001 actif d'office, son nom s'affiche : ${adminName}`);

// ---------- Intermédiaire obligatoire et vérifié ----------
const alice = client();
r = await alice("POST", "/auth/register", person("Alice"));
assert.equal(r.status, 422);
r = await alice("POST", "/auth/register", person("Alice", { intermediary: "UL99999" }));
assert.equal(r.data.error, "intermediary_invalid");
r = await alice("POST", "/auth/register", person("Alice", { intermediary: "pas un identifiant" }));
assert.equal(r.data.error, "intermediary_invalid");
assert.equal(sqlValue(`SELECT count(*) FROM users WHERE email = 'alice.id${stamp}@exemple.cm'`), "0");
step("sans intermédiaire ou avec un identifiant inconnu, aucun compte n'est créé");

const ulBefore = Number(sqlValue(`SELECT last_value FROM member_id_counters WHERE prefix = 'UL'`));
r = await alice("POST", "/auth/register", person("Alice", { intermediary: "ad 00001" }));
assert.equal(r.status, 201, JSON.stringify(r.data));
const aliceId = r.data.user.memberId;
assert.equal(aliceId, `UL${String(ulBefore + 1).padStart(5, "0")}`);
assert.equal(r.data.user.activatedAt, null);
assert.equal(sqlValue(`SELECT r.code FROM referrals r JOIN users u ON u.id = r.referee_id WHERE u.member_id = '${aliceId}' AND r.program = 'user'`), "AD00001");
assert.equal(sqlValue(`SELECT referral_code FROM users WHERE member_id = '${aliceId}'`), aliceId);
step(`inscription validée par AD00001 : identifiant ${aliceId}, « En attente d'activation », AD00001 enregistré comme intermédiaire`);

// ---------- Un membre en attente ne peut pas servir d'intermédiaire ----------
const bob = client();
r = await bob("GET", `/auth/intermediary/${aliceId}`);
assert.equal(r.status, 404);
assert.equal(r.data.error, "intermediary_invalid");
r = await bob("POST", "/auth/register", person("Bob", { intermediary: aliceId }));
assert.equal(r.data.error, "intermediary_invalid");
step("identifiant d'un compte en attente d'activation refusé");

// ---------- Activation à la première commande payée ----------
const douala = sqlValue(`SELECT id FROM cities WHERE country_code = 'CM' AND slug = 'douala'`);
sqlRun(`INSERT INTO rides (service, client_id, city_id, vehicle_type, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, distance_m, price_minor, currency_code, status)
  SELECT 'go', id, '${douala}', 'moto', 'Akwa', 4.05, 9.70, 'Bonapriso', 4.03, 9.69, 2500, 1000, 'XAF', 'in_progress' FROM users WHERE member_id = '${aliceId}'`);
assert.equal(sqlValue(`SELECT activated_at IS NULL FROM users WHERE member_id = '${aliceId}'`), "t");
sqlRun(`UPDATE rides SET status = 'completed', completed_at = now() WHERE client_id = (SELECT id FROM users WHERE member_id = '${aliceId}')`);
r = await alice("GET", "/auth/me");
assert.ok(r.data.user.activatedAt, "Alice devrait être active");
r = await bob("GET", `/auth/intermediary/${aliceId.toLowerCase()}`);
assert.deepEqual(r.data, { memberId: aliceId, name: "Alice K." });
r = await bob("POST", "/auth/register", person("Bob", { intermediary: aliceId }));
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.user.memberId, `UL${String(num(aliceId) + 1).padStart(5, "0")}`);
step("course payée : Alice devient active, son identifiant sert d'intermédiaire à Bob");

// Boutique : la réception confirmée active aussi le compte.
const bobId = r.data.user.memberId;
assert.equal(sqlValue(`SELECT count(*) FROM pg_trigger WHERE tgname IN ('rides_activate_client', 'shop_orders_activate_client', 'bookings_activate_client')`), "3");
step("activation aussi par un achat reçu en boutique ou une prestation confirmée (déclencheurs en place)");

// Un compte suspendu n'est plus un membre actif.
sqlRun(`UPDATE users SET status = 'suspended' WHERE member_id = '${aliceId}'`);
r = await client()("POST", "/auth/register", person("Carine", { intermediary: aliceId }));
assert.equal(r.data.error, "intermediary_invalid");
sqlRun(`UPDATE users SET status = 'active' WHERE member_id = '${aliceId}'`);
step("compte suspendu refusé comme intermédiaire");

// ---------- Professionnels : préfixe PR ----------
const prBefore = Number(sqlValue(`SELECT last_value FROM member_id_counters WHERE prefix = 'PR'`));
r = await client()("POST", "/auth/register", person("Didier", { intermediary: "AD00001", accountType: "pro" }));
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.user.memberId, `PR${String(prBefore + 1).padStart(5, "0")}`);
assert.equal(r.data.user.activatedAt, null);
step(`professionnel : ${r.data.user.memberId}`);

// ---------- Numéros uniques et qui se suivent, même en simultané ----------
const results = await Promise.all(
  [1, 2, 3, 4, 5].map((i) => client()("POST", "/auth/register", person(`Multi${i}`, { intermediary: "AD00001" }))),
);
for (const x of results) assert.equal(x.status, 201, JSON.stringify(x.data));
const nums = results.map((x) => num(x.data.user.memberId)).sort((a, b) => a - b);
assert.equal(new Set(nums).size, 5);
assert.equal(nums[4] - nums[0], 4);
// Une inscription refusée ne consomme pas de numéro.
const ulNow = Number(sqlValue(`SELECT last_value FROM member_id_counters WHERE prefix = 'UL'`));
r = await client()("POST", "/auth/register", person("Multi1", { intermediary: "AD00001" }));
assert.equal(r.data.error, "email_taken");
assert.equal(Number(sqlValue(`SELECT last_value FROM member_id_counters WHERE prefix = 'UL'`)), ulNow);
step(`5 inscriptions simultanées : numéros ${nums[0]} à ${nums[4]}, sans doublon ni trou`);

// ---------- Recherche du nom limitée ----------
const curious = client();
let limited = false;
for (let i = 0; i < 25; i++) {
  r = await curious("GET", `/auth/intermediary/UL${String(90000 + i).padStart(5, "0")}`);
  if (r.status === 429) { limited = true; assert.ok(i >= 20, `limite atteinte trop tôt (${i})`); break; }
}
assert.ok(limited, "la recherche devrait être limitée");
assert.equal(r.data.error, "too_many_lookups");
step("au-delà de 20 recherches en 10 minutes, la même adresse doit patienter");

// ---------- Espace administrateur ----------
r = await bob("GET", "/admin/users");
assert.equal(r.status, 403);
const adminRole = sqlValue(`SELECT id FROM admin_roles WHERE key = 'super_admin'`);
const boss = client();
r = await boss("POST", "/auth/register", person("Boss", { intermediary: "AD00001" }));
sqlRun(`UPDATE users SET admin_role_id = '${adminRole}' WHERE email = 'boss.id${stamp}@exemple.cm'`);
r = await boss("GET", `/admin/users?q=${bobId}`);
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.users.length, 1);
assert.equal(r.data.users[0].memberId, bobId);
assert.equal(r.data.users[0].activated, false);
step("l'administration voit l'identifiant et le statut, et peut chercher par identifiant");

console.log("\nIdentifiants et intermédiaire : tous les tests passent.");
