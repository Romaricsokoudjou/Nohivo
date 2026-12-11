// Contact WhatsApp facultatif à l'inscription, numéros de tous les pays (indicatif choisi dans la liste).
// Usage : node tests/indicatifs.mjs http://localhost:8787
import assert from "node:assert/strict";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
const BASE = process.argv[2] ?? "http://localhost:8787";
const stamp = Date.now();
const digits = (n) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, "0");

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
const base = { intermediary: INTERMEDIARY, lastName: "Test", password: "motdepasse1", countryCode: "CM" };

// Sans WhatsApp, avec une adresse e-mail.
let r = await client()("POST", "/auth/register", { ...base, firstName: "SansWa", email: `sanswa${stamp}@exemple.cm` });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.user.whatsapp, null);
assert.equal(r.data.user.phone, null);
step("inscription sans WhatsApp, avec une adresse e-mail");

// Ni e-mail, ni WhatsApp : rien pour se connecter.
r = await client()("POST", "/auth/register", { ...base, firstName: "Rien" });
assert.equal(r.status, 422);
assert.equal(r.data.error, "email_or_phone_required");
step("inscription refusée sans e-mail ni WhatsApp");

// Numéros d'autres pays : France, Canada, Côte d'Ivoire ; connexion avec le numéro.
for (const [name, wa] of [["France", `+336${digits(8)}`], ["Canada", `+1416${digits(7)}`], ["Ivoire", `+22507${digits(8)}`]]) {
  r = await client()("POST", "/auth/register", { ...base, firstName: name, whatsapp: wa });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.user.whatsapp, wa);
  r = await client()("POST", "/auth/login", { identifier: wa, password: "motdepasse1" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
}
step("numéros de France, du Canada et de Côte d'Ivoire acceptés, connexion par ce numéro");

console.log("Indicatifs et WhatsApp facultatif : tout est bon.");
