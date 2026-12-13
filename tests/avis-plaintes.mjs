// Évaluation des professionnels (1 à 5 étoiles, commentaire, une seule fois par prestation, avis précédents)
// et plaintes (« Porter plainte contre ce professionnel ») : motif, description, justificatifs, référence, suivi,
// traitement par l'administration, historique des décisions, aucune suspension automatique.
// Usage : PSQL_URL=postgres://... node tests/avis-plaintes.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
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
const sql = (q) => execSync(`psql "${PSQL}" -q -t -A -c "${q}"`, { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();

const douala = (await client()("GET", "/ref/countries/CM/cities")).data.cities.find((c) => c.slug === "douala");
const akwa = { lat: 4.0511, lng: 9.7008 };
const bonapriso = { lat: 4.0296, lng: 9.6919 };
const admin = client();
const pro = client();
const cli = client();
const other = client();
let r;
const email = (n) => `${n}.ap${stamp}@exemple.cm`;
for (const [who, n] of [[admin, "admin"], [pro, "pascal"], [cli, "carine"], [other, "olivier"]]) {
  r = await who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: n[0].toUpperCase() + n.slice(1), lastName: "Test", email: email(n), password: "motdepasse1", countryCode: "CM", cityId: douala.id });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}
sql(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'support') WHERE email = '${email("admin")}'`);
assert.equal((await admin("POST", "/auth/login", { identifier: email("admin"), password: "motdepasse1" })).status, 200);
const proId = sql(`SELECT id FROM users WHERE email = '${email("pascal")}'`);
assert.equal((await pro("PUT", "/mobility/courier", { residenceArea: "Akwa", referralCode: INTERMEDIARY, cityId: douala.id, vehicleType: "moto", vehicleLabel: "Moto", plate: `AP ${stamp % 10000}`, offersFlash: false, offersGo: true })).status, 200);
sql(`UPDATE couriers SET verification_status = 'approved', verified_at = now(), available = true WHERE user_id = '${proId}'`);
sql(`UPDATE courier_vehicles v SET status = 'approved' FROM couriers co WHERE co.id = v.courier_id AND co.verification_status = 'approved' AND v.status IN ('draft', 'pending')`); // NOHIVO RIDE : le véhicule en service est validé avec le compte.
const courierId = sql(`SELECT id FROM couriers WHERE user_id = '${proId}'`);
// Abonnement enregistré directement pour le test.
sql(`INSERT INTO courier_subscriptions (courier_id, plan, price_minor, currency_code, starts_at, ends_at, method) VALUES ('${courierId}', 'driver_car', 0, 'XAF', now(), now() + interval '30 days', 'cash')`);

async function ride() {
  r = await cli("POST", "/mobility/rides", { service: "go", cityId: douala.id, vehicleType: "moto", pickup: akwa, dropoff: bonapriso, pickupAddress: "Akwa", dropoffAddress: "Bonapriso" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const id = r.data.ride.id;
  for (const a of ["accept", "start"]) assert.equal((await pro("POST", `/mobility/rides/${id}/${a}`)).status, 200);
  assert.equal((await pro("POST", `/mobility/rides/${id}/complete`, {})).status, 200);
  return id;
}

// 19. Évaluation.
const r1 = await ride();
const r2 = await ride();
r = await cli("POST", `/mobility/rides/${r1}/rate`, { rating: 6 });
assert.equal(r.status, 422);
assert.equal((await pro("POST", `/mobility/rides/${r1}/rate`, { rating: 5 })).status, 403, "le pro ne se note pas");
assert.equal((await other("POST", `/mobility/rides/${r1}/rate`, { rating: 1 })).status, 404, "un tiers ne note pas");
assert.equal((await cli("POST", `/mobility/rides/${r1}/rate`, { rating: 5, comment: "Très prudent, à l'heure." })).status, 200);
assert.equal((await cli("POST", `/mobility/rides/${r1}/rate`, { rating: 1 })).status, 409, "une seule évaluation par prestation");
assert.equal((await cli("POST", `/mobility/rides/${r2}/rate`, { rating: 3 })).status, 200);
r = await cli("GET", `/mobility/rides/${r2}`);
assert.equal(r.data.ride.courier.ratingAvg, 4);
assert.equal(r.data.ride.courier.ratingCount, 2);
r = await cli("GET", `/mobility/rides/${r2}/reviews`);
assert.equal(r.data.reviews.length, 2);
assert.ok(r.data.reviews.some((x) => x.rating === 5 && x.comment === "Très prudent, à l'heure." && x.author === "Carine T."));
step("19. évaluation 1 à 5 étoiles avec commentaire, une seule par course, moyenne 4/5, avis précédents visibles");

// 20. Plainte.
const form = (reason, description, file = true) => {
  const f = new FormData();
  f.append("reason", reason);
  f.append("description", description);
  if (file) f.append("files", new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: "image/jpeg" }), "photo.jpg");
  return f;
};
assert.equal((await cli("POST", `/mobility/rides/${r2}/complaints`, form("inconnu", "Une description suffisante"), true)).data.error, "complaint_reason_invalid");
assert.equal((await pro("POST", `/mobility/rides/${r2}/complaints`, form("price", "Le client a refusé de payer"), true)).status, 403);
r = await cli("POST", `/mobility/rides/${r2}/complaints`, form("price", "Le chauffeur a demandé 1 000 F de plus que le prix affiché."), true);
assert.equal(r.status, 201, JSON.stringify(r.data));
const ref = r.data.complaint.reference;
const complaintId = r.data.complaint.id;
assert.match(ref, /^PL\d{6}$/);
assert.equal((await cli("POST", `/mobility/rides/${r2}/complaints`, form("price", "Encore une fois la même chose"), true)).data.error, "complaint_already_sent");
r = await cli("GET", "/mobility/complaints");
assert.equal(r.data.complaints[0].reference, ref);
assert.equal(r.data.complaints[0].status, "received");
// Aucune mesure automatique.
assert.equal(sql(`SELECT verification_status || ',' || available FROM couriers WHERE id = '${courierId}'`), "approved,true");
step(`20. plainte ${ref} : motif, description, photo, référence, une seule par course, suivie par le client, pro non suspendu`);

assert.equal((await pro("GET", "/admin/mobility/complaints")).status, 403);
r = await admin("GET", "/admin/mobility/complaints");
assert.ok(r.data.complaints.some((x) => x.reference === ref));
r = await admin("GET", `/admin/mobility/complaints/${complaintId}`);
assert.equal(r.data.complaint.clientName, "Carine Test");
assert.equal(r.data.complaint.proName, "Pascal Test");
assert.equal(r.data.ride.id, r2);
assert.equal(r.data.files.length, 1);
const file = await fetch(`${BASE}/api/v1/admin/mobility/complaint-files/${r.data.files[0].id}`);
assert.equal(file.status, 401, "justificatif privé");
assert.equal((await admin("POST", `/admin/mobility/complaints/${complaintId}`, { status: "in_review", response: "Nous contactons le chauffeur." })).status, 200);
assert.equal((await admin("POST", `/admin/mobility/complaints/${complaintId}`, { status: "resolved", response: "Plainte vérifiée : 1 000 F vous seront rendus.", measures: "Avertissement écrit", warnPro: true })).status, 200);
assert.equal((await admin("POST", `/admin/mobility/complaints/${complaintId}`, { status: "unfounded", response: "Changement" })).data.error, "complaint_closed");
r = await cli("GET", "/mobility/complaints");
assert.equal(r.data.complaints[0].status, "resolved");
assert.equal(r.data.complaints[0].response, "Plainte vérifiée : 1 000 F vous seront rendus.");
assert.equal(sql(`SELECT string_agg(status, ',' ORDER BY created_at) FROM pro_complaint_events WHERE complaint_id = '${complaintId}'`), "received,in_review,resolved");
assert.equal(sql(`SELECT count(*) FROM notifications WHERE user_id = '${proId}' AND type = 'complaint.warning'`), "1");
assert.throws(() => sql(`DELETE FROM pro_complaint_events WHERE complaint_id = '${complaintId}'`));
assert.equal(sql(`SELECT verification_status FROM couriers WHERE id = '${courierId}'`), "approved", "toujours pas de suspension automatique");
assert.ok(Number(sql(`SELECT count(*) FROM audit_logs WHERE action LIKE 'pro_complaint.%'`)) >= 2);
step("20. traitement : examen, décision motivée, mesures, avertissement, historique non modifiable, journal d'audit");

console.log("Évaluations et plaintes : tous les tests passent.");
