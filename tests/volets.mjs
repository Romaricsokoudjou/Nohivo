// Location de véhicules, immobilier et restaurants : inscription avec le modèle d'activité, annonces vérifiées,
// demandes des clients, menu, commandes à emporter et livrées par NOHIVO DELIVERY, paiement par portefeuille.
// Usage : PSQL_URL=$DATABASE_URL node tests/volets.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
const stamp = Date.now();
const sql = (q) => execSync(`psql "${PSQL}" -q -t -A -c "${q}"`).toString().trim();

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
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==", "base64"));
const image = () => { const fd = new FormData(); fd.set("file", new File([png], "p.png", { type: "image/png" })); return fd; };
const credit = (email, amount) => {
  const id = sql(`SELECT id FROM users WHERE email = '${email}'`);
  const w = sql(`INSERT INTO wallets (user_id, currency_code, balance_minor) VALUES ('${id}', 'XAF', ${amount}) ON CONFLICT (user_id, currency_code) DO UPDATE SET balance_minor = wallets.balance_minor + ${amount} RETURNING id`).split("\n")[0];
  const bal = sql(`SELECT balance_minor FROM wallets WHERE id = '${w}'`);
  sql(`INSERT INTO wallet_transactions (wallet_id, kind, amount_minor, balance_after_minor, note) VALUES ('${w}', 'adjustment', ${amount}, ${bal}, 'Test')`);
};
const balance = (email) => Number(sql(`SELECT coalesce((SELECT balance_minor FROM wallets w JOIN users u ON u.id = w.user_id WHERE u.email = '${email}' AND w.currency_code = 'XAF'), 0)`));

const visitor = client();
const cities = await visitor("GET", "/ref/countries/CM/cities");
const douala = cities.data.cities.find((c) => c.slug === "douala");
const akwa = { lat: 4.0511, lng: 9.7008 };
const bonapriso = { lat: 4.0296, lng: 9.6919 };

