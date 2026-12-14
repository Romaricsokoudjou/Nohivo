// NOHIVO PLACE : établissement créé par NOHIVO (compte propriétaire), chambres, photos validées, vérification,
// recherche, réservation payée par portefeuille (15 % NOHIVO / 85 % propriétaire), double envoi, chambre complète,
// dates bloquées, annulation selon la politique, remboursement recalculé, versement au propriétaire, retrait seul.
// Usage : PSQL_URL=$DATABASE_URL node tests/place.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";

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
const wallet = (email, col = "balance_minor") => Number(sql(`SELECT coalesce((SELECT ${col} FROM wallets w JOIN users u ON u.id = w.user_id WHERE u.email = '${email}' AND w.currency_code = 'XAF'), 0)`));
const platform = () => Number(sql(`SELECT coalesce((SELECT balance_minor FROM wallets WHERE owner = 'platform' AND currency_code = 'XAF'), 0)`));
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

const visitor = client();
const cities = await visitor("GET", "/ref/countries/CM/cities");
const douala = cities.data.cities.find((c) => c.slug === "douala");

async function account(name) {
  const c = client();
  const email = `${name}${stamp}@exemple.cm`;
  const r = await c("POST", "/auth/register", { intermediary: INTERMEDIARY, firstName: name, lastName: "Test", email, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return { c, email };
}
const admin = await account("adminplace");
sql(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = '${admin.email}'`);
const guest = await account("voyageur");
const guest2 = await account("voyageuse");

/* 1. NOHIVO crée l'établissement et le compte du propriétaire */
const ownerEmail = `hotelier${stamp}@exemple.cm`;
let r = await admin.c("POST", "/admin/place/establishments", {
  owner: { email: ownerEmail, firstName: "Paul", lastName: "Hôtelier", phone: `+2376955${String(stamp).slice(-5)}` },
  establishment: { tradeName: `Hôtel Wouri ${stamp}`, type: "hotel", stars: 3, countryCode: "CM", cityId: douala.id, district: "Akwa", address: "Rue Joss, Akwa",
    lat: 4.0511, lng: 9.7008, phone: "+237690000111", description: "Hôtel calme au centre d'Akwa.", amenities: ["wifi", "air_conditioning", "parking", "hot_water"],
    cancellationPolicy: "moderate" },
});
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.ok(r.data.ownerCreated && /^PL\d{5}$/.test(r.data.code));
const est = r.data;
assert.equal(sql(`SELECT member_id LIKE 'PR%' AND activated_at IS NOT NULL FROM users WHERE email = '${ownerEmail}'`), "t", "compte pro actif créé par NOHIVO");
assert.ok(r.data.devCode, "code pour choisir le mot de passe");
// Le propriétaire choisit son mot de passe avec le code reçu.
const owner = client();
r = await owner("POST", "/auth/password/reset", { email: ownerEmail, code: r.data.devCode, password: "hotelier-123" });
assert.equal(r.status, 200, JSON.stringify(r.data));
step("établissement et compte propriétaire créés par NOHIVO, mot de passe choisi par le propriétaire");

/* 2. Chambres, photos, vérification */
r = await owner("POST", `/me/place/manage/${est.id}/units`, { name: "Chambre double", kind: "room", maxGuests: 2, quantity: 2, priceNightMinor: 25000, beds: "1 lit double", amenities: ["tv"] });
assert.equal(r.status, 201, JSON.stringify(r.data));
const room = r.data.id;
r = await owner("POST", `/me/place/manage/${est.id}/units`, { name: "Suite", kind: "suite", maxGuests: 4, quantity: 1, priceNightMinor: 60000, stayFeeMinor: 5000, minNights: 2 });
const suite = r.data.id;
r = await owner("POST", `/me/place/manage/${est.id}/photos`, image(), true);
assert.equal(r.status, 201);
assert.equal(r.data.photo.status, "pending", "photo du propriétaire en attente");
r = await admin.c("POST", `/admin/place/establishments/${est.id}/status`, { status: "verified" });
assert.equal(r.status, 422, "pas de vérification sans photo approuvée");
r = await admin.c("POST", `/admin/place/establishments/${est.id}/photos/${(await owner("GET", `/me/place/manage/${est.id}`)).data.photos[0].id}`, { status: "approved" });
assert.equal(r.status, 200);
r = await visitor("GET", `/place/establishments/${est.code}`);
assert.equal(r.status, 404, "invisible avant vérification");
r = await admin.c("POST", `/admin/place/establishments/${est.id}/status`, { status: "verified" });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await owner("PATCH", `/me/place/manage/${est.id}`, { description: "Hôtel calme au centre d'Akwa, petit-déjeuner compris." });
assert.equal(sql(`SELECT needs_review FROM lodging_establishments WHERE id = '${est.id}'`), "t", "changement du propriétaire à revoir");
r = await guest.c("PATCH", `/me/place/manage/${est.id}`, { description: "pirate" });
assert.equal(r.status, 404, "un autre compte ne gère pas l'établissement");
step("chambres, photo validée, vérification, changements signalés à NOHIVO");

/* 3. Recherche */
r = await visitor("GET", `/place/search?country=CM&city=${douala.id}&guests=2&checkin=${day(10)}&checkout=${day(13)}&amenities=wifi,parking`);
assert.ok(r.data.results.some((x) => x.code === est.code), JSON.stringify(r.data));
r = await visitor("GET", `/place/search?lat=4.05&lng=9.70&radiusKm=5&sort=distance`);
assert.ok(r.data.results.some((x) => x.code === est.code), "recherche autour d'une position");
r = await visitor("GET", `/place/search?country=CM&guests=6`);
assert.ok(!r.data.results.some((x) => x.code === est.code), "capacité respectée");
r = await visitor("GET", `/place/search?q=wouri ${stamp}&amenities=pool`);
assert.ok(!r.data.results.some((x) => x.code === est.code), "équipement absent");
r = await visitor("GET", `/place/establishments/${est.code}?checkin=${day(10)}&checkout=${day(13)}&guests=2`);
assert.equal(r.status, 200);
assert.equal(r.data.units.find((u) => u.id === room).stay.totalMinor, 75000);
step("recherche par ville, dates, équipements, position et capacité");

/* 4. Réservation payée par portefeuille, 15 % / 85 % */
credit(guest.email, 200000);
const p0 = platform();
const key = randomUUID();
const body = { unitId: room, checkin: day(10), checkout: day(13), guests: 2, guestName: "Jean Voyageur", requestKey: key };
r = await guest.c("POST", "/me/place/bookings", body);
assert.equal(r.status, 201, JSON.stringify(r.data));
const b1 = r.data;
assert.match(b1.reference, /^NP-\d+$/);
r = await guest.c("POST", "/me/place/bookings", body);
assert.equal(r.status, 200, "même clé : pas de second paiement");
assert.equal(r.data.id, b1.id);
assert.equal(wallet(guest.email), 200000 - 75000);
assert.equal(platform() - p0, 11250, "15 % à NOHIVO tout de suite");
assert.equal(sql(`SELECT owner_minor || '/' || payout_state FROM lodging_bookings WHERE id = '${b1.id}'`), "63750/held", "85 % en attente");
step("réservation payée, référence, 15 % à NOHIVO, 85 % en attente, double envoi sans double paiement");

/* 5. Disponibilité : 2 chambres doubles, la 3e réservation sur les mêmes nuits est refusée ; dates bloquées */
credit(guest2.email, 300000);
r = await guest2.c("POST", "/me/place/bookings", { ...body, requestKey: randomUUID(), guestName: "Awa" });
assert.equal(r.status, 201);
r = await guest2.c("POST", "/me/place/bookings", { ...body, requestKey: randomUUID(), guestName: "Awa" });
assert.equal(r.status, 409, "plus de chambre libre");
assert.equal(r.data.error, "place_not_available");
r = await owner("POST", `/me/place/manage/${est.id}/units/${suite}/blocks`, { start: day(20), end: day(22), reason: "Travaux" });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await guest2.c("POST", "/me/place/bookings", { unitId: suite, checkin: day(21), checkout: day(23), guests: 2, guestName: "Awa", requestKey: randomUUID() });
assert.equal(r.status, 409, "dates bloquées");
r = await guest2.c("POST", "/me/place/bookings", { unitId: suite, checkin: day(30), checkout: day(31), guests: 2, guestName: "Awa", requestKey: randomUUID() });
assert.equal(r.status, 422, "nuits minimum");
r = await owner("PUT", `/me/place/manage/${est.id}/units/${room}`, { name: "Chambre double", kind: "room", maxGuests: 2, quantity: 1, priceNightMinor: 25000 });
assert.equal(r.status, 409, "on ne retire pas une chambre déjà réservée");
step("pas de double réservation, dates bloquées, nuits minimum, nombre de chambres protégé");

/* 6. Tarif de période */
r = await owner("POST", `/me/place/manage/${est.id}/units/${suite}/rates`, { start: day(40), end: day(42), priceNightMinor: 80000, label: "Fêtes" });
assert.equal(r.status, 201);
r = await guest2.c("GET", `/me/place/bookings/quote?unitId=${suite}&checkin=${day(40)}&checkout=${day(43)}&guests=2`);
assert.equal(r.data.totalMinor, 80000 + 80000 + 60000 + 5000, JSON.stringify(r.data));
step("tarif par période et frais par séjour");

/* 7. Annulation par le client (politique modérée, plus de 5 jours avant : tout remboursé) */
const bSuite = await guest2.c("POST", "/me/place/bookings", { unitId: suite, checkin: day(40), checkout: day(43), guests: 2, guestName: "Awa", requestKey: randomUUID() });
assert.equal(bSuite.status, 201);
const before = wallet(guest2.email);
const pBefore = platform();
r = await guest2.c("POST", `/me/place/bookings/${bSuite.data.id}/cancel`, { reason: "Changement de programme" });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.refundMinor, 225000);
assert.equal(wallet(guest2.email) - before, 225000);
assert.equal(pBefore - platform(), Math.floor(225000 * 0.15), "commission rendue");
assert.equal(sql(`SELECT payout_state || '/' || commission_minor || '/' || owner_minor FROM lodging_bookings WHERE id = '${bSuite.data.id}'`), "refunded/0/0");
step("annulation client remboursée, commission recalculée");

/* 8. Annulation tardive : moitié remboursée, la moitié gardée est partagée 15/85 */
const late = await guest2.c("POST", "/me/place/bookings", { unitId: suite, checkin: day(2), checkout: day(4), guests: 2, guestName: "Awa", requestKey: randomUUID() });
assert.equal(late.status, 201, JSON.stringify(late.data));
r = await guest2.c("POST", `/me/place/bookings/${late.data.id}/cancel`, { reason: "Imprévu" });
assert.equal(r.data.refundMinor, 62500);
assert.equal(sql(`SELECT commission_minor || '/' || owner_minor FROM lodging_bookings WHERE id = '${late.data.id}'`), `${Math.floor(62500 * 0.15)}/${62500 - Math.floor(62500 * 0.15)}`);
step("annulation tardive : moitié remboursée, 15 % sur la part gardée");

/* 9. Versement au propriétaire après l'arrivée, puis retrait seulement */
sql(`UPDATE lodging_bookings SET release_at = now() - interval '1 minute' WHERE id IN ('${b1.id}', '${late.data.id}')`);
const ownerAdmin = await admin.c("POST", `/admin/place/bookings/${b1.id}/release`, {});
assert.equal(ownerAdmin.status, 200, JSON.stringify(ownerAdmin.data));
assert.equal(wallet(ownerEmail, "place_minor"), 63750);
assert.equal(wallet(ownerEmail, "balance_minor"), 0, "revenus à part du solde de paiement");
r = await owner("POST", "/me/wallet/withdrawals", { source: "place", amountMinor: 20000, currency: "XAF", method: "bank_transfer", accountNumber: "CM21 10005 00001 0123456789", accountName: "Paul Hôtelier" });
assert.ok([201, 202].includes(r.status), JSON.stringify(r.data));
if (r.status === 202) {
  const code = r.data.devCode;
  assert.ok(code, "code e-mail de confirmation des coordonnées");
  r = await owner("POST", "/me/wallet/withdrawals", { source: "place", amountMinor: 20000, currency: "XAF", method: "bank_transfer", accountNumber: "CM21 10005 00001 0123456789", accountName: "Paul Hôtelier", payoutCode: code });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}
assert.equal(wallet(ownerEmail, "place_minor"), 43750);
r = await guest.c("POST", "/me/wallet/withdrawals", { source: "place", amountMinor: 20000, currency: "XAF", method: "bank_transfer", accountNumber: "CM21 10005 00001 0999999999", accountName: "Jean Voyageur" });
assert.equal(r.status, 403, "pas de retrait PLACE sans établissement " + JSON.stringify(r.data));
step("85 % versés au propriétaire, retrait depuis les revenus PLACE seulement");

/* 10. Remboursement par NOHIVO après versement : repris sur les revenus du propriétaire */
r = await admin.c("POST", `/admin/place/bookings/${b1.id}/refund`, { amountMinor: 25000, reason: "Climatisation en panne une nuit" });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(sql(`SELECT commission_minor || '/' || owner_minor FROM lodging_bookings WHERE id = '${b1.id}'`), `${Math.floor(50000 * 0.15)}/${50000 - Math.floor(50000 * 0.15)}`);
assert.equal(wallet(ownerEmail, "place_minor"), 43750 - (63750 - (50000 - Math.floor(50000 * 0.15))));
r = await admin.c("GET", `/admin/place/finance?establishment=${est.id}`);
assert.equal(r.status, 200);
step("remboursement après versement repris chez le propriétaire, finances");

/* 11. Espace propriétaire : tableau de bord, clients, arrivée, départ, client non venu, annulation par l'établissement */
r = await owner("GET", "/me/place/owner/overview");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.ok(r.data.counts.bookings >= 3 && r.data.wallet.length >= 1);
r = await guest.c("GET", "/me/place/owner/bookings");
assert.equal(r.data.bookings.length, 0, "un client ne voit aucune réservation d'établissement");
const soon = await guest.c("POST", "/me/place/bookings", { unitId: suite, checkin: day(50), checkout: day(52), guests: 2, guestName: "Jean", requestKey: randomUUID() });
assert.equal(soon.status, 201, JSON.stringify(soon.data));
r = await owner("POST", `/me/place/owner/bookings/${soon.data.id}/arrived`);
assert.equal(r.status, 409, "arrivée impossible des semaines avant");
r = await guest.c("POST", `/me/place/owner/bookings/${soon.data.id}/cancel`, { reason: "pirate" });
assert.equal(r.status, 404, "un client n'annule pas comme établissement");
const g0 = wallet(guest.email);
r = await owner("POST", `/me/place/owner/bookings/${soon.data.id}/cancel`, { reason: "Travaux imprévus" });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(wallet(guest.email) - g0, 125000, "annulation par l'établissement : tout remboursé");
// Séjour commencé : arrivée puis départ ; un autre : client non venu.
sql(`UPDATE lodging_bookings SET checkin_at = now() - interval '2 hours' WHERE id = '${b1.id}'`);
r = await owner("POST", `/me/place/owner/bookings/${b1.id}/arrived`);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await owner("GET", `/me/place/owner/bookings?view=in_stay`);
assert.ok(r.data.bookings.some((b) => b.id === b1.id && b.state === "in_stay"));
r = await owner("POST", `/me/place/owner/bookings/${b1.id}/left`);
assert.equal(r.status, 200);
const ns = await guest2.c("POST", "/me/place/bookings", { unitId: room, checkin: day(60), checkout: day(62), guests: 1, guestName: "Awa", requestKey: randomUUID() });
sql(`UPDATE lodging_bookings SET checkin_at = now() - interval '3 hours' WHERE id = '${ns.data.id}'`);
r = await owner("POST", `/me/place/owner/bookings/${ns.data.id}/no-show`);
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.refundMinor, 25000, "politique modérée : moitié rendue");
r = await owner("GET", "/me/place/owner/finance");
assert.equal(r.status, 200);
assert.ok(r.data.history.some((h) => h.kind === "place_earning"));
step("espace propriétaire : tableau de bord, arrivée, départ, client non venu, annulation par l'établissement, revenus");

/* 12. Le cron verse les parts dues */
r = await admin.c("GET", `/admin/place/bookings?establishment=${est.id}`);
assert.ok(r.data.bookings.length >= 3);

/* 13. Signalements, avis et suivi du séjour */
const photoForm = new FormData();
photoForm.set("bookingId", b1.id); photoForm.set("category", "cleanliness"); photoForm.set("rating", "2");
photoForm.set("quickAnswer", "not_clean"); photoForm.set("comment", "Draps sales à l'arrivée");
photoForm.append("photos", new File([png], "p.png", { type: "image/png" }));
r = await guest.c("POST", "/me/place/support/reports", photoForm, true);
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.priority, "important", "note 2 : priorité Important");
const rep = r.data.id;
r = await guest.c("POST", "/me/place/support/reports", { bookingId: b1.id, category: "overall", comment: "Encore" });
assert.equal(r.status, 429, "un signalement par minute");
r = await guest2.c("POST", "/me/place/support/reports", { bookingId: b1.id, category: "overall", comment: "pas à moi" });
assert.equal(r.status, 404, "pas de signalement sur la réservation d'un autre");
r = await owner("GET", "/me/place/owner/support/reports");
assert.ok(r.data.reports.some((x) => x.id === rep), "le propriétaire voit la réclamation");
r = await owner("GET", `/me/place/owner/support/reports/${rep}`);
assert.equal(r.status, 200);
assert.equal(r.data.report.clientMemberId, undefined, "le propriétaire ne voit pas le numéro du client");
assert.equal(r.data.photos.length, 1);
r = await owner("POST", `/me/place/owner/support/reports/${rep}/messages`, { body: "Désolé, nous changeons les draps tout de suite." });
assert.equal(r.status, 201);
r = await guest2.c("GET", `/me/place/support/reports/${rep}`);
assert.equal(r.status, 404, "un autre client ne lit pas le dossier");
r = await admin.c("POST", `/admin/place/support/reports/${rep}/messages`, { body: "Vérifier avec l'hôtel", internal: true });
assert.equal(r.status, 201);
r = await guest.c("GET", `/me/place/support/reports/${rep}`);
assert.ok(r.data.messages.length === 2 && !r.data.messages.some((m) => m.internal), "la note interne reste invisible pour le client");
assert.equal(r.data.report.status, "in_progress");
r = await admin.c("POST", `/admin/place/support/reports/${rep}`, { status: "closed" });
assert.equal(r.status, 422, "clôture sans décision refusée");
r = await admin.c("POST", `/admin/place/support/reports/${rep}`, { status: "closed", resolution: "Draps changés, geste commercial fait par l'hôtel." });
assert.equal(r.status, 200);
r = await guest.c("POST", `/me/place/support/reports/${rep}/messages`, { body: "Merci" });
assert.equal(r.status, 409, "dossier clos");
step("réclamation de séjour : photos, priorité, propriétaire, note interne, décision");

r = await guest2.c("POST", "/me/place/support/reports", { establishmentCode: est.code, category: "fake_listing", comment: "Les photos viennent d'un autre site" });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.priority, "important", "fausse annonce : Important");
r = await owner("GET", "/me/place/owner/support/reports");
assert.ok(!r.data.reports.some((x) => x.id === r.data.id), "le propriétaire ne voit pas les signalements d'annonce");
step("signalement d'une annonce");

// Suivi du séjour : question de sécurité, réponse « J'ai besoin d'une assistance » => dossier Critique.
const fu = sql(`INSERT INTO lodging_followups (booking_id, step) VALUES ('${b1.id}', 'safety') RETURNING id`).split("\n")[0];
r = await guest.c("GET", `/me/place/support/followups?bookingId=${b1.id}`);
assert.ok(r.data.followups.some((f) => f.id === fu));
r = await guest.c("POST", `/me/place/support/followups/${fu}`, { answer: "nope" });
assert.equal(r.status, 422);
r = await guest.c("POST", `/me/place/support/followups/${fu}`, { answer: "help" });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.ok(r.data.report, "alerte ouverte automatiquement");
assert.equal(sql(`SELECT priority FROM lodging_reports WHERE id = '${r.data.report.id}'`), "critical");
r = await guest.c("POST", `/me/place/support/followups/${fu}`, { answer: "fine" });
assert.equal(r.status, 409);
r = await admin.c("GET", "/admin/place/support/reports?status=active");
assert.ok(r.data.counts.critical >= 1 && r.data.reports[0].priority === "critical", "les critiques en premier");
r = await guest.c("PUT", "/me/place/support/preferences", { followups: "essential" });
assert.equal(r.status, 200);
r = await guest.c("GET", "/me/place/support/preferences");
assert.equal(r.data.followups, "essential");
step("suivi du séjour : alerte critique, une seule réponse, préférences");

// Avis : seulement après un vrai séjour, une fois, réponse du propriétaire une fois, masquage par NOHIVO.
r = await guest2.c("POST", "/me/place/support/reviews", { bookingId: b1.id, rating: 5 });
assert.equal(r.status, 409, "pas d'avis sans séjour");
r = await guest2.c("POST", "/me/place/support/reviews", { bookingId: ns.data.id, rating: 1 });
assert.ok(r.status >= 400, "pas d'avis pour un client non venu");
r = await guest.c("POST", "/me/place/support/reviews", { bookingId: b1.id, rating: 4, scores: { cleanliness: 3, staff: 5 }, comment: "Bon séjour, draps vite changés." });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await guest.c("POST", "/me/place/support/reviews", { bookingId: b1.id, rating: 5 });
assert.equal(r.status, 409, "un seul avis par séjour");
r = await owner("GET", "/me/place/owner/support/reviews");
const rev = r.data.reviews[0];
r = await owner("POST", `/me/place/owner/support/reviews/${rev.id}/reply`, { reply: "Merci pour votre visite !" });
assert.equal(r.status, 200);
r = await owner("POST", `/me/place/owner/support/reviews/${rev.id}/reply`, { reply: "Autre" });
assert.equal(r.status, 409, "réponse unique, jamais modifiée");
r = await visitor("GET", `/place/establishments/${est.code}`);
assert.ok(r.data.reviews.some((x) => x.id === rev.id && x.ownerReply), "avis public avec réponse");
r = await admin.c("POST", `/admin/place/support/reviews/${rev.id}`, { hidden: true, reason: "Données personnelles" });
assert.equal(r.status, 200);
r = await visitor("GET", `/place/establishments/${est.code}`);
assert.ok(!r.data.reviews.some((x) => x.id === rev.id), "avis masqué");
step("avis : séjour réel, unique, réponse unique, masquage");

// Un signalement urgent ouvert bloque le versement automatique au propriétaire.
const held = await guest2.c("POST", "/me/place/bookings", { unitId: room, checkin: day(70), checkout: day(71), guests: 1, guestName: "Awa", requestKey: randomUUID() });
assert.equal(held.status, 201);
sql(`UPDATE lodging_reports SET created_at = created_at - interval '2 minutes'`);
r = await guest2.c("POST", "/me/place/support/reports", { bookingId: held.data.id, category: "safety", quickAnswer: "urgent_help", comment: "Porte qui ne ferme pas" });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.priority, "critical");
sql(`UPDATE lodging_bookings SET release_at = now() - interval '1 minute' WHERE id = '${held.data.id}'`);
r = await admin.c("POST", `/admin/place/bookings/${held.data.id}/release`, {});
assert.equal(r.status, 200, "NOHIVO peut décider de verser malgré le signalement " + JSON.stringify(r.data));
step("signalement critique sur une réservation, versement décidé par NOHIVO");

console.log("NOHIVO PLACE : tous les tests passent.");
