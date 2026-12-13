// NOHIVO RIDE lot 3 : « Je suis arrivé », position du chauffeur en temps réel, revenus du jour, de la semaine et du mois.
// Contre une instance lancée (wrangler dev).
// Usage : PSQL_URL=postgres://... node tests/nohivo-ride-mission.mjs http://localhost:8787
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
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const douala = (await client()("GET", "/ref/countries/CM/cities")).data.cities.find((c) => c.slug === "douala");
const akwa = { lat: 4.0511, lng: 9.7008 };
const bonapriso = { lat: 4.0296, lng: 9.6919 };
const drv = client();
const cli = client();
const other = client();
let r;
const email = (n) => `${n}.mi${stamp}@exemple.cm`;
for (const [who, n] of [[drv, "didier"], [cli, "celine"], [other, "oscar"]]) {
  r = await who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: n[0].toUpperCase() + n.slice(1), lastName: "Test", email: email(n), password: "motdepasse1", countryCode: "CM", cityId: douala.id });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}
const drvId = sql(`SELECT id FROM users WHERE email = '${email("didier")}'`);
const cliId = sql(`SELECT id FROM users WHERE email = '${email("celine")}'`);
assert.equal((await drv("PUT", "/mobility/courier", { residenceArea: "Akwa", referralCode: INTERMEDIARY, cityId: douala.id, vehicleType: "moto", vehicleLabel: "Moto", plate: `MI ${stamp % 10000}`, offersFlash: false, offersGo: true })).status, 200);
sql(`UPDATE couriers SET verification_status = 'approved', verified_at = now(), available = true WHERE user_id = '${drvId}'`);
sql(`UPDATE courier_vehicles v SET status = 'approved' FROM couriers co WHERE co.id = v.courier_id AND co.user_id = '${drvId}'`);
const courierId = sql(`SELECT id FROM couriers WHERE user_id = '${drvId}'`);
sql(`INSERT INTO courier_subscriptions (courier_id, plan, price_minor, currency_code, starts_at, ends_at, method) VALUES ('${courierId}', 'driver_car', 0, 'XAF', now(), now() + interval '30 days', 'cash')`);

// Gains avant toute course : zéro partout, 7 jours.
r = await drv("GET", "/mobility/courier/earnings");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.today.rides, 0);
assert.equal(r.data.days.length, 7);
assert.equal(r.data.currencyCode, "XAF");
assert.equal((await other("GET", "/mobility/courier/earnings")).status, 404, "pas de profil chauffeur");
step("revenus : jour, semaine, mois et 7 derniers jours, réservés au chauffeur");

// Commande, acceptation, position partagée au seul client de la course.
const order = () => cli("POST", "/mobility/rides", { service: "go", cityId: douala.id, vehicleType: "moto", pickup: akwa, dropoff: bonapriso, pickupAddress: "Akwa, rue Joss", dropoffAddress: "Bonapriso" });
r = await order();
assert.equal(r.status, 201, JSON.stringify(r.data));
const id = r.data.ride.id;
assert.equal((await drv("POST", `/mobility/rides/${id}/arrived`)).status, 404, "pas encore son trajet");
assert.equal((await drv("POST", `/mobility/rides/${id}/accept`)).status, 200);
r = await cli("GET", `/mobility/rides/${id}`);
const price = r.data.ride.priceMinor;
assert.ok(price > 0);
assert.equal(r.data.ride.courierLocation, null);
assert.equal(r.data.ride.arrivedAt, null);
r = await drv("POST", "/mobility/courier/location", { lat: 4.045, lng: 9.699, accuracy: 12 });
assert.equal(r.status, 200);
assert.equal(r.data.rideId, id);
r = await cli("GET", `/mobility/rides/${id}`);
assert.equal(r.data.ride.courierLocation.lat, 4.045);
assert.equal(r.data.ride.courierLocation.lng, 9.699);
assert.equal(r.data.ride.courierLat, undefined, "pas de colonnes brutes");
assert.equal((await other("GET", `/mobility/rides/${id}`)).status, 404, "un tiers ne voit ni la course ni la position");
r = await drv("POST", "/mobility/courier/location", { lat: 4.046, lng: 9.699 });
assert.equal(r.data.ignored, "too_soon");
r = await drv("POST", "/mobility/courier/location", { lat: 4.046, lng: 9.699, accuracy: 5000 });
assert.equal(r.data.ignored, "inaccurate");
assert.equal((await drv("POST", "/mobility/courier/location", { lat: 120, lng: 9.7 })).status, 422);
assert.equal((await other("POST", "/mobility/courier/location", { lat: 4.04, lng: 9.7 })).status, 404);
step("position du chauffeur : transmise au client de la course seulement, positions imprécises ou trop rapprochées ignorées");

