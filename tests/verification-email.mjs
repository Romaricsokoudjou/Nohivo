// Vérification de l'e-mail à l'inscription : pas de session avant le code, connexion d'un compte non confirmé,
// renvoi limité, mauvais code, e-mail obligatoire, anciennes sessions de comptes non confirmés fermées.
// Usage : PSQL_URL=$DATABASE_URL node tests/verification-email.mjs http://localhost:8787 (hors production : le code est renvoyé dans devCode)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL_URL = process.env.PSQL_URL;
const stamp = Date.now();
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

// Client brut : ne confirme rien tout seul, pour tester chaque étape.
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
    return { status: res.status, data };
  };
}
const step = (name) => console.log("  ok -", name);
const psql = (q) => execFileSync("psql", [PSQL_URL, "-tAc", q], { encoding: "utf8" }).trim();

const email = `verif${stamp}@exemple.cm`;
const base = { intermediary: INTERMEDIARY, firstName: "Vera", lastName: "Test", password: "motdepasse1", countryCode: "CM" };

// E-mail obligatoire.
const a = client();
let r = await a("POST", "/auth/register", { ...base, whatsapp: WA() });
assert.equal(r.status, 422);
assert.equal(r.data.error, "validation_failed");
step("inscription sans e-mail refusée");

// Inscription : un code est envoyé, aucune session.
r = await a("POST", "/auth/register", { ...base, email: email.toUpperCase() });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.verificationRequired, true);
assert.equal(r.data.email, email);
assert.equal(r.data.user, undefined, "pas d'utilisateur renvoyé avant le code");
const code1 = r.data.devCode;
assert.match(code1, /^\d{6}$/);
r = await a("GET", "/auth/me");
assert.equal(r.data.user, null, "pas connecté avant le code");
step("compte créé, code envoyé, pas encore connecté");

// Renvoi bloqué pendant une minute ; adresse inconnue : même réponse.
r = await a("POST", "/auth/verify-email/send", { identifier: email });
assert.equal(r.status, 429);
r = await a("POST", "/auth/verify-email/send", { identifier: `inconnu${stamp}@exemple.cm` });
assert.equal(r.status, 200);
assert.equal(r.data.devCode, undefined);
step("renvoi limité, adresse inconnue sans code");

// Connexion avant confirmation : pas de session, adresse masquée, le dernier code reste valable.
r = await a("POST", "/auth/login", { identifier: email, password: "motdepasse1" });
assert.equal(r.status, 403);
assert.equal(r.data.error, "email_not_verified");
assert.equal(r.data.email, `ve***@exemple.cm`);
r = await a("GET", "/auth/me");
assert.equal(r.data.user, null);
r = await a("POST", "/auth/login", { identifier: email, password: "mauvais-mot" });
assert.equal(r.status, 401, "le mot de passe est vérifié avant tout");
step("connexion refusée tant que l'adresse n'est pas confirmée");

// Mauvais code, puis bon code : connecté, adresse confirmée.
const wrong = code1 === "000000" ? "111111" : "000000";
r = await a("POST", "/auth/verify-email/complete", { identifier: email, code: wrong });
assert.equal(r.status, 422);
assert.equal(r.data.error, "code_invalid");
r = await a("POST", "/auth/verify-email/complete", { identifier: email, code: code1 });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.user.email, email);
assert.ok(r.data.user.emailVerifiedAt);
r = await a("GET", "/auth/me");
assert.equal(r.data.user?.email, email);
step("bon code : adresse confirmée et connecté");

// Le code ne sert qu'une fois ; connexion normale ensuite.
r = await client()("POST", "/auth/verify-email/complete", { identifier: email, code: code1 });
assert.equal(r.status, 422);
const b = client();
r = await b("POST", "/auth/login", { identifier: email, password: "motdepasse1" });
assert.equal(r.status, 200, JSON.stringify(r.data));
step("code à usage unique, connexion normale ensuite");

// Compte déjà ouvert mais non confirmé (créé avant ce changement) : sa session ne sert plus, il confirme à la prochaine connexion.
if (PSQL_URL) {
  psql(`UPDATE users SET email_verified_at = NULL WHERE lower(email) = '${email}'`);
  r = await b("GET", "/auth/me");
  assert.equal(r.data.user, null, "session d'un compte non confirmé fermée");
  r = await b("POST", "/auth/login", { identifier: email, password: "motdepasse1" });
  assert.equal(r.status, 403);
  assert.match(r.data.devCode, /^\d{6}$/, "un nouveau code est envoyé à la connexion");
  r = await b("POST", "/auth/verify-email/complete", { identifier: email, code: r.data.devCode });
  assert.equal(r.status, 200);
  r = await b("GET", "/auth/me");
  assert.ok(r.data.user);
  step("ancien compte non confirmé : code à la connexion, puis accès");
}

// Connexion par numéro : le code part à l'e-mail du compte.
const wa = WA();
const c = client();
r = await c("POST", "/auth/register", { ...base, firstName: "Numa", email: `numa${stamp}@exemple.cm`, whatsapp: wa });
assert.equal(r.status, 201);
const numaCode = r.data.devCode;
r = await c("POST", "/auth/login", { identifier: wa, password: "motdepasse1" });
assert.equal(r.status, 403);
assert.equal(r.data.email, "nu***@exemple.cm");
assert.equal(r.data.devCode, undefined, "pas de nouveau code dans la minute : celui de l'inscription reste valable");
r = await c("POST", "/auth/verify-email/complete", { identifier: wa, code: numaCode });
assert.equal(r.status, 200, JSON.stringify(r.data));
step("connexion par numéro : code envoyé à l'e-mail du compte");

// L'administrateur n'est pas concerné.
r = await client()("POST", "/auth/login", { identifier: "admin.test@exemple.cm", password: process.env.ADMIN_PASSWORD ?? "adminmotdepasse1" });
if (r.status !== 401) {
  assert.equal(r.status, 200, JSON.stringify(r.data));
  step("administrateur connecté sans code");
}

console.log("verification-email : tout est bon");
