// Parcours NOHIVO FLASH (livraison) et NOHIVO GO (transport) contre une instance lancée (wrangler dev).
// Usage : PSQL_URL=postgres://... node tests/mobility.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

// Identifiant d'un membre actif, obligatoire à l'inscription (l'administrateur principal créé par npm run admin:create).
const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
// Contact WhatsApp, obligatoire à l'inscription (un numéro différent à chaque compte).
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
const visitor = client();
const cli = client();
const rider = client();
const driver = client();
const admin = client();

const cities = await visitor("GET", "/ref/countries/CM/cities");
const douala = cities.data.cities.find((c) => c.slug === "douala");
assert.ok(douala);

// Akwa et Bonapriso, à Douala.
const akwa = { lat: 4.0511, lng: 9.7008 };
const bonapriso = { lat: 4.0296, lng: 9.6919 };

// Tarifs et estimation
let r = await visitor("GET", "/mobility/tariffs?country=CM");
assert.equal(r.status, 200);
assert.ok(r.data.tariffs.some((t) => t.service === "flash" && t.vehicleType === "moto"));
assert.ok(r.data.tariffs.some((t) => t.service === "go" && t.vehicleType === "car"));
step(`grille Cameroun : ${r.data.tariffs.length} tarifs`);

r = await visitor("POST", "/mobility/estimate", { service: "flash", cityId: douala.id, vehicleType: "moto", pickup: akwa, dropoff: bonapriso });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.ok(r.data.distanceM > 2000 && r.data.distanceM < 5000, String(r.data.distanceM));
assert.equal(r.data.currencyCode, "XAF");
assert.equal(r.data.priceMinor % 50, 0);
assert.ok(r.data.priceMinor >= 1000);
const flashPrice = r.data.priceMinor;
step(`estimation FLASH moto : ${r.data.distanceM} m, ${flashPrice} FCFA`);

r = await visitor("POST", "/mobility/estimate", { service: "go", cityId: douala.id, vehicleType: "van", pickup: akwa, dropoff: bonapriso });
assert.equal(r.status, 422);
assert.equal(r.data.error, "service_not_available");
r = await visitor("POST", "/mobility/estimate", { service: "go", cityId: douala.id, vehicleType: "car", pickup: akwa, dropoff: { lat: 3.848, lng: 11.502 } });
assert.equal(r.data.error, "outside_service_area");
step("véhicule non proposé et trajet hors zone refusés");