// « Je suis arrivé » : le client est prévenu.
assert.equal((await cli("POST", `/mobility/rides/${id}/arrived`)).status, 403);
assert.equal((await drv("POST", `/mobility/rides/${id}/arrived`)).status, 200);
assert.equal((await drv("POST", `/mobility/rides/${id}/arrived`)).status, 409, "une seule fois");
r = await cli("GET", `/mobility/rides/${id}`);
assert.ok(r.data.ride.arrivedAt);
assert.equal(sql(`SELECT count(*) FROM notifications WHERE user_id = '${cliId}' AND type = 'ride.arrived'`), "1");
step("« Je suis arrivé » : enregistré une fois, client notifié");

// Course démarrée puis terminée : la position n'est plus montrée, les revenus comptent la course.
assert.equal((await drv("POST", `/mobility/rides/${id}/start`)).status, 200);
await pause(3200);
r = await drv("POST", "/mobility/courier/location", { lat: 4.035, lng: 9.695 });
assert.equal(r.data.rideId, id);
r = await cli("GET", `/mobility/rides/${id}`);
assert.equal(r.data.ride.courierLocation.lat, 4.035);
assert.equal((await drv("POST", `/mobility/rides/${id}/arrived`)).status, 409, "plus possible une fois partie");
assert.equal((await drv("POST", `/mobility/rides/${id}/complete`, {})).status, 200);
r = await cli("GET", `/mobility/rides/${id}`);
assert.equal(r.data.ride.courierLocation, null);
r = await drv("GET", "/mobility/courier/earnings");
assert.equal(r.data.today.rides, 1);
assert.equal(r.data.today.earnedMinor, price, "course payée en espèces : le prix entier");
assert.equal(r.data.week.earnedMinor, price);
assert.equal(r.data.month.earnedMinor, price);
assert.ok(r.data.today.distanceM > 0);
assert.equal(r.data.days.at(-1).rides, 1);
step("course terminée : position retirée, revenus du jour, de la semaine et du mois à jour");

// Hors mission : la position sert seulement au chauffeur ; course rendue : arrivée et position effacées.
await pause(3200);
r = await drv("POST", "/mobility/courier/location", { lat: 4.05, lng: 9.7 });
assert.equal(r.data.rideId, null);
assert.equal(sql(`SELECT last_lat FROM couriers WHERE id = '${courierId}'`), "4.05");
r = await order();
const id2 = r.data.ride.id;
assert.equal((await drv("POST", `/mobility/rides/${id2}/accept`)).status, 200);
assert.equal((await drv("POST", `/mobility/rides/${id2}/arrived`)).status, 200);
assert.equal((await drv("POST", `/mobility/rides/${id2}/cancel`, {})).status, 200);
assert.equal(sql(`SELECT status || ' ' || coalesce(arrived_at::text, 'aucune') || ' ' || coalesce(courier_lat::text, 'aucune') FROM rides WHERE id = '${id2}'`), "requested aucune aucune");
assert.equal((await cli("POST", `/mobility/rides/${id2}/cancel`, {})).status, 200);
step("hors mission : position gardée pour le chauffeur ; course rendue : arrivée et position effacées");

console.log("NOHIVO RIDE lot 3 (missions) : tous les tests passent.");