const accounts = {};
async function account(name, pro = false) {
  const c = client();
  const email = `${name}${stamp}@exemple.cm`;
  const r = await c("POST", "/auth/register", { intermediary: INTERMEDIARY, firstName: name, lastName: "Test", email, password: "motdepasse1", countryCode: "CM", cityId: douala.id, ...(pro ? { accountType: "pro" } : {}) });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  accounts[name] = email;
  return c;
}
const rental = await account("loueur", true);
const agency = await account("agence", true);
const resto = await account("resto", true);
const cli = await account("cliente");
const rider = await account("livreur");
const admin = await account("adminvolets");
sql(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = '${accounts.adminvolets}'`);
sql(`UPDATE users SET phone = '+2376911${String(stamp).slice(-5)}' WHERE email = '${accounts.cliente}'`);

/* Inscription avec le modèle d'activité */
let r = await rental("PUT", "/me/pro", { displayName: `Lux Auto ${stamp}`, kind: "car_rental", cityId: douala.id, offersHomeService: false, offersWorkshopService: true, workshopAddress: "Bonanjo, Douala", publicPhone: "+237690000001" });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await rental("POST", "/me/pro/publish", { published: true });
assert.equal(r.status, 200, "une entreprise de location publie sans métier");
r = await rental("GET", "/me/pro/checklist");
assert.ok(r.data.items.some((i) => i.key === "business_registration" && i.required), "registre du commerce demandé");
assert.ok(!r.data.missing.includes("trades"));
r = await agency("PUT", "/me/pro", { displayName: `Kmer Immo ${stamp}`, kind: "real_estate", cityId: douala.id, offersHomeService: false, offersWorkshopService: true, workshopAddress: "Akwa, Douala" });
assert.equal(r.status, 200, JSON.stringify(r.data));
await agency("POST", "/me/pro/publish", { published: true });
r = await resto("PUT", "/me/pro", { displayName: `Chez Mama ${stamp}`, kind: "restaurant", cityId: douala.id, offersHomeService: false, offersWorkshopService: true, workshopAddress: "Akwa, Douala", lat: akwa.lat, lng: akwa.lng });
assert.equal(r.status, 200, JSON.stringify(r.data));
await resto("POST", "/me/pro/publish", { published: true });
r = await agency("GET", "/me/listings/vehicles");
assert.equal(r.data.wrongModel, true);
r = await agency("POST", "/me/listings/vehicles", {});
assert.equal(r.status, 403);
step("inscription pro avec les modèles location, immobilier et restaurant ; chaque espace réservé à son modèle");

/* Location de véhicules */
const rav4 = { brand: "Toyota", model: "RAV4", year: 2021, category: "suv", transmission: "automatic", seats: 5, fuel: "petrol", airConditioning: true,
  withDriver: true, priceDayMinor: 35000, priceWeekMinor: 210000, priceMonthMinor: 750000, driverDayMinor: 15000, depositMinor: 200000, kmPerDay: 200, conditions: "Permis 2 ans" };
r = await rental("POST", "/me/listings/vehicles", { ...rav4, priceDayMinor: 0 });
assert.equal(r.status, 422);
r = await rental("POST", "/me/listings/vehicles", rav4);
assert.equal(r.status, 201, JSON.stringify(r.data));
const vehicleId = r.data.listing.id;
r = await rental("POST", `/me/listings/vehicles/${vehicleId}/submit`);
assert.equal(r.data.error, "photos_missing");
for (let i = 0; i < 3; i++) assert.equal((await rental("POST", `/me/listings/vehicles/${vehicleId}/photos`, image(), true)).status, 201);
r = await visitor("GET", `/listings/vehicles/${vehicleId}`);
assert.equal(r.status, 404, "brouillon invisible");
r = await rental("POST", `/me/listings/vehicles/${vehicleId}/submit`);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await admin("GET", "/admin/listings/vehicles?status=pending");
assert.ok(r.data.listings.some((x) => x.id === vehicleId));
r = await admin("POST", `/admin/listings/vehicles/${vehicleId}/decision`, { decision: "rejected" });
assert.equal(r.data.error, "reason_required");
r = await admin("POST", `/admin/listings/vehicles/${vehicleId}/decision`, { decision: "approved" });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await visitor("GET", `/listings/vehicles?city=${douala.id}&category=suv&withDriver=1`);
assert.ok(r.data.results.some((x) => x.id === vehicleId));
r = await visitor("GET", `/listings/vehicles/${vehicleId}`);
assert.equal(r.data.listing.photos.length, 3);
assert.equal(r.data.listing.companyPhone, "+237690000001");
step("véhicule avec tarifs jour, semaine, mois, chauffeur ; 3 photos ; visible seulement après validation de l'administration");

const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
r = await rental("POST", `/listings/vehicles/${vehicleId}/requests`, { startDate: day(1), endDate: day(4) });
assert.equal(r.data.error, "cannot_request_own_listing");
r = await cli("POST", `/listings/vehicles/${vehicleId}/requests`, { startDate: day(4), endDate: day(1) });
assert.equal(r.data.error, "dates_invalid");
r = await cli("POST", `/listings/vehicles/${vehicleId}/requests`, { startDate: day(1), endDate: day(10), withDriver: true });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.request.days, 9);
assert.equal(r.data.request.totalMinor, 210000 + 2 * 35000 + 9 * 15000, "1 semaine + 2 jours + chauffeur 9 jours");
const vReq = r.data.request.id;
r = await rental("GET", "/me/listings/vehicles");
assert.equal(r.data.requests[0].id, vReq);
assert.equal(r.data.listings[0].pendingRequests, 1);
r = await rental("POST", `/me/listings/vehicles/requests/${vReq}/accept`, {});
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await rental("POST", `/me/listings/vehicles/requests/${vReq}/decline`, {});
assert.equal(r.data.error, "request_not_pending");
r = await cli("GET", "/me/listing-requests");
assert.equal(r.data.requests[0].status, "accepted");
step("demande de réservation pour des dates, prix calculé (semaine + jours + chauffeur), acceptée par le loueur");

r = await rental("PUT", `/me/listings/vehicles/${vehicleId}`, { ...rav4, priceDayMinor: 40000 });
assert.equal(r.status, 200);
r = await visitor("GET", `/listings/vehicles/${vehicleId}`);
assert.equal(r.status, 404, "modifiée : revue à nouveau");
await admin("POST", `/admin/listings/vehicles/${vehicleId}/decision`, { decision: "approved" });
step("annonce modifiée renvoyée en vérification");

/* Immobilier */
const villa = { offer: "rent", type: "house", title: "Villa 4 chambres", district: "Bonapriso", priceMinor: 850000, period: "month", bedrooms: 4, bathrooms: 3, surfaceM2: 320,
  furnished: false, deposit: "3 mois", agencyFee: "1 mois", description: "Jardin, parking 2 voitures, forage, groupe électrogène, gardien." };
r = await agency("POST", "/me/listings/properties", { ...villa, period: null });
assert.equal(r.data.error, "period_required");
r = await agency("POST", "/me/listings/properties", { ...villa, offer: "sale", period: null, priceMinor: 120000000 });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await agency("POST", "/me/listings/properties", villa);
const propertyId = r.data.listing.id;
for (let i = 0; i < 4; i++) await agency("POST", `/me/listings/properties/${propertyId}/photos`, image(), true);
assert.equal((await agency("POST", `/me/listings/properties/${propertyId}/submit`)).status, 200);
await admin("POST", `/admin/listings/properties/${propertyId}/decision`, { decision: "approved" });
r = await visitor("GET", "/listings/properties?offer=rent&q=bonapriso");
assert.ok(r.data.results.some((x) => x.id === propertyId));
r = await visitor("GET", "/listings/properties?offer=sale");
assert.ok(!r.data.results.some((x) => x.id === propertyId));
r = await cli("POST", `/listings/properties/${propertyId}/requests`, { visitAt: new Date(Date.now() + 2 * 86_400_000).toISOString(), message: "Disponible samedi matin" });
assert.equal(r.status, 201, JSON.stringify(r.data));
const pReq = r.data.request.id;
r = await agency("POST", `/me/listings/properties/requests/${pReq}/decline`, { reason: "Déjà loué" });
assert.equal(r.status, 200);
r = await cli("GET", "/me/listing-requests");
assert.equal(r.data.requests.find((x) => x.id === pReq).declineReason, "Déjà loué");
step("bien à louer avec prix par mois, à vendre sans période ; filtre louer/acheter ; demande de visite refusée avec motif");

/* Restaurants */
r = await visitor("GET", "/food/restaurants");
assert.ok(!r.data.restaurants.some((x) => x.name === `Chez Mama ${stamp}`), "sans plat, pas encore visible");
r = await resto("GET", "/me/restaurant");
assert.equal(r.data.settings.isOpen, false);
r = await resto("PUT", "/me/restaurant/settings", { cuisine: "Africain", isOpen: true, delivery: true, takeaway: true, prepMinutes: 25 });
assert.equal(r.status, 200);
r = await resto("POST", "/me/restaurant/dishes", { category: "Plats", name: "Ndolé crevettes", priceMinor: 4500, options: [{ name: "Plantain mûr", extraMinor: 0 }, { name: "Bâton de manioc", extraMinor: 500 }] });
assert.equal(r.status, 201, JSON.stringify(r.data));
const ndole = r.data.dish.id;
r = await resto("POST", "/me/restaurant/dishes", { category: "Plats", name: "Poulet DG", priceMinor: 5000 });
const poulet = r.data.dish.id;
assert.equal((await resto("POST", `/me/restaurant/dishes/${poulet}/photo`, image(), true)).status, 200);
r = await visitor("GET", "/food/restaurants?q=ndole");
const listed = r.data.restaurants.find((x) => x.name === `Chez Mama ${stamp}`);
assert.ok(listed, "trouvé par le nom d'un plat");
r = await visitor("GET", `/food/restaurants/${listed.slug}`);
assert.equal(r.data.dishes.length, 2);
const restaurantId = r.data.restaurant.id;
step("restaurant ouvert, menu avec accompagnements et photo, trouvé par un plat");

// À emporter, en espèces
r = await cli("POST", "/food/orders", { restaurantId, mode: "takeaway", paymentMethod: "cash", items: [{ dishId: ndole, quantity: 1, option: "Bâton de manioc" }, { dishId: poulet, quantity: 2 }] });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.order.totalMinor, 5000 + 10000, "prix calculé depuis le menu");
const takeaway = r.data.order.id;
r = await cli("POST", "/food/orders", { restaurantId, mode: "delivery", paymentMethod: "cash", items: [{ dishId: ndole, quantity: 1 }], dropoff: bonapriso, dropoffAddress: "Bonapriso, rue Njo-Njo" });
assert.equal(r.data.error, "delivery_wallet_only");
r = await resto("POST", `/me/restaurant/orders/${takeaway}/ready`);
assert.equal(r.data.error, "order_not_accepted");
assert.equal((await resto("POST", `/me/restaurant/orders/${takeaway}/accept`, { prepMinutes: 15 })).status, 200);
assert.equal((await cli("POST", `/food/orders/${takeaway}/cancel`)).data.error, "order_not_cancellable");
assert.equal((await resto("POST", `/me/restaurant/orders/${takeaway}/ready`)).status, 200);
assert.equal((await resto("POST", `/me/restaurant/orders/${takeaway}/handed-over`)).status, 200);
r = await cli("GET", `/food/orders/${takeaway}`);
assert.equal(r.data.order.status, "completed");
step("commande à emporter en espèces : acceptée en 15 min, prête, remise ; livraison en espèces refusée");

// Portefeuille : refus remboursé
r = await cli("POST", "/food/orders", { restaurantId, mode: "takeaway", paymentMethod: "wallet", items: [{ dishId: poulet, quantity: 1 }] });
assert.equal(r.data.error, "insufficient_funds");
credit(accounts.cliente, 30000);
r = await cli("POST", "/food/orders", { restaurantId, mode: "takeaway", paymentMethod: "wallet", items: [{ dishId: poulet, quantity: 1 }] });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(balance(accounts.cliente), 25000);
assert.equal((await resto("POST", `/me/restaurant/orders/${r.data.order.id}/refuse`, { reason: "Plus de poulet" })).status, 200);
assert.equal(balance(accounts.cliente), 30000, "remboursée");
step("commande payée par portefeuille puis refusée : somme rendue au client");

// Livraison NOHIVO DELIVERY
r = await cli("POST", "/food/quote", { restaurantId, dropoff: bonapriso });
assert.equal(r.status, 200, JSON.stringify(r.data));
const deliveryMinor = r.data.deliveryMinor;
assert.ok(deliveryMinor >= 1000);
r = await cli("POST", "/food/orders", { restaurantId, mode: "delivery", paymentMethod: "wallet", items: [{ dishId: ndole, quantity: 2 }], dropoff: bonapriso, dropoffAddress: "Bonapriso, rue Njo-Njo" });
assert.equal(r.status, 201, JSON.stringify(r.data));
const delivery = r.data.order.id;
assert.equal(r.data.order.totalMinor, 9000 + deliveryMinor);
assert.equal(balance(accounts.cliente), 30000 - 9000 - deliveryMinor);
await resto("POST", `/me/restaurant/orders/${delivery}/accept`, { prepMinutes: 25 });
r = await resto("POST", `/me/restaurant/orders/${delivery}/ready`);
assert.equal(r.status, 200, JSON.stringify(r.data));
const rideId = r.data.rideId;
assert.ok(rideId);
assert.equal(balance(accounts.cliente), 30000 - 9000 - deliveryMinor, "la livraison passe à la course, sans être payée deux fois");
r = await cli("GET", `/mobility/rides/${rideId}`);
assert.equal(r.data.ride.service, "flash");
assert.equal(r.data.ride.paymentState, "held");
const code = r.data.ride.deliveryCode;
step(`commande livrée : livraison ${deliveryMinor} FCFA ; à « prête », une course NOHIVO DELIVERY part du restaurant`);

// Livreur vérifié et abonné
r = await rider("PUT", "/mobility/courier", { residenceArea: "Akwa", referralCode: INTERMEDIARY, cityId: douala.id, vehicleType: "moto", vehicleLabel: "Moto rouge", plate: `lt ${String(stamp).slice(-4)} b`, offersFlash: true, offersGo: false });
assert.equal(r.status, 200, JSON.stringify(r.data));
for (const kind of ["identity", "driving_license", "photo"]) {
  const form = new FormData();
  form.append("kind", kind);
  form.append("file", new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], { type: "application/pdf" }), `${kind}.pdf`);
  await rider("POST", "/mobility/courier/documents", form, true);
}
await rider("POST", "/mobility/courier/submit");
r = await admin("GET", "/admin/mobility/couriers?status=pending");
const courier = r.data.couriers.find((x) => x.plate === `LT ${String(stamp).slice(-4)} B`);
r = await admin("GET", `/admin/mobility/couriers/${courier.id}`);
for (const d of r.data.documents) await admin("POST", `/admin/mobility/documents/${d.id}/review`, { status: "approved" });
assert.equal((await admin("POST", `/admin/mobility/couriers/${courier.id}/decision`, { decision: "approved" })).status, 200);
sql(`INSERT INTO exchange_rates (base, quote, rate, source) VALUES ('EUR', 'USD', 1.08, 'test') ON CONFLICT (base, quote) DO NOTHING`);
credit(accounts.livreur, 20000);
r = await rider("POST", "/mobility/courier/subscription");
assert.equal(r.status, 201, JSON.stringify(r.data));
await rider("POST", "/mobility/courier/availability", { available: true });

r = await rider("POST", `/mobility/rides/${rideId}/accept`);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await rider("POST", `/mobility/rides/${rideId}/cancel`, {});
assert.equal(r.status, 200, "le livreur rend la course");
r = await rider("POST", `/mobility/rides/${rideId}/accept`);
assert.equal(r.status, 200);
r = await rider("POST", `/mobility/rides/${rideId}/start`);
assert.equal(r.status, 200);
r = await cli("GET", `/food/orders/${delivery}`);
assert.equal(r.data.order.status, "picked_up");
const before = balance(accounts.resto);
r = await rider("POST", `/mobility/rides/${rideId}/complete`, { code });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await cli("GET", `/food/orders/${delivery}`);
assert.equal(r.data.order.status, "completed");
assert.equal(r.data.order.paymentState, "released");
assert.equal(balance(accounts.resto), before + 9000, "les plats sont payés au restaurant");
step("livreur : accepte, démarre (commande en route), livre avec le code ; commande livrée, plats payés au restaurant");

// Course annulée par le client : la commande attend au restaurant, qui rappelle un livreur
r = await cli("POST", "/food/orders", { restaurantId, mode: "delivery", paymentMethod: "wallet", items: [{ dishId: poulet, quantity: 1 }], dropoff: bonapriso, dropoffAddress: "Bonapriso" });
const second = r.data.order.id;
const afterOrder = balance(accounts.cliente);
await resto("POST", `/me/restaurant/orders/${second}/accept`, { prepMinutes: 15 });
r = await resto("POST", `/me/restaurant/orders/${second}/ready`);
const ride2 = r.data.rideId;
assert.equal((await cli("POST", `/mobility/rides/${ride2}/cancel`, {})).status, 200);
assert.equal(balance(accounts.cliente), afterOrder + deliveryMinor, "livraison remboursée");
r = await resto("GET", "/me/restaurant");
const o2 = r.data.orders.find((x) => x.id === second);
assert.equal(o2.status, "ready");
assert.equal(o2.rideId, null);
r = await resto("POST", `/me/restaurant/orders/${second}/ready`);
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.notEqual(r.data.rideId, ride2);
assert.equal(balance(accounts.cliente), afterOrder, "nouvelle course payée une seule fois");
step("course annulée : livraison rendue, commande prête au restaurant, nouveau livreur appelé");

r = await cli("GET", "/food/orders");
assert.ok(r.data.orders.length >= 4);
console.log("Location, immobilier et restaurants : tous les tests sont passés.");
