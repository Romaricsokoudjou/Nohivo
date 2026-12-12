// NOHIVO GO : course à la durée (prix par heure), destination facultative, commande pour un proche.
// Usage : PSQL_URL=postgres://... node tests/go-duree.mjs http://localhost:8787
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
const cli = client();
const admin = client();

const { data: { cities } } = await cli("GET", "/ref/countries/CM/cities");
const douala = cities.find((c) => c.slug === "douala");
const akwa = { lat: 4.0511, lng: 9.7008 };
const bonapriso = { lat: 4.0296, lng: 9.6919 };
const base = { service: "go", cityId: douala.id, vehicleType: "car", pickup: akwa };

for (const [who, first, email] of [[cli, "Awa", `awa.d${stamp}`], [admin, "Admin", `admin.d${stamp}`]]) {
  const r = await who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: first, lastName: "Test", email: `${email}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}
execSync(`psql "${PSQL}" -q -c "UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'admin.d${stamp}@exemple.cm'"`);
let r = await admin("POST", "/auth/login", { identifier: `admin.d${stamp}@exemple.cm`, password: "motdepasse1" });
assert.equal(r.status, 200);

// Tarif national GO voiture sans prix par heure : course à la durée refusée.
r = await admin("GET", "/admin/mobility/tariffs?country=CM");
const car = r.data.tariffs.find((t) => t.service === "go" && t.vehicleType === "car" && !t.cityId && t.active);
const flashMoto = r.data.tariffs.find((t) => t.service === "flash" && t.vehicleType === "moto" && t.active);
assert.ok(car && flashMoto);
await admin("PATCH", `/admin/mobility/tariffs/${car.id}`, { perHourMinor: null });
r = await cli("POST", "/mobility/estimate", { ...base, billing: "duration", hours: 2 });
assert.equal(r.data.error, "duration_not_available", JSON.stringify(r.data));
step("sans prix par heure : à la durée non proposé");

// L'équipe fixe 2 000 F de l'heure (GO seulement).
r = await admin("PATCH", `/admin/mobility/tariffs/${car.id}`, { perHourMinor: 2000 });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await admin("PATCH", `/admin/mobility/tariffs/${flashMoto.id}`, { perHourMinor: 2000 });
assert.equal(r.status, 404);
r = await cli("GET", "/mobility/tariffs?country=CM");
assert.equal(r.data.tariffs.find((t) => t.id === car.id).perHourMinor, 2000);
step("prix par heure enregistré sur GO, refusé sur FLASH");

// Estimations
r = await cli("POST", "/mobility/estimate", { ...base, billing: "duration", hours: 3 });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.priceMinor, 6000);
assert.equal(r.data.distanceM, 0);
r = await cli("POST", "/mobility/estimate", { ...base, billing: "duration", hours: 3, dropoff: bonapriso });
assert.equal(r.data.priceMinor, 6000);
assert.ok(r.data.distanceM > 2000);
r = await cli("POST", "/mobility/estimate", { ...base, billing: "duration" });
assert.equal(r.data.error, "hours_required");
r = await cli("POST", "/mobility/estimate", { ...base, billing: "duration", hours: 13 });
assert.equal(r.status, 422);
r = await cli("POST", "/mobility/estimate", { ...base, service: "flash", vehicleType: "moto", billing: "duration", hours: 2 });
assert.equal(r.data.error, "duration_not_available");
r = await cli("POST", "/mobility/estimate", base);
assert.equal(r.data.error, "dropoff_required");
r = await cli("POST", "/mobility/estimate", { ...base, dropoff: bonapriso });
assert.equal(r.status, 200);
const distancePrice = r.data.priceMinor;
step(`estimations : 3 h = 6 000 F, à la distance = ${distancePrice} F, erreurs claires`);

// Commande à la durée, sans destination, pour un proche.
r = await cli("POST", "/mobility/rides", { ...base, billing: "duration", hours: 3, pickupAddress: "Akwa, face à la poste", recipientName: "Maman Test", paymentMethod: "cash" });
assert.equal(r.data.error, "recipient_required");
r = await cli("POST", "/mobility/rides", {
  ...base, billing: "duration", hours: 3, pickupAddress: "Akwa, face à la poste", passengers: 2,
  recipientName: "Maman Test", recipientPhone: "+237 690 00 00 01", paymentMethod: "cash",
});
assert.equal(r.status, 201, JSON.stringify(r.data));
const rideId = r.data.ride.id;
r = await cli("GET", `/mobility/rides/${rideId}`);
assert.equal(r.data.ride.billing, "duration");
assert.equal(r.data.ride.hours, 3);
assert.equal(r.data.ride.priceMinor, 6000);
assert.equal(r.data.ride.dropoffAddress, "");
assert.equal(r.data.ride.recipientName, "Maman Test");
assert.equal(r.data.ride.passengers, 2);
step("course à la durée sans destination, pour un proche : 6 000 F");

// Commande à la distance : inchangée.
r = await cli("POST", "/mobility/rides", { ...base, dropoff: bonapriso, pickupAddress: "Akwa", paymentMethod: "cash" });
assert.equal(r.data.error, "dropoff_required");
r = await cli("POST", "/mobility/rides", { ...base, dropoff: bonapriso, pickupAddress: "Akwa", dropoffAddress: "Bonapriso", paymentMethod: "cash" });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await cli("GET", `/mobility/rides/${r.data.ride.id}`);
assert.equal(r.data.ride.billing, "distance");
assert.equal(r.data.ride.hours, null);
assert.equal(r.data.ride.priceMinor, distancePrice);
r = await cli("GET", "/mobility/rides");
assert.ok(r.data.rides.some((x) => x.id === rideId && x.billing === "duration"));
step("course à la distance inchangée ; historique avec le mode de prix");

// Distance minimale réglée dans l'admin : une course plus courte est refusée, la course à la durée n'est pas touchée.
r = await admin("PATCH", `/admin/mobility/tariffs/${car.id}`, { minDistanceM: 60_000 });
assert.equal(r.status, 422);
r = await admin("PATCH", `/admin/mobility/tariffs/${car.id}`, { minDistanceM: 10_000 });
assert.equal(r.status, 200);
r = await cli("GET", "/mobility/tariffs?country=CM");
assert.equal(r.data.tariffs.find((t) => t.id === car.id).minDistanceM, 10_000);
r = await cli("POST", "/mobility/estimate", { ...base, dropoff: bonapriso });
assert.equal(r.data.error, "trip_below_min_distance");
r = await cli("POST", "/mobility/rides", { ...base, dropoff: bonapriso, pickupAddress: "Akwa", dropoffAddress: "Bonapriso", paymentMethod: "cash" });
assert.equal(r.data.error, "trip_below_min_distance");
r = await cli("POST", "/mobility/estimate", { ...base, billing: "duration", hours: 2 });
assert.equal(r.data.priceMinor, 4000);
r = await admin("PATCH", `/admin/mobility/tariffs/${car.id}`, { minDistanceM: 1000 });
r = await cli("POST", "/mobility/estimate", { ...base, dropoff: bonapriso });
assert.equal(r.data.priceMinor, distancePrice);
r = await admin("PATCH", `/admin/mobility/tariffs/${car.id}`, { minDistanceM: 0 });
assert.equal(r.status, 200);
step("distance minimale : 10 km refuse Akwa-Bonapriso, 1 km l'accepte, à la durée non touchée, maximum 50 km");

// Remise à zéro du prix par heure (base de test).
r = await admin("PATCH", `/admin/mobility/tariffs/${car.id}`, { perHourMinor: 0 });
assert.equal(r.status, 200);
r = await cli("GET", "/mobility/tariffs?country=CM");
assert.equal(r.data.tariffs.find((t) => t.id === car.id).perHourMinor, null);
step("prix par heure retiré (0)");

console.log("NOHIVO GO à la durée : tous les tests passent.");
