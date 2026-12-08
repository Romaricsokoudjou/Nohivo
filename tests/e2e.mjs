// Parcours de bout en bout contre une instance lancée (wrangler dev).
// Usage : node tests/e2e.mjs http://localhost:8787 [commande SQL pour promouvoir un admin]
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
const stamp = Date.now();

function client() {
  let cookie = "";
  return async (method, path, body, isForm = false) => {
    const headers = { Origin: BASE };
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (isForm) payload = body;
    else if (body !== undefined) { payload = JSON.stringify(body); headers["Content-Type"] = "application/json"; }
    const res = await fetch(BASE + "/api/v1" + path, { method, headers, body: payload });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const data = res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text();
    return { status: res.status, data };
  };
}

const step = (name) => console.log("  ok -", name);
const pro = client();
const admin = client();
const visitor = client();

// Catalogue et villes
const cat = await visitor("GET", "/ref/catalog?lang=fr");
assert.equal(cat.status, 200);
assert.ok(cat.data.categories.length >= 14);
const electricien = cat.data.categories.flatMap((c) => c.trades).find((t) => t.slug === "electricien-batiment");
step(`catalogue : ${cat.data.categories.length} catégories`);
const cities = await visitor("GET", "/ref/countries/CM/cities");
const douala = cities.data.cities.find((c) => c.slug === "douala");
assert.ok(douala);
const sugg = await visitor("GET", "/ref/trades/suggest?q=electri&lang=fr");
assert.ok(sugg.data.trades.length > 0);
step("suggestion de métiers");

