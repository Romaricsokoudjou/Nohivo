// Abonnements des professionnels : voiture 25 USD, moto 15 USD, livraison 25 USD pour 30 jours, convertis au taux réglé ;
// rappels 48 h et 24 h avant l'échéance, blocage à la seconde de l'expiration (badge rouge, plus de commandes),
// réactivation au renouvellement, taux et rappels réglables par l'administration (journal d'audit).
// Usage : PSQL_URL=postgres://... node tests/abonnements.mjs http://localhost:8787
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
const sql = (q) => execSync(`psql "${PSQL}" -q -t -A -c "${q}"`).toString().trim();
// Déclenche la tâche planifiée (toutes les 10 minutes en production) par l'API locale de wrangler dev.
const cron = async () => {
  const res = await fetch(`${BASE}/cdn-cgi/local/explorer/api/local/scheduled?worker=nohivo`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cron: "*/10 * * * *" }),
  });
  const out = await res.json();
  assert.equal(out.result?.outcome, "ok", JSON.stringify(out));
  await new Promise((r) => setTimeout(r, 1500));
};

const douala = (await client()("GET", "/ref/countries/CM/cities")).data.cities.find((c) => c.slug === "douala");
const akwa = { lat: 4.0511, lng: 9.7008 };
const bonapriso = { lat: 4.0296, lng: 9.6919 };

const admin = client();
const cli = client();
const car = client();
const moto = client();
const deliv = client();
let r;
const emails = {};
for (const [who, first] of [[admin, "Admin"], [cli, "Clara"], [car, "Carl"], [moto, "Moise"], [deliv, "Leila"]]) {
  emails[first] = `${first.toLowerCase()}.ab${stamp}@exemple.cm`;
  r = await who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: first, lastName: "Test", email: emails[first], password: "motdepasse1", countryCode: "CM", cityId: douala.id });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}
