// Mot de passe oublié : code à 6 chiffres envoyé à l'adresse e-mail du compte, nouveau mot de passe,
// sessions précédentes fermées, connexion avec le nouveau mot de passe.
// Usage : node tests/mot-de-passe.mjs http://localhost:8787 (sans fournisseur d'e-mail, hors production : le code est renvoyé dans devCode)
import assert from "node:assert/strict";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const BASE = process.argv[2] ?? "http://localhost:8787";
const stamp = Date.now();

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

const cities = await client()("GET", "/ref/countries/CM/cities");
const douala = cities.data.cities.find((c) => c.slug === "douala");
const email = `oubli${stamp}@exemple.cm`;

// Compte avec une session ouverte (ancien appareil).
const old = client();
let r = await old("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Oubli", lastName: "Test", email, password: "ancienmotdepasse", countryCode: "CM", cityId: douala.id });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await old("GET", "/auth/me");
assert.ok(r.data.user);
step("compte créé, session ouverte");

// Adresse inconnue : même réponse, aucun code.
const anon = client();
r = await anon("POST", "/auth/password/forgot", { email: `inconnu${stamp}@exemple.cm` });
assert.equal(r.status, 200);
assert.equal(r.data.devCode, undefined);
step("adresse inconnue : même réponse, pas de code");

// Demande de code (adresse en majuscules acceptée).
r = await anon("POST", "/auth/password/forgot", { email: email.toUpperCase() });
assert.equal(r.status, 200, JSON.stringify(r.data));
const code1 = r.data.devCode;
assert.match(code1, /^\d{6}$/);
r = await anon("POST", "/auth/password/forgot", { email });
assert.equal(r.status, 429);
assert.equal(r.data.error, "too_many_requests");
step("code envoyé, nouvelle demande bloquée pendant une minute");

// Mauvais code, mot de passe trop court.
const wrong = code1 === "000000" ? "111111" : "000000";
r = await anon("POST", "/auth/password/reset", { email, code: wrong, password: "nouveaumotdepasse" });
assert.equal(r.status, 422);
r = await anon("POST", "/auth/password/reset", { email, code: code1, password: "court" });
assert.equal(r.status, 422);
assert.equal(r.data.error, "validation_failed");
step("mauvais code et mot de passe trop court refusés");

// Bon code : nouveau mot de passe, connecté, ancienne session fermée.
r = await anon("POST", "/auth/password/reset", { email, code: code1, password: "nouveaumotdepasse" });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.user.email, email);
assert.ok(r.data.user.emailVerifiedAt, "adresse marquée vérifiée");
r = await anon("GET", "/auth/me");
assert.ok(r.data.user, "connecté après le changement");
r = await old("GET", "/auth/me");
assert.equal(r.data.user, null, "ancienne session fermée");
step("mot de passe changé, connecté, ancienne session fermée");

// Le code ne sert qu'une fois ; ancien mot de passe refusé, nouveau accepté.
r = await client()("POST", "/auth/password/reset", { email, code: code1, password: "encoreunautre1" });
assert.equal(r.status, 422);
r = await client()("POST", "/auth/login", { identifier: email, password: "ancienmotdepasse" });
assert.equal(r.status, 401);
r = await client()("POST", "/auth/login", { identifier: email, password: "nouveaumotdepasse" });
assert.equal(r.status, 200);
step("code à usage unique, connexion avec le nouveau mot de passe");

console.log("Mot de passe oublié : tout est bon.");
