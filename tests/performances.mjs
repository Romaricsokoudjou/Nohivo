// Performances des professionnels : passagers transportés (distincts du nombre de courses), courses confirmées seulement,
// objectif journalier de 10 passagers, classements du jour, de la semaine et du mois, programmes de récompenses
// (conditions et montants réglables), versement depuis le portefeuille NOHIVO, tableau de bord du modèle.
// Usage : PSQL_URL=postgres://... node tests/performances.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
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
const sql = (q) => execSync(`psql "${PSQL}" -q -t -A -c "${q}"`, { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();

// Base propre pour ce test : les courses des autres suites ne faussent pas le classement du Cameroun.
const douala = (await client()("GET", "/ref/countries/CM/cities")).data.cities.find((c) => c.slug === "douala");
const akwa = { lat: 4.0511, lng: 9.7008 };
const bonapriso = { lat: 4.0296, lng: 9.6919 };
const admin = client();
const anne = client(); // chauffeuse voiture
const bruno = client(); // moto, transport et livraison
const cli = client();
let r;
const email = (n) => `${n}.pf${stamp}@exemple.cm`;
for (const [who, n] of [[admin, "admin"], [anne, "anne"], [bruno, "bruno"], [cli, "celine"]]) {
  r = await who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: n[0].toUpperCase() + n.slice(1), lastName: "Test", email: email(n), password: "motdepasse1", countryCode: "CM", cityId: douala.id });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}