// Inscription d'un professionnel
let r = await pro("POST", "/auth/register", { firstName: "Paul", lastName: "Ngono", email: `paul${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id, accountType: "pro" });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.ok(r.data.user.roles.includes("pro"));
step("inscription pro");
r = await pro("POST", "/auth/register", { firstName: "X", lastName: "Y", email: `paul${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" });
assert.equal(r.status, 409);
step("e-mail en double refusé");

// Vérification e-mail (code renvoyé en développement)
r = await pro("POST", "/auth/verify-email/request");
assert.equal(r.status, 200);
assert.ok(r.data.devCode);
r = await pro("POST", "/auth/verify-email/confirm", { code: r.data.devCode });
assert.equal(r.status, 200);
r = await pro("GET", "/auth/me");
assert.ok(r.data.user.emailVerifiedAt);
step("e-mail vérifié");

// Profil
r = await pro("PUT", "/me/pro", { displayName: "Paul Électricité", kind: "artisan", headline: "Dépannage électrique 7j/7", bio: "10 ans d'expérience", yearsExperience: 10, cityId: douala.id, lat: 4.0483, lng: 9.7043, travelRadiusKm: 15, offersHomeService: true, offersWorkshopService: true, workshopAddress: "Akwa, rue Joss", publicPhone: "+237690000001" });
assert.equal(r.status, 200, JSON.stringify(r.data));
const slug = r.data.slug;
r = await pro("PUT", "/me/pro/trades", { trades: [{ tradeId: electricien.id, isPrimary: true }] });
assert.equal(r.status, 200);
r = await pro("PUT", "/me/pro/prices", { prices: [{ label: "Diagnostic", unit: "fixed", amountMinor: 5000 }, { label: "Installation", unit: "on_quote" }] });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await pro("PUT", "/me/pro/availability", { slots: [{ weekday: 1, start: "08:00", end: "18:00" }] });
assert.equal(r.status, 200);
step("profil, métiers, tarifs, horaires");

// Publication impossible sans être vérifié ? Non : publication libre, badge réservé aux dossiers validés.
r = await pro("POST", "/me/pro/submit-verification");
assert.equal(r.status, 422);
assert.equal(r.data.error, "identity_document_required");
const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
let fd = new FormData();
fd.set("file", new Blob([png], { type: "image/png" }), "cni.png");
fd.set("kind", "identity");
r = await pro("POST", "/me/pro/documents", fd, true);
assert.equal(r.status, 201, JSON.stringify(r.data));
const docId = r.data.document.id;
fd = new FormData();
fd.set("file", new Blob([png], { type: "image/png" }), "chantier.png");
r = await pro("POST", "/me/pro/photos", fd, true);
assert.equal(r.status, 201);
const photoKey = r.data.photo.objectKey;
const photo = await fetch(`${BASE}/files/${photoKey}`);
assert.equal(photo.status, 200);
const privateTry = await fetch(`${BASE}/files/private/documents/x`);
assert.equal(privateTry.status, 404);
step("documents privés et photos publiques");

r = await pro("POST", "/me/pro/submit-verification");
assert.equal(r.status, 200);
r = await pro("POST", "/me/pro/publish", { published: true });
assert.equal(r.status, 200);
step("dossier soumis, profil publié");

r = await visitor("GET", `/pros/search?trade=electricien-batiment&city=${douala.id}`);
let hit = r.data.results.find((p) => p.slug === slug);
assert.ok(hit, "pro visible dans la recherche");
assert.equal(hit.verified, false, "pas de badge avant validation");
step("visible en recherche, sans badge");

// Administrateur
r = await admin("POST", "/auth/register", { firstName: "Admin", lastName: "Nohivo", email: `admin${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" });
assert.equal(r.status, 201);
r = await admin("GET", "/admin/stats");
assert.equal(r.status, 403);
execSync(`psql "${PSQL}" -q -c "UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'admin${stamp}@exemple.cm'"`);
r = await admin("GET", "/admin/stats");
assert.equal(r.status, 200);
step("accès admin limité au rôle");

r = await admin("POST", `/admin/verifications/${hit.id}/decision`, { decision: "approved" });
assert.equal(r.status, 422, "badge refusé tant que la pièce n'est pas validée");
const file = await fetch(`${BASE}/api/v1/admin/documents/${docId}/file`, { headers: {} });
assert.equal(file.status, 401);
r = await admin("POST", `/admin/documents/${docId}/review`, { status: "approved" });
assert.equal(r.status, 200);
r = await admin("POST", `/admin/verifications/${hit.id}/decision`, { decision: "approved" });
assert.equal(r.status, 200);
step("validation du dossier");

r = await visitor("GET", `/pros/search?lat=4.05&lng=9.70&radiusKm=10&verified=1`);
hit = r.data.results.find((p) => p.slug === slug);
assert.ok(hit && hit.verified && hit.distanceKm !== null);
step(`recherche géolocalisée : ${hit.distanceKm} km, badge vérifié`);

r = await visitor("GET", `/pros/${slug}?lang=en`);
assert.equal(r.status, 200);
assert.equal(r.data.pro.trades[0].name, "Building electrician");
assert.equal(r.data.pro.userId, undefined);
step("profil public traduit");

r = await pro("GET", "/me/notifications");
assert.ok(r.data.notifications.some((n) => n.type === "verification.approved"));
r = await admin("GET", "/admin/audit");
assert.ok(r.data.entries.some((e) => e.action === "pro.verification_approved"));
step("notification et journal d'audit");

r = await admin("POST", "/admin/trades", { categoryId: cat.data.categories[0].id, names: { fr: `Métier test ${stamp}`, en: `Test trade ${stamp}` } });
assert.equal(r.status, 201);
r = await admin("POST", "/admin/commission-rules", { countryCode: "CM", flatMinor: 2000, location: "at_home" });
assert.equal(r.status, 201);
step("gestion du catalogue et des commissions");

// Cross-site
const cs = await fetch(BASE + "/api/v1/auth/logout", { method: "POST", headers: { Origin: "https://attaquant.example" } });
assert.equal(cs.status, 403);
step("requête d'un autre site refusée");

r = await pro("POST", "/auth/logout");
r = await pro("GET", "/auth/me");
assert.equal(r.data.user, null);
r = await pro("POST", "/auth/login", { identifier: `PAUL${stamp}@exemple.cm`, password: "mauvais" });
assert.equal(r.status, 401);
r = await pro("POST", "/auth/login", { identifier: `PAUL${stamp}@exemple.cm`, password: "motdepasse1" });
assert.equal(r.status, 200);
step("déconnexion et reconnexion");

console.log("\nTous les tests sont passés.");
