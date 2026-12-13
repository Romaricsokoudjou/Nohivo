// NOHIVO RIDE lot 2 : plusieurs véhicules par chauffeur, 9 catégories, contrôle de chaque véhicule,
// véhicule en service, tarifs par catégorie. Contre une instance lancée (wrangler dev).
// Usage : PSQL_URL=postgres://... node tests/nohivo-ride-vehicules.mjs http://localhost:8787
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
const cli = client();
const admin = client();
let r;
const email = (n) => `${n}.veh${stamp}@exemple.cm`;
const register = (who, first, accountType) =>
  who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: first, lastName: "Test", email: email(first.toLowerCase()), password: "motdepasse1", countryCode: "CM", cityId: douala.id, ...(accountType ? { accountType } : {}) });
const upload = (who, kind, { expiresAt, vehicleId } = {}) => {
  const form = new FormData();
  form.append("kind", kind);
  if (expiresAt) form.append("expiresAt", expiresAt);
  if (vehicleId) form.append("vehicleId", vehicleId);
  form.append("file", new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], { type: "application/pdf" }), `${kind}.pdf`);
  return who("POST", "/mobility/courier/documents", form, true);
};
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const plate = (p) => `${p} ${stamp % 100000}`;

assert.equal((await register(driver, "Vanessa", "driver")).status, 201);
assert.equal((await register(cli, "Client")).status, 201);
await register(admin, "Admin");
sql(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = '${email("admin")}'`);
assert.equal((await admin("POST", "/auth/login", { identifier: email("admin"), password: "motdepasse1" })).status, 200);

// Inscription : le premier véhicule est créé avec le profil et mis en service.
r = await driver("PUT", "/mobility/courier", { cityId: douala.id, offersFlash: true, offersGo: true, residenceArea: "Akwa", referralCode: INTERMEDIARY });
assert.equal(r.data.error, "vehicle_required");
r = await driver("PUT", "/mobility/courier", { cityId: douala.id, vehicleType: "truck", vehicleLabel: "Camion Isuzu", plate: plate("TR"), offersFlash: true, offersGo: true, residenceArea: "Akwa", referralCode: INTERMEDIARY });
assert.equal(r.status, 422, "un camion ne fait pas NOHIVO GO");
r = await driver("PUT", "/mobility/courier", { cityId: douala.id, vehicleType: "moto", vehicleLabel: "Moto Haojue rouge", plate: plate("MO"), offersFlash: true, offersGo: true, residenceArea: "Akwa", referralCode: INTERMEDIARY });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await driver("GET", "/mobility/courier");
const courierId = r.data.courier.id;
assert.equal(r.data.courier.vehicles.length, 1);
const moto = r.data.courier.vehicles[0];
assert.equal(moto.category, "moto");
assert.equal(moto.status, "draft");
assert.equal(r.data.courier.activeVehicleId, moto.id);
assert.equal(r.data.courier.maxVehicles, 10);
for (const k of ["identity", "driving_license", "photo"]) assert.equal((await upload(driver, k, k === "photo" ? {} : { expiresAt: day(400) })).status, 201);
assert.equal((await driver("POST", "/mobility/courier/submit")).status, 200);
r = await driver("GET", "/mobility/courier/vehicles");
assert.equal(r.data.vehicles[0].status, "pending", "le premier véhicule part avec le dossier");
step("inscription : premier véhicule créé, mis en service et envoyé avec le dossier");

// Approbation du compte : le véhicule envoyé avec le dossier est validé en même temps.
r = await admin("GET", `/admin/mobility/couriers/${courierId}`);
for (const d of r.data.documents) await admin("POST", `/admin/mobility/documents/${d.id}/review`, { status: "approved" });
assert.equal((await admin("POST", `/admin/mobility/couriers/${courierId}/decision`, { decision: "approved" })).status, 200);
r = await driver("GET", "/mobility/courier/vehicles");
assert.equal(r.data.vehicles[0].status, "approved");
step("compte approuvé : premier véhicule validé avec lui");

// Deuxième véhicule : un camion pour les livraisons, contrôlé à part.
const truckBody = { category: "truck", brand: "Isuzu", model: "NPR", color: "blanc", year: 2018, plate: plate("tr"), capacityKg: 3500 };
r = await driver("POST", "/mobility/courier/vehicles", { ...truckBody, category: "bus" });
assert.equal(r.status, 422);
r = await driver("POST", "/mobility/courier/vehicles", truckBody);
assert.equal(r.status, 201, JSON.stringify(r.data));
const truck = r.data.vehicle;
assert.equal(truck.label, "Isuzu NPR blanc");
assert.equal(truck.plate, plate("TR"));
assert.equal(truck.status, "draft");
r = await driver("POST", "/mobility/courier/vehicles", truckBody);
assert.equal(r.data.error, "vehicle_plate_exists");
r = await driver("POST", `/mobility/courier/vehicles/${truck.id}/use`);
assert.equal(r.data.error, "vehicle_not_approved");
r = await driver("POST", `/mobility/courier/vehicles/${truck.id}/submit`);
assert.equal(r.data.error, "vehicle_documents_missing");
assert.equal((await upload(driver, "vehicle_registration", { expiresAt: day(300), vehicleId: truck.id })).status, 201);
assert.equal((await upload(driver, "insurance", { expiresAt: day(100), vehicleId: truck.id })).status, 201);
r = await upload(driver, "vehicle_photo", { vehicleId: truck.id });
assert.equal(r.status, 201);
assert.equal(r.data.document.vehicleId, truck.id);
r = await upload(driver, "insurance", { expiresAt: day(100), vehicleId: "00000000-0000-0000-0000-000000000000" });
assert.equal(r.data.error, "vehicle_not_found");
assert.equal((await driver("POST", `/mobility/courier/vehicles/${truck.id}/submit`)).status, 200);
r = await driver("PATCH", `/mobility/courier/vehicles/${truck.id}`, truckBody);
assert.equal(r.data.error, "vehicle_locked");
step("deuxième véhicule : ajouté, documents rattachés au véhicule, envoyé en contrôle");

// Administration : onglet des véhicules à contrôler et décision sur le véhicule.
r = await admin("GET", "/admin/mobility/couriers?status=vehicles");
const row = r.data.couriers.find((x) => x.id === courierId);
assert.ok(row);
assert.equal(row.vehiclesPending, 1);
assert.equal(row.vehicles, 2);
assert.ok(r.data.counts.find((x) => x.status === "vehicles").n >= 1);
assert.equal((await driver("POST", `/admin/mobility/vehicles/${truck.id}/decision`, { decision: "approved" })).status, 403);
r = await admin("POST", `/admin/mobility/vehicles/${truck.id}/decision`, { decision: "approved" });
assert.equal(r.data.error, "vehicle_documents_not_approved");
r = await admin("GET", `/admin/mobility/couriers/${courierId}`);
assert.equal(r.data.vehicles.length, 2);
assert.equal(r.data.vehicles.find((v) => v.id === moto.id).active, true);
for (const d of r.data.documents.filter((x) => x.vehicleId === truck.id)) await admin("POST", `/admin/mobility/documents/${d.id}/review`, { status: "approved" });
assert.equal((await admin("POST", `/admin/mobility/vehicles/${truck.id}/decision`, { decision: "approved" })).status, 200);
r = await admin("GET", `/admin/mobility/couriers/${courierId}`);
assert.ok(r.data.history.some((h) => h.action === "courier.vehicle_approved"));
assert.ok(r.data.history.some((h) => h.action === "courier.vehicle_added"));
step("administration : véhicule validé une fois ses documents approuvés, décision journalisée");

// Mise en service : un camion ne transporte pas de passagers.
r = await driver("POST", `/mobility/courier/vehicles/${truck.id}/use`);
assert.equal(r.data.error, "vehicle_not_for_go");
assert.equal((await driver("PUT", "/mobility/courier", { cityId: douala.id, offersFlash: true, offersGo: false })).status, 200);
assert.equal((await driver("POST", `/mobility/courier/vehicles/${truck.id}/use`)).status, 200);
r = await driver("GET", "/mobility/courier");
assert.equal(r.data.courier.vehicleType, "truck");
assert.equal(r.data.courier.plate, plate("TR"));
assert.equal(r.data.courier.subscription.plan, "delivery");
r = await driver("PUT", "/mobility/courier", { cityId: douala.id, offersFlash: true, offersGo: true });
assert.equal(r.data.error, "go_needs_moto_or_car");
r = await driver("POST", `/mobility/courier/vehicles/${truck.id}/withdraw`);
assert.equal(r.data.error, "vehicle_in_use");
step("véhicule en service : camion pour la livraison seulement, formule livraison");

// Un document expiré d'un véhicule rangé ne bloque pas celui en service.
assert.equal((await driver("POST", `/mobility/courier/vehicles/${moto.id}/use`)).status, 200);
sql(`UPDATE courier_documents SET expires_at = current_date - 1 WHERE vehicle_id = '${truck.id}' AND kind = 'insurance'`);
r = await driver("GET", "/mobility/courier");
assert.deepEqual(r.data.courier.expiredDocuments, []);
assert.equal(r.data.courier.vehicleType, "moto");
r = await driver("POST", `/mobility/courier/vehicles/${truck.id}/use`);
assert.equal(r.status, 200);
r = await driver("GET", "/mobility/courier");
assert.deepEqual(r.data.courier.expiredDocuments, ["insurance"], "assurance expirée du camion mis en service");
assert.equal((await driver("POST", "/mobility/courier/availability", { available: true })).data.error, "courier_documents_expired");
assert.equal((await driver("POST", `/mobility/courier/vehicles/${moto.id}/use`)).status, 200);
assert.equal((await driver("POST", `/mobility/courier/vehicles/${truck.id}/withdraw`)).status, 200);
r = await driver("GET", "/mobility/courier/vehicles");
assert.equal(r.data.vehicles.length, 1);
step("documents expirés : seuls ceux du véhicule en service comptent ; véhicule retiré");

// Refus d'un véhicule : motif obligatoire, puis correction possible.
r = await driver("POST", "/mobility/courier/vehicles", { category: "minibus", brand: "Toyota", model: "Hiace", color: "blanc", plate: plate("MB"), seats: 14 });
const bus = r.data.vehicle;
r = await admin("POST", `/admin/mobility/vehicles/${bus.id}/decision`, { decision: "rejected" });
assert.equal(r.data.error, "reason_required");
assert.equal((await admin("POST", `/admin/mobility/vehicles/${bus.id}/decision`, { decision: "rejected", reason: "Plaque illisible" })).status, 200);
r = await driver("GET", "/mobility/courier/vehicles");
assert.equal(r.data.vehicles.find((v) => v.id === bus.id).reviewNote, "Plaque illisible");
assert.equal((await driver("PATCH", `/mobility/courier/vehicles/${bus.id}`, { category: "minibus", brand: "Toyota", model: "Hiace", color: "blanc", plate: plate("MB2"), seats: 14 })).status, 200);
step("véhicule refusé avec motif, puis corrigé par le chauffeur");

// Tarifs : les 9 catégories, GO seulement pour les véhicules à passagers.
r = await admin("POST", "/admin/mobility/tariffs", { countryCode: "CM", service: "go", vehicleType: "truck", baseMinor: 1000, perKmMinor: 300, minMinor: 2000, feeBp: 0 });
assert.equal(r.data.error, "vehicle_not_for_go");
r = await admin("POST", "/admin/mobility/tariffs", { countryCode: "CM", service: "flash", vehicleType: "truck", baseMinor: 5000, perKmMinor: 800, minMinor: 8000, feeBp: 0 });
assert.equal(r.status, 201, JSON.stringify(r.data));
const truckTariff = r.data.tariff?.id ?? r.data.id;
r = await admin("POST", "/admin/mobility/tariffs", { countryCode: "CM", service: "go", vehicleType: "minibus", baseMinor: 3000, perKmMinor: 400, minMinor: 4000, feeBp: 0 });
assert.equal(r.status, 201);
const busTariff = r.data.tariff?.id ?? r.data.id;
r = await cli("GET", "/mobility/tariffs?country=CM");
assert.ok(r.data.tariffs.some((t) => t.service === "flash" && t.vehicleType === "truck"));
assert.ok(r.data.tariffs.some((t) => t.service === "go" && t.vehicleType === "minibus"));
const akwa = { lat: 4.0511, lng: 9.7008 };
const bonapriso = { lat: 4.0296, lng: 9.6919 };
r = await cli("POST", "/mobility/rides", { service: "go", cityId: douala.id, vehicleType: "truck", pickup: akwa, dropoff: bonapriso, pickupAddress: "Akwa", dropoffAddress: "Bonapriso" });
assert.equal(r.data.error, "service_not_available");
r = await cli("POST", "/mobility/rides", { service: "go", cityId: douala.id, vehicleType: "minibus", pickup: akwa, dropoff: bonapriso, pickupAddress: "Akwa", dropoffAddress: "Bonapriso", passengers: 16 });
assert.equal(r.data.error, "too_many_passengers");
r = await cli("POST", "/mobility/estimate", { service: "flash", cityId: douala.id, vehicleType: "truck", pickup: akwa, dropoff: bonapriso });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.ok(r.data.priceMinor >= 8000);
for (const id of [truckTariff, busTariff]) if (id) await admin("PATCH", `/admin/mobility/tariffs/${id}`, { active: false });
step("tarifs par catégorie : camion en livraison, minibus en transport, GO refusé au camion");

console.log("NOHIVO RIDE lot 2 (véhicules) : tous les tests passent.");