sql(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = '${email("admin")}'`);
assert.equal((await admin("POST", "/auth/login", { identifier: email("admin"), password: "motdepasse1" })).status, 200);
async function driver(who, n, vehicle, flash) {
  assert.equal((await who("PUT", "/mobility/courier", { residenceArea: "Akwa", referralCode: INTERMEDIARY, cityId: douala.id, vehicleType: vehicle, vehicleLabel: vehicle, plate: `PF ${n} ${stamp % 1000}`, offersFlash: flash, offersGo: true })).status, 200);
  const userId = sql(`SELECT id FROM users WHERE email = '${email(n)}'`);
  sql(`UPDATE couriers SET verification_status = 'approved', verified_at = now(), available = true WHERE user_id = '${userId}'`);
  sql(`UPDATE courier_vehicles v SET status = 'approved' FROM couriers co WHERE co.id = v.courier_id AND co.verification_status = 'approved' AND v.status IN ('draft', 'pending')`); // NOHIVO RIDE : le véhicule en service est validé avec le compte.
  const id = sql(`SELECT id FROM couriers WHERE user_id = '${userId}'`);
  sql(`INSERT INTO courier_subscriptions (courier_id, plan, price_minor, currency_code, starts_at, ends_at, method) VALUES ('${id}', 'driver_car', 0, 'XAF', now(), now() + interval '30 days', 'cash')`);
  return { id, userId };
}
const A = await driver(anne, "anne", "car", false);
const B = await driver(bruno, "bruno", "moto", true);
const cliId = sql(`SELECT id FROM users WHERE email = '${email("celine")}'`);
// Les courses déjà terminées par d'autres tests ne comptent pas ici : on les sort de la période.
sql(`UPDATE rides SET completed_at = completed_at - interval '400 days' WHERE status = 'completed' AND courier_id NOT IN ('${A.id}', '${B.id}')`);

async function ride(who, vehicle, { passengers, service = "go", payment = "cash", confirm = true } = {}) {
  const body = { service, cityId: douala.id, vehicleType: vehicle, pickup: akwa, dropoff: bonapriso, pickupAddress: "Akwa", dropoffAddress: "Bonapriso", paymentMethod: payment };
  if (service === "go" && passengers) body.passengers = passengers;
  if (service === "flash") Object.assign(body, { packageDescription: "Colis", recipientName: "Marie", recipientPhone: "+237699000000" });
  r = await cli("POST", "/mobility/rides", body);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const id = r.data.ride.id;
  assert.equal((await who("POST", `/mobility/rides/${id}/accept`)).status, 200);
  assert.equal((await who("POST", `/mobility/rides/${id}/start`)).status, 200);
  const code = sql(`SELECT coalesce(delivery_code, '') FROM rides WHERE id = '${id}'`);
  assert.equal((await who("POST", `/mobility/rides/${id}/complete`, { code: code || undefined })).status, 200);
  if (payment === "wallet" && confirm) assert.equal((await cli("POST", `/mobility/rides/${id}/confirm-payment`)).status, 200);
  return id;
}

// Anne : 4 courses en espèces, 3 + 3 + 2 + 2 = 10 passagers. Bruno : 2 courses d'un passager et 1 livraison.
for (const n of [3, 3, 2, 2]) await ride(anne, "car", { passengers: n });
await ride(bruno, "moto", {});
await ride(bruno, "moto", {});
await ride(bruno, "moto", { service: "flash" });
// Course par portefeuille de 4 passagers, pas encore confirmée : elle ne compte pas.
const w = sql(`INSERT INTO wallets (user_id, currency_code, balance_minor) VALUES ('${cliId}', 'XAF', 20000) RETURNING id`).split("\n")[0];
sql(`INSERT INTO wallet_transactions (wallet_id, kind, amount_minor, balance_before_minor, balance_after_minor, note) VALUES ('${w}', 'adjustment', 20000, 0, 20000, 'Test')`);
const pending = await ride(anne, "car", { passengers: 4, payment: "wallet", confirm: false });

r = await anne("GET", "/me/performance");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.goal, 10);
assert.equal(r.data.today.passengers, 10, "la course non confirmée ne compte pas");
assert.equal(r.data.today.rides, 4);
assert.equal(r.data.today.rank, 1);
r = await bruno("GET", "/me/performance");
assert.equal(r.data.today.passengers, 2, "la livraison ne compte pas comme passager");
assert.equal(r.data.today.rides, 3);
assert.equal(r.data.today.rank, 2);
step("compteurs du jour : 10 passagers en 4 courses (objectif atteint), 2 passagers en 3 courses ; non confirmé exclu");

assert.equal((await cli("POST", `/mobility/rides/${pending}/confirm-payment`)).status, 200);
r = await admin("GET", "/admin/performance/rankings?country=CM&period=day");
const a = r.data.ranking.find((x) => x.courierId === A.id);
const b = r.data.ranking.find((x) => x.courierId === B.id);
assert.equal(a.passengers, 14);
assert.equal(a.qualifyingDays, 1);
assert.equal(a.rank, 1);
assert.equal(b.qualifyingDays, 0);
assert.equal(b.deliveries, 1);
for (const period of ["week", "month"]) {
  r = await admin("GET", `/admin/performance/rankings?country=CM&period=${period}`);
  assert.equal(r.data.ranking[0].courierId, A.id, period);
}
assert.equal((await anne("GET", "/admin/performance/rankings?country=CM")).status, 403);
step("21. classements jour, semaine et mois : paiement confirmé compté (14 passagers), Anne première");

// Programme de récompenses : conditions et montant fixés par l'administration.
r = await admin("POST", "/admin/performance/programs", { name: `Meilleurs chauffeurs ${stamp}`, countryCode: "CM", criteria: { minQualifyingDays: 1, maxConfirmedComplaints: 0 }, winners: 1, rewardLabel: "Prime du mois", rewardMinor: 5000, currencyCode: "XAF" });
assert.equal(r.status, 201, JSON.stringify(r.data));
const programId = r.data.program.id;
const month = new Date().toISOString().slice(0, 7);
r = await admin("POST", `/admin/performance/programs/${programId}/awards`, { month, courierIds: [A.id] });
assert.equal(r.data.error, "period_not_over", "pas de récompense avant la fin du mois");
// Les courses passent au mois précédent pour la désignation.
sql(`UPDATE rides SET completed_at = date_trunc('month', now()) - interval '10 days' WHERE courier_id IN ('${A.id}', '${B.id}') AND status = 'completed'`);
const prev = sql(`SELECT to_char(date_trunc('month', now()) - interval '10 days', 'YYYY-MM')`);
r = await admin("GET", `/admin/performance/programs/${programId}/candidates?month=${prev}`);
const ca = r.data.candidates.find((x) => x.courierId === A.id);
const cb = r.data.candidates.find((x) => x.courierId === B.id);
assert.equal(ca.eligible, true);
assert.equal(cb.eligible, false);
assert.deepEqual(cb.failed, ["minQualifyingDays"]);
assert.equal((await admin("POST", `/admin/performance/programs/${programId}/awards`, { month: prev, courierIds: [B.id] })).data.error, "courier_not_eligible");
// Versement depuis le portefeuille NOHIVO : refusé tant qu'il n'est pas assez approvisionné.
const pw = sql(`SELECT balance_minor FROM wallets WHERE owner = 'platform' AND currency_code = 'XAF'`);
if (Number(pw) < 5000) {
  assert.equal((await admin("POST", `/admin/performance/programs/${programId}/awards`, { month: prev, courierIds: [A.id], pay: true })).data.error, "insufficient_funds");
  const pid = sql(`SELECT id FROM wallets WHERE owner = 'platform' AND currency_code = 'XAF'`);
  sql(`UPDATE wallets SET balance_minor = balance_minor + 5000 WHERE id = '${pid}'`);
  sql(`INSERT INTO wallet_transactions (wallet_id, kind, amount_minor, balance_before_minor, balance_after_minor, note) VALUES ('${pid}', 'adjustment', 5000, ${pw}, ${Number(pw) + 5000}, 'Test')`);
}
const annBefore = Number(sql(`SELECT coalesce((SELECT balance_minor FROM wallets WHERE user_id = '${A.userId}' AND currency_code = 'XAF'), 0)`));
r = await admin("POST", `/admin/performance/programs/${programId}/awards`, { month: prev, courierIds: [A.id], pay: true, note: "Bravo" });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(Number(sql(`SELECT balance_minor FROM wallets WHERE user_id = '${A.userId}' AND currency_code = 'XAF'`)) - annBefore, 5000);
assert.equal((await admin("POST", `/admin/performance/programs/${programId}/awards`, { month: prev, courierIds: [A.id] })).data.error, "already_awarded");
r = await anne("GET", "/me/performance");
assert.equal(r.data.awards[0].rank, 1);
assert.ok(Number(sql(`SELECT count(*) FROM audit_logs WHERE action IN ('reward_program.created', 'reward_awards.created')`)) >= 2);
step("récompense mensuelle : conditions vérifiées, une seule par mois, 5 000 F versés depuis NOHIVO, tracée");

// Tableau de bord du modèle.
r = await admin("GET", "/admin/performance/overview?country=CM");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.ok(r.data.subscriptions.carActive >= 1 && r.data.subscriptions.deliveryActive >= 1);
assert.ok(r.data.pros.some((p) => p.id === A.id && p.active === true && p.rides >= 5));
assert.ok(Array.isArray(r.data.money) && Array.isArray(r.data.cash) && Array.isArray(r.data.withdrawals));
step("tableau de bord : abonnements, paiements électroniques et espèces, retraits, liste des professionnels");

console.log("Performances et récompenses : tous les tests passent.");
