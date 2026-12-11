// NOHIVO GO : lieux NOHIVO (recherche tolérante aux fautes, propositions après une course, validation par l'équipe).
// Usage : PSQL_URL=postgres://... node tests/lieux.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
const stamp = Date.now();
const tag = String(stamp).slice(-6);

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
const visitor = client();
const cli = client();
const admin = client();

const { data: { cities } } = await visitor("GET", "/ref/countries/CM/cities");
const douala = cities.find((c) => c.slug === "douala");
const ndokoti = { lat: 4.0455, lng: 9.7369 };
const search = (q, extra = "") => visitor("GET", `/places/search?q=${encodeURIComponent(q)}&country=CM${extra}`);

for (const [who, first, email] of [[cli, "Awa", `awa.l${stamp}`], [admin, "Admin", `admin.l${stamp}`]]) {
  const r = await who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: first, lastName: "Test", email: `${email}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}
execSync(`psql "${PSQL}" -q -c "UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'admin.l${stamp}@exemple.cm'"`);
let r = await admin("POST", "/auth/login", { identifier: `admin.l${stamp}@exemple.cm`, password: "motdepasse1" });
assert.equal(r.status, 200);

// L'équipe ajoute un lieu avec ses autres noms.
r = await cli("POST", "/admin/places", { countryCode: "CM", name: "X", lat: 4, lng: 9 });
assert.ok([401, 403].includes(r.status), String(r.status));
const name = `Carrefour Ndokoti ${tag}`;
r = await admin("POST", "/admin/places", {
  countryCode: "CM", cityId: douala.id, name, aliases: `Rond-point Ndokoti ${tag}, Ndok ${tag}`,
  district: "Ndokoti", area: "Douala 3e", kind: "carrefour", ...ndokoti,
});
assert.equal(r.status, 201, JSON.stringify(r.data));
const placeId = r.data.place.id;
step("lieu ajouté par l'équipe ; refusé à un client");

// Recherche : début de mot, sans accents, faute de frappe, autre nom.
for (const q of [`carrefour ndokoti ${tag}`, `ndokotti ${tag}`, `rond point ndokoti ${tag}`, `ndok ${tag}`, `CARREFOUR NDÓKOTI ${tag}`]) {
  r = await search(q, `&lat=${ndokoti.lat}&lng=${ndokoti.lng}`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const hit = r.data.results.find((x) => x.id === `nohivo:${placeId}`);
  assert.ok(hit, `${q} : ${JSON.stringify(r.data.results.map((x) => x.name))}`);
  assert.equal(hit.district, "Ndokoti");
  assert.equal(hit.area, "Douala 3e");
  assert.equal(hit.city, "Douala");
  assert.ok(Math.abs(hit.lat - ndokoti.lat) < 1e-5 && Math.abs(hit.lng - ndokoti.lng) < 1e-5);
}
r = await search("a");
assert.equal(r.status, 422);
r = await visitor("GET", `/places/search?q=${encodeURIComponent(`ndokoti ${tag}`)}&country=GA`);
assert.ok(!r.data.results.some((x) => x.id === `nohivo:${placeId}`));
step("recherche : nom, faute de frappe, autre nom, majuscules et accents, quartier/arrondissement/ville, pays");

// Course : un nom tapé pour un point choisi sur la carte devient une proposition (une seule fois).
const spot = { lat: 4.0612, lng: 9.7311 };
const akwa = { lat: 4.0511, lng: 9.7008 };
const order = (extra) => cli("POST", "/mobility/rides", {
  service: "go", cityId: douala.id, vehicleType: "car", pickup: akwa, pickupAddress: "Ma position actuelle",
  dropoff: spot, dropoffAddress: `Snack chez Tonton ${tag}`, paymentMethod: "cash", ...extra,
});
r = await order({});
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await order({});
assert.equal(r.status, 201);
r = await admin("GET", `/admin/places?status=pending&q=${encodeURIComponent(`tonton ${tag}`)}`);
assert.equal(r.data.places.length, 1, JSON.stringify(r.data));
const proposal = r.data.places[0];
assert.equal(proposal.source, "ride");
r = await admin("GET", `/admin/places?status=pending&q=${encodeURIComponent("ma position actuelle")}`);
assert.equal(r.data.places.length, 0);
r = await search(`chez tonton ${tag}`);
assert.ok(!r.data.results.some((x) => x.id === `nohivo:${proposal.id}`));
step("nom tapé pendant une course : une proposition, pas de doublon, rien pour « Ma position actuelle », invisible avant validation");

// Validation par l'équipe, avec correction du nom.
r = await cli("PATCH", `/admin/places/${proposal.id}`, { status: "approved" });
assert.ok([401, 403].includes(r.status), String(r.status));
r = await admin("PATCH", `/admin/places/${proposal.id}`, { status: "approved", name: `Snack Chez Tonton ${tag}`, district: "Bonamoussadi", aliases: `tonton ${tag}` });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await search(`tonton ${tag}`);
const approved = r.data.results.find((x) => x.id === `nohivo:${proposal.id}`);
assert.ok(approved, JSON.stringify(r.data));
assert.equal(approved.district, "Bonamoussadi");
step("validé et corrigé par l'équipe : visible dans la recherche");

// Lieu choisi dans la recherche : compté, pas reproposé.
r = await order({ dropoff: ndokoti, dropoffAddress: name, dropoffPlace: `nohivo:${placeId}` });
assert.equal(r.status, 201);
r = await admin("GET", `/admin/places?status=approved&q=${encodeURIComponent(`ndok ${tag}`)}`);
assert.equal(r.data.places.find((x) => x.id === placeId).uses, 1);
step("lieu choisi dans la recherche : compté une fois");

// Refus
r = await admin("PATCH", `/admin/places/${proposal.id}`, { status: "rejected" });
assert.equal(r.status, 200);
r = await search(`tonton ${tag}`);
assert.ok(!r.data.results.some((x) => x.id === `nohivo:${proposal.id}`));
step("lieu refusé : retiré de la recherche");

// Réglage de la carte : la clé Google n'est donnée que si elle est enregistrée sur le Worker.
r = await visitor("GET", "/ref/maps");
assert.equal(r.status, 200);
assert.ok("googleMapsKey" in r.data);
step(`réglage carte : clé Google ${r.data.googleMapsKey ? "présente" : "absente (OpenStreetMap)"}`);

console.log("Lieux NOHIVO GO : tous les tests passent.");