sql(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = '${emails.Admin}'`);
r = await admin("POST", "/auth/login", { identifier: emails.Admin, password: "motdepasse1" });
assert.equal(r.status, 200);

// Taux réglé par l'administration : 1 EUR = 1,08 USD ; le FCFA garde sa parité (655,957 F pour 1 EUR).
r = await car("PUT", "/admin/finance/exchange-rates/USD", { rate: 1.08 });
assert.equal(r.status, 403);
r = await admin("PUT", "/admin/finance/exchange-rates/USD", { rate: 1.08 });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(sql(`SELECT manual FROM exchange_rates WHERE base = 'EUR' AND quote = 'USD'`), "t");
assert.ok(Number(sql(`SELECT count(*) FROM audit_logs WHERE action = 'finance.exchange_rate_updated' AND entity_id = 'USD'`)) >= 1);
r = await admin("GET", "/admin/mobility/subscriptions?country=CM");
const base = Object.fromEntries(r.data.base.map((b) => [b.plan, `${b.priceMinor} ${b.currencyCode} ${b.durationDays}j`]));
assert.deepEqual(base, { driver_car: "2500 USD 30j", driver_moto: "1500 USD 30j", delivery: "2500 USD 30j" });
const prices = Object.fromEntries(r.data.prices.map((p) => [p.plan, p.priceMinor]));
// 25 USD = 25 / 1,08 x 655,957 = 15 184 F, arrondi à 15 200 F ; 15 USD = 9 110 F, arrondi à 9 200 F.
assert.deepEqual(prices, { driver_car: 15200, driver_moto: 9200, delivery: 15200 });
step("prix de base en USD, convertis en FCFA au taux fixé par l'administration (journal d'audit)");

// Trois professionnels vérifiés : voiture (GO), moto (GO), livraison (FLASH).
async function partner(who, vehicle, plate, services) {
  r = await who("PUT", "/mobility/courier", { residenceArea: "Akwa", referralCode: INTERMEDIARY, cityId: douala.id, vehicleType: vehicle, vehicleLabel: `${vehicle} test`, plate, ...services });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  for (const kind of ["identity", "driving_license", "photo"]) {
    const form = new FormData();
    form.append("kind", kind);
    form.append("file", new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], { type: "application/pdf" }), `${kind}.pdf`);
    assert.equal((await who("POST", "/mobility/courier/documents", form, true)).status, 201);
  }
  assert.equal((await who("POST", "/mobility/courier/submit")).status, 200);
  const id = sql(`SELECT id FROM couriers WHERE plate = '${plate}'`);
  r = await admin("GET", `/admin/mobility/couriers/${id}`);
  for (const d of r.data.documents) await admin("POST", `/admin/mobility/documents/${d.id}/review`, { status: "approved" });
  assert.equal((await admin("POST", `/admin/mobility/couriers/${id}/decision`, { decision: "approved" })).status, 200);
  const userId = sql(`SELECT user_id FROM couriers WHERE id = '${id}'`);
  return { id, userId };
}
const pCar = await partner(car, "car", `AB ${stamp % 10000} C`, { offersGo: true, offersFlash: false });
const pMoto = await partner(moto, "moto", `AB ${stamp % 10000} M`, { offersGo: true, offersFlash: false });
const pDel = await partner(deliv, "moto", `AB ${stamp % 10000} L`, { offersGo: false, offersFlash: true });

// Crédit de test inscrit au grand livre (chaque solde reste égal à la somme de ses mouvements).
function credit(userId, amount) {
  const w = sql(`INSERT INTO wallets (user_id, currency_code, balance_minor) VALUES ('${userId}', 'XAF', ${amount})
    ON CONFLICT (user_id, currency_code) DO UPDATE SET balance_minor = wallets.balance_minor + ${amount} RETURNING id`).split("\n")[0];
  const after = sql(`SELECT balance_minor FROM wallets WHERE id = '${w}'`);
  sql(`INSERT INTO wallet_transactions (wallet_id, kind, amount_minor, balance_before_minor, balance_after_minor, note) VALUES ('${w}', 'adjustment', ${amount}, ${Number(after) - amount}, ${after}, 'Test')`);
}

for (const [who, p, plan, price, label] of [[car, pCar, "driver_car", 15200, "voiture 25 USD"], [moto, pMoto, "driver_moto", 9200, "moto 15 USD"], [deliv, pDel, "delivery", 15200, "livraison 25 USD"]]) {
  r = await who("GET", "/mobility/courier");
  let sub = r.data.courier.subscription;
  assert.equal(sub.plan, plan);
  assert.equal(sub.priceMinor, price);
  assert.equal(sub.currencyCode, "XAF");
  assert.equal(sub.badge, "red");
  assert.equal(sub.status, "inactive");
  credit(p.userId, price);
  const before = Date.now();
  r = await who("POST", "/mobility/courier/subscription");
  assert.equal(r.status, 201, JSON.stringify(r.data));
  // La période commence à la minute du paiement et dure exactement 30 jours.
  const start = new Date(r.data.subscription.startsAt).getTime();
  const end = new Date(r.data.subscription.endsAt).getTime();
  assert.ok(Math.abs(start - before) < 5000, "début = moment du paiement");
  assert.equal(end - start, 30 * 86_400_000);
  r = await who("GET", "/mobility/courier");
  sub = r.data.courier.subscription;
  assert.equal(sub.badge, "green");
  assert.equal(sub.status, "active");
  assert.equal(sub.walletBalanceMinor, 0);
  assert.equal(sql(`SELECT base_price_minor || ' ' || base_currency FROM courier_subscriptions WHERE courier_id = '${p.id}'`), plan === "driver_moto" ? "1500 USD" : "2500 USD");
  step(`abonnement ${label} activé (${price} F), badge vert, 30 jours à la minute près`);
}

// Rappels : 48 h puis 24 h avant l'échéance, puis à l'expiration ; un seul de chaque.
const notes = (userId, type) => Number(sql(`SELECT count(*) FROM notifications WHERE user_id = '${userId}' AND type = '${type}'`));
sql(`UPDATE courier_subscriptions SET ends_at = now() + interval '47 hours' WHERE courier_id = '${pCar.id}'`);
await cron();
assert.equal(notes(pCar.userId, "courier.subscription_reminder"), 1);
assert.equal(sql(`SELECT kind FROM subscription_notices WHERE courier_id = '${pCar.id}'`), "h48");
await cron();
assert.equal(notes(pCar.userId, "courier.subscription_reminder"), 1, "pas de doublon");
sql(`UPDATE courier_subscriptions SET ends_at = now() + interval '47 hours' - interval '24 hours' WHERE courier_id = '${pCar.id}'`);
await cron();
assert.equal(notes(pCar.userId, "courier.subscription_reminder"), 2);
assert.equal(notes(pMoto.userId, "courier.subscription_reminder"), 0, "les autres ne sont pas dérangés");
step("rappels 48 h puis 24 h avant l'échéance, un seul par échéance");

// Expiration à la seconde : plus aucune commande, badge rouge, statut inactif.
assert.equal((await car("POST", "/mobility/courier/availability", { available: true })).status, 200);
sql(`UPDATE courier_subscriptions SET ends_at = now() + interval '3 seconds' WHERE courier_id = '${pCar.id}'`);
assert.equal((await car("GET", "/mobility/courier/offers")).status, 200);
await new Promise((res) => setTimeout(res, 3500));
r = await car("GET", "/mobility/courier/offers");
assert.equal(r.data.error, "subscription_required");
r = await cli("POST", "/mobility/rides", { service: "go", cityId: douala.id, vehicleType: "car", pickup: akwa, dropoff: bonapriso, pickupAddress: "Akwa", dropoffAddress: "Bonapriso" });
assert.equal(r.status, 201);
const rideId = r.data.ride.id;
assert.equal(notes(pCar.userId, "ride.offer"), 0, "aucune commande proposée");
r = await car("POST", `/mobility/rides/${rideId}/accept`);
assert.equal(r.status, 409);
r = await car("GET", "/mobility/courier");
assert.equal(r.data.courier.subscription.badge, "red");
assert.equal(r.data.courier.subscription.status, "inactive");
assert.equal(r.data.courier.available, false);
assert.equal(r.data.courier.verificationStatus, "approved", "compte et dossier conservés");
r = await admin("GET", "/admin/mobility/couriers?status=approved");
assert.equal(r.data.couriers.find((x) => x.id === pCar.id).canWork, false);
await cron();
assert.equal(notes(pCar.userId, "courier.subscription_expired"), 1);
await cron();
assert.equal(notes(pCar.userId, "courier.subscription_expired"), 1);
// Le portefeuille reste accessible.
assert.equal((await car("GET", "/me/wallet")).status, 200);
step("expiration à la seconde : plus de commande, badge rouge, inactif, notifié une fois, compte et portefeuille gardés");

// Renouvellement manuel après paiement : actif, vert, commandes de nouveau.
credit(pCar.userId, 15200);
r = await car("POST", "/mobility/courier/subscription");
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await car("GET", "/mobility/courier");
assert.equal(r.data.courier.subscription.badge, "green");
assert.equal((await car("POST", "/mobility/courier/availability", { available: true })).status, 200);
r = await car("GET", "/mobility/courier/offers");
assert.ok(r.data.offers.some((o) => o.id === rideId));
step("renouvellement : badge vert, commandes de nouveau visibles");

// Renouvellement anticipé : la période suivante commence à la fin de l'actuelle (aucun jour perdu).
credit(pMoto.userId, 9200);
const endBefore = sql(`SELECT max(ends_at) FROM courier_subscriptions WHERE courier_id = '${pMoto.id}'`);
r = await moto("POST", "/mobility/courier/subscription");
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(new Date(r.data.subscription.startsAt).getTime(), new Date(endBefore.replace(" ", "T").replace(/\+00$/, "Z")).getTime());
credit(pMoto.userId, 9200);
r = await moto("POST", "/mobility/courier/subscription");
assert.equal(r.data.error, "subscription_already_paid");
step("renouvellement anticipé prolongé depuis l'échéance, une seule période d'avance");

// Réglages : rappels et prix de base modifiables sans code, avec journal d'audit.
r = await admin("PUT", "/admin/finance/settings/subscription_reminder_hours", { value: [72, 24] });
assert.equal(r.status, 200);
r = await admin("GET", "/admin/finance/settings");
assert.deepEqual(r.data.settings.subscription_reminder_hours.value, [72, 24]);
r = await admin("PUT", "/admin/mobility/subscriptions/base-prices", { plan: "driver_moto", priceMinor: 2000, currencyCode: "USD", durationDays: 30 });
assert.equal(r.status, 200);
r = await moto("GET", "/mobility/courier");
assert.equal(r.data.courier.subscription.priceMinor, 12200);
r = await admin("PUT", "/admin/mobility/subscriptions/base-prices", { plan: "driver_moto", priceMinor: 1500, currencyCode: "USD", durationDays: 30 });
r = await admin("PUT", "/admin/finance/settings/subscription_reminder_hours", { value: [48, 24] });
assert.ok(Number(sql(`SELECT count(*) FROM audit_logs WHERE action IN ('plan_base_price.updated', 'finance.setting_updated')`)) >= 4);
r = await admin("GET", "/admin/mobility/subscriptions?country=CM");
const p = Object.fromEntries(r.data.partners.map((x) => [x.plan, x]));
assert.ok(p.driver_car.active >= 1 && p.driver_moto.active >= 1 && p.delivery.active >= 1);
assert.ok(r.data.recent.some((x) => x.renewal));
step("rappels et prix réglables sans code, tableau des abonnements par formule");

console.log("Abonnements des professionnels : tous les tests passent.");
