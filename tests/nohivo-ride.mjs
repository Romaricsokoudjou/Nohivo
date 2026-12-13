// NOHIVO RIDE lot 1 : compte chauffeur sur le compte NOHIVO existant, six statuts, documents avec expiration,
// décisions de l'administration journalisées. Contre une instance lancée (wrangler dev).
// Usage : PSQL_URL=postgres://... node tests/nohivo-ride.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
const stamp = Date.now();
const sql = (q) => execSync(`psql "${PSQL}" -q -t -A -c "${q}"`, { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();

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

const douala = (await client()("GET", "/ref/countries/CM/cities")).data.cities.find((c) => c.slug === "douala");
const driver = client();
const client2 = client();
const admin = client();
let r;
const email = (n) => `${n}.ride${stamp}@exemple.cm`;
const register = (who, first, accountType) =>
  who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: first, lastName: "Test", email: email(first.toLowerCase()), password: "motdepasse1", countryCode: "CM", cityId: douala.id, ...(accountType ? { accountType } : {}) });
const upload = (who, kind, expiresAt) => {
  const form = new FormData();
  form.append("kind", kind);
  if (expiresAt) form.append("expiresAt", expiresAt);
  form.append("file", new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], { type: "application/pdf" }), `${kind}.pdf`);
  return who("POST", "/mobility/courier/documents", form, true);
};
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