// Comptes
for (const [who, first, email] of [[cli, "Awa", `awa.m${stamp}`], [rider, "Rodrigue", `rodrigue${stamp}`], [driver, "Danielle", `danielle${stamp}`], [admin, "Admin", `admin.m${stamp}`]]) {
  r = await who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: first, lastName: "Test", email: `${email}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}
execSync(`psql "${PSQL}" -q -c "UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'admin.m${stamp}@exemple.cm'"`);
execSync(`psql "${PSQL}" -q -c "UPDATE users SET phone = '+2376900${String(stamp).slice(-5)}' WHERE email = 'rodrigue${stamp}@exemple.cm'"`);
r = await admin("POST", "/auth/login", { identifier: `admin.m${stamp}@exemple.cm`, password: "motdepasse1" });
assert.equal(r.status, 200, JSON.stringify(r.data));
// Taux fixé pour le test : 1 EUR = 1,08 USD (le XAF garde sa parité de 655,957 F pour 1 EUR).
r = await admin("PUT", "/admin/finance/exchange-rates/USD", { rate: 1.08 });
assert.equal(r.status, 200, JSON.stringify(r.data));
step("comptes client, livreur, chauffeur et administrateur");

// Commande FLASH
r = await cli("POST", "/mobility/rides", { service: "flash", cityId: douala.id, vehicleType: "moto", pickup: akwa, dropoff: bonapriso, pickupAddress: "Akwa, rue Joss", dropoffAddress: "Bonapriso, rue Tokoto" });
assert.equal(r.status, 422);
assert.equal(r.data.error, "package_description_required");
r = await cli("POST", "/mobility/rides", {
  service: "flash", cityId: douala.id, vehicleType: "moto", pickup: akwa, dropoff: bonapriso,
  pickupAddress: "Akwa, rue Joss, boutique Elegance", dropoffAddress: "Bonapriso, rue Tokoto, immeuble bleu",
  packageDescription: "Enveloppe de documents", recipientName: "Marie Eto", recipientPhone: "+237 699 00 00 00",
});
assert.equal(r.status, 201, JSON.stringify(r.data));
const flashId = r.data.ride.id;
r = await cli("GET", `/mobility/rides/${flashId}`);
assert.equal(r.data.ride.status, "requested");
assert.equal(r.data.ride.priceMinor, flashPrice);
assert.match(r.data.ride.deliveryCode, /^\d{4}$/);
assert.equal(r.data.ride.feeMinor, undefined);
const code = r.data.ride.deliveryCode;
step("commande FLASH avec code de remise");

// Le livreur s'inscrit : rien n'est possible avant la vérification.
r = await rider("GET", "/mobility/courier");
assert.equal(r.data.courier, null);
r = await rider("PUT", "/mobility/courier", { residenceArea: "Akwa", referralCode: INTERMEDIARY, cityId: douala.id, vehicleType: "tricycle", vehicleLabel: "Tricycle", plate: "lt 1", offersFlash: false, offersGo: true });
assert.equal(r.status, 422);
r = await rider("PUT", "/mobility/courier", { residenceArea: "Akwa", referralCode: INTERMEDIARY, cityId: douala.id, vehicleType: "moto", vehicleLabel: "Moto Nanfang rouge", plate: "lt 1234 a", offersFlash: true, offersGo: true });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await rider("GET", "/mobility/courier");
assert.equal(r.data.courier.plate, "LT 1234 A");
assert.equal(r.data.courier.verificationStatus, "draft");
r = await rider("GET", "/mobility/courier/offers");
assert.equal(r.status, 403);
r = await rider("POST", `/mobility/rides/${flashId}/accept`);
assert.equal(r.status, 403);
r = await rider("POST", "/mobility/courier/submit");
assert.equal(r.data.error, "courier_documents_missing");
for (const kind of ["identity", "driving_license", "photo"]) {
  const form = new FormData();
  form.append("kind", kind);
  form.append("file", new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], { type: "application/pdf" }), `${kind}.pdf`);
  r = await rider("POST", "/mobility/courier/documents", form, true);
  assert.equal(r.status, 201, JSON.stringify(r.data));
}
r = await rider("POST", "/mobility/courier/submit");
assert.equal(r.status, 200, JSON.stringify(r.data));
step("inscription livreur, documents, dossier envoyé");

// Vérification par l'équipe
r = await admin("GET", "/admin/mobility/couriers?status=pending");
const pending = r.data.couriers.find((x) => x.plate === "LT 1234 A");
assert.ok(pending);
r = await admin("POST", `/admin/mobility/couriers/${pending.id}/decision`, { decision: "approved" });
assert.equal(r.data.error, "courier_documents_not_approved");
r = await admin("GET", `/admin/mobility/couriers/${pending.id}`);
for (const d of r.data.documents) {
  const f = await fetch(`${BASE}/api/v1/admin/mobility/documents/${d.id}/file`);
  assert.equal(f.status, 401);
  assert.equal((await admin("POST", `/admin/mobility/documents/${d.id}/review`, { status: "approved" })).status, 200);
}
r = await admin("POST", `/admin/mobility/couriers/${pending.id}/decision`, { decision: "approved" });
assert.equal(r.status, 200, JSON.stringify(r.data));
step("documents contrôlés et livreur vérifié");

// Abonnement de 30 jours : sans lui, impossible de passer en ligne.
const sql = (q) => execSync(`psql "${PSQL}" -q -t -A -c "${q}"`).toString().trim();
r = await rider("GET", "/mobility/courier");
let sub = r.data.courier.subscription;
assert.equal(sub.plan, "delivery", "moto qui livre : formule livraison");
assert.equal(sub.required, true);
assert.equal(sub.priceMinor, 15200, "25 USD convertis et arrondis à 100 F");
assert.equal(sub.badge, "red");
assert.equal(sub.active, false);
r = await rider("POST", "/mobility/courier/availability", { available: true });
assert.equal(r.data.error, "subscription_required");
r = await rider("GET", "/mobility/courier/offers");
assert.equal(r.data.error, "subscription_required");
r = await rider("POST", "/mobility/courier/subscription");
assert.equal(r.data.error, "insufficient_funds");
const riderId = sql(`SELECT id FROM users WHERE email = 'rodrigue${stamp}@exemple.cm'`);
// Crédit de test inscrit au grand livre, pour garder chaque solde égal à la somme de ses mouvements.
const walletRow = sql(`INSERT INTO wallets (user_id, currency_code, balance_minor) VALUES ('${riderId}', 'XAF', 18200) RETURNING id`).split("\n")[0];
sql(`INSERT INTO wallet_transactions (wallet_id, kind, amount_minor, balance_after_minor, note) VALUES ('${walletRow}', 'adjustment', 18200, 18200, 'Test')`);
r = await rider("POST", "/mobility/courier/subscription");
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await rider("GET", "/mobility/courier");
sub = r.data.courier.subscription;
assert.equal(sub.active, true);
assert.equal(sub.badge, "green");
assert.equal(sub.walletBalanceMinor, 3000);
const days = (new Date(sub.paidUntil) - Date.now()) / 86_400_000;
assert.ok(days > 29.9 && days <= 30, String(days));
step("abonnement livraison de 25 USD (15 200 F) payé avec le portefeuille, valable 30 jours");

// Hors ligne : pas de course. En ligne : la commande apparaît.
r = await rider("POST", `/mobility/rides/${flashId}/accept`);
assert.equal(r.data.error, "courier_offline");
r = await rider("POST", "/mobility/courier/availability", { available: true });
assert.equal(r.status, 200);
r = await rider("GET", "/mobility/courier/offers");
assert.ok(r.data.offers.some((o) => o.id === flashId));
assert.equal(r.data.offers[0].recipientPhone, undefined);
r = await rider("POST", `/mobility/rides/${flashId}/accept`);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await rider("POST", `/mobility/rides/${flashId}/accept`);
assert.equal(r.status, 409);
step("livreur en ligne, course acceptée une seule fois");

r = await cli("GET", `/mobility/rides/${flashId}`);
assert.equal(r.data.ride.status, "accepted");
assert.equal(r.data.ride.courier.plate, "LT 1234 A");
assert.ok(r.data.ride.courier.phone);
assert.equal(r.data.ride.courier.verified, true);
r = await rider("GET", `/mobility/rides/${flashId}`);
assert.equal(r.data.ride.deliveryCode, undefined);
assert.equal(r.data.ride.client.firstName, "Awa");
r = await cli("POST", `/mobility/rides/${flashId}/start`);
assert.equal(r.status, 403);
step("coordonnées partagées après acceptation, code caché au livreur");

r = await rider("POST", `/mobility/rides/${flashId}/start`);
assert.equal(r.status, 200);
r = await cli("POST", `/mobility/rides/${flashId}/cancel`, {});
assert.equal(r.status, 409);
r = await rider("POST", `/mobility/rides/${flashId}/complete`, { code: "0000" === code ? "1111" : "0000" });
assert.equal(r.data.error, "delivery_code_invalid");
r = await rider("POST", `/mobility/rides/${flashId}/complete`, { code });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await rider("GET", "/mobility/courier");
assert.equal(r.data.courier.stats.completed, 1);
assert.equal(r.data.courier.stats.feesDueMinor, 0);
step("livraison remise avec le code, aucune part prélevée sur la course");

r = await cli("POST", `/mobility/rides/${flashId}/rate`, { rating: 5, comment: "Rapide et soigneux" });
assert.equal(r.status, 200);
r = await cli("POST", `/mobility/rides/${flashId}/rate`, { rating: 1 });
assert.equal(r.status, 409);
r = await admin("GET", `/admin/mobility/couriers?status=approved`);
assert.equal(r.data.couriers.find((x) => x.id === pending.id).ratingAvg, 5);
step("note du client enregistrée une seule fois");

// Commande GO, annulation, puis course rendue par le chauffeur.
r = await cli("POST", "/mobility/rides", { service: "go", cityId: douala.id, vehicleType: "moto", pickup: akwa, dropoff: bonapriso, pickupAddress: "Akwa", dropoffAddress: "Bonapriso", passengers: 2 });
assert.equal(r.data.error, "too_many_passengers");
r = await cli("POST", "/mobility/rides", { service: "go", cityId: douala.id, vehicleType: "moto", pickup: akwa, dropoff: bonapriso, pickupAddress: "Akwa, carrefour", dropoffAddress: "Bonapriso, rond-point" });
assert.equal(r.status, 201, JSON.stringify(r.data));
const goId = r.data.ride.id;
r = await cli("GET", `/mobility/rides/${goId}`);
assert.equal(r.data.ride.deliveryCode, null);
r = await rider("POST", `/mobility/rides/${goId}/accept`);
assert.equal(r.status, 200);
r = await rider("POST", `/mobility/rides/${goId}/cancel`, {});
assert.equal(r.status, 200);
r = await cli("GET", `/mobility/rides/${goId}`);
assert.equal(r.data.ride.status, "requested");
assert.equal(r.data.ride.courier, undefined);
r = await cli("POST", `/mobility/rides/${goId}/cancel`, { reason: "Plus besoin" });
assert.equal(r.status, 200);
r = await rider("POST", `/mobility/rides/${goId}/accept`);
assert.equal(r.status, 409);
step("course GO rendue par le chauffeur puis annulée par le client");

// Un inconnu ne voit pas les courses des autres.
r = await driver("GET", `/mobility/rides/${flashId}`);
assert.equal(r.status, 404);
r = await driver("GET", "/admin/mobility/rides");
assert.equal(r.status, 403);
step("accès refusé aux tiers");

// Administration : aucune part à encaisser, abonnement en espèces, grille des abonnements.
r = await admin("GET", "/admin/mobility/rides?status=fee_due");
assert.ok(!r.data.rides.some((x) => x.id === flashId));
// Renouvellement anticipé : la nouvelle période part de la fin de la précédente (aucun jour perdu), une seule d'avance.
r = await admin("POST", `/admin/mobility/couriers/${pending.id}/subscription`, { note: "Reçu 000" });
assert.equal(r.status, 201, JSON.stringify(r.data));
const ahead = (new Date(r.data.subscription.endsAt) - Date.now()) / 86_400_000;
assert.ok(ahead > 59.9 && ahead <= 60, String(ahead));
r = await admin("POST", `/admin/mobility/couriers/${pending.id}/subscription`, { note: "Reçu 001" });
assert.equal(r.data.error, "subscription_already_paid");
// Fin de période : le livreur repasse hors ligne et ne voit plus les courses.
sql(`UPDATE courier_subscriptions SET starts_at = now() - interval '31 days', ends_at = now() - interval '1 minute' WHERE courier_id = '${pending.id}'`);
r = await rider("GET", "/mobility/courier");
assert.equal(r.data.courier.subscription.active, false);
assert.equal(r.data.courier.available, false);
r = await rider("POST", "/mobility/courier/availability", { available: true });
assert.equal(r.data.error, "subscription_required");
r = await admin("POST", `/admin/mobility/couriers/${pending.id}/subscription`, { note: "Reçu 001" });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await admin("GET", `/admin/mobility/couriers/${pending.id}`);
assert.equal(r.data.subscription.active, true);
assert.equal(r.data.subscriptions[0].method, "cash");
assert.equal(r.data.subscriptions[0].note, "Reçu 001");
r = await rider("POST", "/mobility/courier/availability", { available: true });
assert.equal(r.status, 200);
r = await admin("GET", "/admin/mobility/subscriptions?country=CM");
assert.deepEqual(Object.fromEntries(r.data.prices.map((p) => [p.plan, p.priceMinor])), { driver_car: 15200, driver_moto: 9200, delivery: 15200 });
assert.ok(r.data.totals[0].totalMinor >= 15200 * 3);
assert.ok(r.data.recent.some((x) => x.method === "cash"));
r = await driver("PUT", "/admin/mobility/subscriptions/prices", { countryCode: "CM", plan: "delivery", priceMinor: 3000 });
assert.equal(r.status, 403);
r = await admin("PUT", "/admin/mobility/subscriptions/prices", { countryCode: "GA", plan: "delivery", priceMinor: 3000 });
assert.equal(r.status, 200);
r = await admin("GET", "/admin/mobility/subscriptions?country=GA");
assert.equal(r.data.prices.find((p) => p.plan === "delivery").priceMinor, 3000);
assert.equal(r.data.prices.find((p) => p.plan === "delivery").source, "country");
r = await admin("PUT", "/admin/mobility/subscriptions/prices", { countryCode: "GA", plan: "delivery", priceMinor: null });
r = await admin("GET", "/admin/mobility/subscriptions?country=GA");
assert.equal(r.data.prices.find((p) => p.plan === "delivery").source, "base");
assert.equal(r.data.fixed.length, 0);
step("fin de période, paiement en espèces enregistré par l'équipe, grille par pays");

// Lancement : une ville non lancée ou un pays non lancé ne prend pas de commande.
r = await admin("GET", "/admin/countries/CM/cities");
assert.equal(r.data.cities.find((c) => c.id === douala.id).launched, true);
assert.equal((await admin("PATCH", `/admin/cities/${douala.id}`, { launched: false })).status, 200);
r = await visitor("POST", "/mobility/estimate", { service: "flash", cityId: douala.id, vehicleType: "moto", pickup: akwa, dropoff: bonapriso });
assert.equal(r.data.error, "city_not_launched");
r = await visitor("GET", "/ref/countries/CM/cities");
assert.equal(r.data.cities.find((c) => c.id === douala.id).launched, false);
assert.equal((await admin("PATCH", `/admin/cities/${douala.id}`, { launched: true })).status, 200);
r = await visitor("POST", "/mobility/estimate", { service: "flash", cityId: douala.id, vehicleType: "moto", pickup: akwa, dropoff: bonapriso });
assert.equal(r.status, 200);
const libreville = (await visitor("GET", "/ref/countries/GA/cities")).data.cities[0];
assert.equal(libreville.launched, false);
r = await visitor("POST", "/mobility/estimate", { service: "flash", cityId: libreville.id, vehicleType: "moto", pickup: libreville, dropoff: { lat: libreville.lat + 0.02, lng: libreville.lng } });
assert.equal(r.data.error, "city_not_launched");
r = await driver("PATCH", "/admin/countries/GA", { launched: true });
assert.equal(r.status, 403);
step("ville et pays non lancés : commandes refusées");

r = await admin("POST", "/admin/mobility/tariffs", { countryCode: "CM", cityId: douala.id, service: "flash", vehicleType: "moto", baseMinor: 600, perKmMinor: 100, minMinor: 1500, feeBp: 1200 });
assert.equal(r.status, 201, JSON.stringify(r.data));
const tariffId = r.data.tariff.id;
r = await visitor("POST", "/mobility/estimate", { service: "flash", cityId: douala.id, vehicleType: "moto", pickup: akwa, dropoff: bonapriso });
assert.equal(r.data.priceMinor, 1500);
assert.equal((await admin("PATCH", `/admin/mobility/tariffs/${tariffId}`, { active: false })).status, 200);
r = await visitor("POST", "/mobility/estimate", { service: "flash", cityId: douala.id, vehicleType: "moto", pickup: akwa, dropoff: bonapriso });
assert.equal(r.data.priceMinor, flashPrice);
step("tarif propre à Douala appliqué puis retiré");

// Un nouveau véhicule est contrôlé à part : le compte reste vérifié et le véhicule en service ne change pas.
r = await rider("POST", "/mobility/courier/vehicles", { category: "car", brand: "Toyota", model: "Yaris", color: "grise", plate: "LT 9999 B" });
assert.equal(r.status, 201, JSON.stringify(r.data));
const yaris = r.data.vehicle.id;
r = await rider("POST", `/mobility/courier/vehicles/${yaris}/use`);
assert.equal(r.data.error, "vehicle_not_approved");
r = await rider("GET", "/mobility/courier");
assert.equal(r.data.courier.verificationStatus, "approved");
assert.equal(r.data.courier.plate, "LT 1234 A");
assert.equal(r.data.courier.vehicles.find((v) => v.id === yaris).status, "draft");
step("nouveau véhicule : contrôlé à part, le véhicule validé reste en service");

console.log("NOHIVO FLASH et NOHIVO GO : tous les tests passent.");