// Inscription depuis NOHIVO RIDE : identifiant PR, compte client ordinaire (pas de rôle pro).
r = await register(driver, "Rachid", "driver");
assert.equal(r.status, 201, JSON.stringify(r.data));
const driverId = sql(`SELECT id FROM users WHERE email = '${email("rachid")}'`);
assert.match(sql(`SELECT member_id FROM users WHERE id = '${driverId}'`), /^PR\d{5,}$/);
assert.equal(sql(`SELECT string_agg(role::text, ',') FROM user_roles WHERE user_id = '${driverId}'`), "client");
// Un client existant garde son identifiant UL : aucun second compte.
r = await register(client2, "Clara");
assert.equal(r.status, 201);
assert.match(sql(`SELECT member_id FROM users WHERE email = '${email("clara")}'`), /^UL\d{5,}$/);
r = await register(admin, "Admin");
sql(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = '${email("admin")}'`);
assert.equal((await admin("POST", "/auth/login", { identifier: email("admin"), password: "motdepasse1" })).status, 200);
step("inscription RIDE : identifiant PR, compte client existant réutilisé (UL)");

// Pas encore de profil : l'intermédiaire de l'inscription est proposé.
r = await driver("GET", "/mobility/courier");
assert.equal(r.data.courier, null);
assert.equal(r.data.suggestedReferral, INTERMEDIARY);
const base = { cityId: douala.id, vehicleType: "car", vehicleLabel: "Toyota Yaris grise", plate: `RD ${stamp % 10000}`, offersFlash: true, offersGo: true };
r = await driver("PUT", "/mobility/courier", { ...base, referralCode: INTERMEDIARY });
assert.equal(r.data.error, "residence_area_required");
r = await driver("PUT", "/mobility/courier", { ...base, residenceArea: "Bonamoussadi" });
assert.equal(r.data.error, "referral_code_required");
r = await driver("PUT", "/mobility/courier", { ...base, residenceArea: "Bonamoussadi", referralCode: "PR99999" });
assert.equal(r.data.error, "referral_code_invalid");
r = await driver("PUT", "/mobility/courier", { ...base, residenceArea: "Bonamoussadi", referralCode: INTERMEDIARY.toLowerCase() });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await driver("GET", "/mobility/courier");
const c = r.data.courier;
assert.equal(c.accountStatus, "documents_incomplete");
assert.equal(c.residenceArea, "Bonamoussadi");
assert.equal(c.recommendedById, INTERMEDIARY);
assert.deepEqual(c.requiredDocuments, ["identity", "driving_license", "photo"]);
step("profil chauffeur : zone de résidence et code de parrainage obligatoires, recommandation enregistrée");

// Documents : date d'expiration, copie expirée refusée, photo obligatoire.
r = await upload(driver, "driving_license", day(-1));
assert.equal(r.data.error, "document_expired");
r = await upload(driver, "driving_license", "31/12/2030");
assert.equal(r.data.error, "expiry_date_invalid");
r = await upload(driver, "identity", day(400));
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.document.expiresAt, day(400));
r = await upload(driver, "driving_license", day(20));
assert.equal(r.status, 201);
const licenceId = r.data.document.id;
r = await driver("POST", "/mobility/courier/submit");
assert.equal(r.data.error, "courier_documents_missing");
r = await upload(driver, "photo");
assert.equal(r.status, 201);
r = await driver("POST", "/mobility/courier/submit");
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await driver("GET", "/mobility/courier");
assert.equal(r.data.courier.accountStatus, "pending");
assert.ok(r.data.courier.submittedAt);
r = await driver("POST", "/mobility/courier/availability", { available: true });
assert.equal(r.status, 403);
step("documents avec expiration, photo obligatoire, dossier en attente de vérification");

// Administration : liste par statut, recherche par identifiant, demande de documents.
const memberId = sql(`SELECT member_id FROM users WHERE id = '${driverId}'`);
r = await admin("GET", `/admin/mobility/couriers?status=pending&q=${memberId}`);
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.couriers.length, 1);
const courierId = r.data.couriers[0].id;
assert.equal(r.data.couriers[0].status, "pending");
r = await admin("POST", `/admin/mobility/couriers/${courierId}/decision`, { decision: "request_info" });
assert.equal(r.data.error, "reason_required");
r = await admin("POST", `/admin/mobility/couriers/${courierId}/decision`, { decision: "request_info", reason: "Assurance du véhicule manquante", documents: ["insurance"] });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await driver("GET", "/mobility/courier");
assert.equal(r.data.courier.accountStatus, "documents_incomplete");
assert.equal(r.data.courier.infoRequest, "Assurance du véhicule manquante");
assert.deepEqual(r.data.courier.infoRequestDocuments, ["insurance"]);
assert.ok(sql(`SELECT count(*) FROM notifications WHERE user_id = '${driverId}' AND type = 'courier.request_info'`) === "1");
r = await upload(driver, "insurance", day(200));
assert.equal(r.status, 201);
r = await driver("POST", "/mobility/courier/submit");
assert.equal(r.status, 200);
r = await driver("GET", "/mobility/courier");
assert.equal(r.data.courier.infoRequest, null);
step("demande de documents avec motif, renvoi du dossier");

// Approbation : documents obligatoires validés et en cours de validité.
r = await admin("POST", `/admin/mobility/couriers/${courierId}/decision`, { decision: "approved" });
assert.equal(r.data.error, "courier_documents_not_approved");
r = await admin("GET", `/admin/mobility/couriers/${courierId}`);
for (const d of r.data.documents) assert.equal((await admin("POST", `/admin/mobility/documents/${d.id}/review`, { status: "approved" })).status, 200);
r = await admin("POST", `/admin/mobility/couriers/${courierId}/decision`, { decision: "approved" });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await driver("GET", "/mobility/courier");
assert.equal(r.data.courier.accountStatus, "active");
step("compte approuvé après validation des documents");

// Document expiré : plus de mise en ligne ni de mission jusqu'à une nouvelle copie validée.
sql(`UPDATE courier_documents SET expires_at = current_date - 1 WHERE id = '${licenceId}'`);
r = await driver("GET", "/mobility/courier");
assert.deepEqual(r.data.courier.expiredDocuments, ["driving_license"]);
r = await driver("POST", "/mobility/courier/availability", { available: true });
assert.equal(r.data.error, "courier_documents_expired");
r = await driver("GET", "/mobility/courier/offers");
assert.equal(r.data.error, "courier_documents_expired");
r = await upload(driver, "driving_license", day(700));
const newLicence = r.data.document.id;
assert.equal((await admin("POST", `/admin/mobility/documents/${newLicence}/review`, { status: "approved" })).status, 200);
r = await driver("GET", "/mobility/courier");
assert.deepEqual(r.data.courier.expiredDocuments, []);
step("document expiré : chauffeur bloqué jusqu'à la validation d'une nouvelle copie");

// Suspension, réactivation, désactivation : l'activité seule, le compte NOHIVO reste ouvert.
sql(`UPDATE couriers SET available = true WHERE id = '${courierId}'`);
r = await admin("POST", `/admin/mobility/couriers/${courierId}/decision`, { decision: "suspend" });
assert.equal(r.data.error, "reason_required");
r = await admin("POST", `/admin/mobility/couriers/${courierId}/decision`, { decision: "suspend", reason: "Plainte en cours d'examen" });
assert.equal(r.status, 200);
assert.equal(sql(`SELECT available FROM couriers WHERE id = '${courierId}'`), "f");
r = await driver("GET", "/mobility/courier");
assert.equal(r.data.courier.accountStatus, "suspended");
assert.equal(r.data.courier.statusReason, "Plainte en cours d'examen");
r = await driver("POST", "/mobility/courier/availability", { available: true });
assert.equal(r.data.error, "courier_suspended");
assert.equal((await driver("GET", "/me/wallet")).status, 200);
r = await admin("GET", `/admin/mobility/couriers?status=suspended&q=${memberId}`);
assert.equal(r.data.couriers.length, 1);
r = await admin("POST", `/admin/mobility/couriers/${courierId}/decision`, { decision: "suspend", reason: "encore" });
assert.equal(r.data.error, "courier_status_unchanged");
r = await admin("POST", `/admin/mobility/couriers/${courierId}/decision`, { decision: "reactivate" });
assert.equal(r.status, 200);
r = await driver("GET", "/mobility/courier");
assert.equal(r.data.courier.accountStatus, "active");
r = await admin("POST", `/admin/mobility/couriers/${courierId}/decision`, { decision: "disable", reason: "Fraude avérée" });
assert.equal(r.status, 200);
r = await driver("GET", "/mobility/courier");
assert.equal(r.data.courier.accountStatus, "disabled");
r = await driver("POST", "/mobility/courier/submit");
assert.equal(r.status, 409);
step("suspension, réactivation et désactivation, compte NOHIVO toujours ouvert");

// Journal : chaque décision est tracée, et visible dans le dossier.
r = await admin("GET", `/admin/mobility/couriers/${courierId}`);
const actions = r.data.history.map((h) => h.action);
for (const a of ["courier.submitted", "courier.request_info", "courier.approved", "courier.suspend", "courier.reactivate", "courier.disable"]) assert.ok(actions.includes(a), a);
r = await driver("GET", `/admin/mobility/couriers/${courierId}`);
assert.equal(r.status, 403);
step("journal d'audit des décisions, dossier réservé à l'administration");

console.log("NOHIVO RIDE : tous les tests passent.");
