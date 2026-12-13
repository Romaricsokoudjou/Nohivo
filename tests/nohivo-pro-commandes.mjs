// NOHIVO PRO, lots 4 à 6 : réputation, revenus du professionnel, suivi des commandes (programmée, en route, arrivé), refus motivé,
// position du client, distance et onglets de commandes du professionnel.
// Usage : PSQL_URL=postgres://... node tests/nohivo-pro-commandes.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
const stamp = Date.now();
const sqlRun = (q) => execSync(`psql "${PSQL}" -q -c "${q}"`);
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
const pro = client();
const cli = client();
const other = client();

const cat = await cli("GET", "/ref/catalog?lang=fr");
const trade = cat.data.categories.flatMap((c) => c.trades)[0];
const douala = (await cli("GET", "/ref/countries/CM/cities")).data.cities.find((c) => c.slug === "douala");

let r = await pro("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Eric", lastName: "Tchana", email: `eric${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id, accountType: "pro" });
assert.equal(r.status, 201);
r = await pro("PUT", "/me/pro", { displayName: `Eric Dépannage ${stamp}`, kind: "artisan", headline: "Dépannage", bio: "Dépannage à domicile dans tout Douala.", yearsExperience: 6, cityId: douala.id, lat: 4.0511, lng: 9.7679, travelRadiusKm: 20, offersHomeService: true, offersWorkshopService: false });
assert.equal(r.status, 200, JSON.stringify(r.data));
const slug = r.data.slug;
await pro("PUT", "/me/pro/trades", { trades: [{ tradeId: trade.id, isPrimary: true }] });
await pro("POST", "/me/pro/publish", { published: true });
sqlRun(`UPDATE pro_profiles SET verification_status = 'approved' WHERE slug = '${slug}'`);
r = await cli("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Lea", lastName: "Fotso", email: `lea${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
assert.equal(r.status, 201);
r = await other("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Hugo", lastName: "Kamga", email: `hugo${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });

// Demande avec position du client : distance et carte pour le professionnel.
const base = { proSlug: slug, tradeId: trade.id, location: "at_home", cityId: douala.id, address: "Bonapriso, rue 1.120", description: "Fuite sous l'évier de la cuisine depuis ce matin." };
r = await cli("POST", "/requests", { ...base, title: "Fuite évier", lat: 4.0205, lng: 9.6950 });
assert.equal(r.status, 201, JSON.stringify(r.data));
const req1 = r.data.request.id;
r = await cli("POST", "/requests", { ...base, title: "Robinet cassé", lat: 95, lng: 9.7 });
assert.equal(r.status, 422, "latitude invalide refusée");
r = await pro("GET", "/requests?as=pro");
const row = r.data.requests.find((x) => x.id === req1);
assert.ok(row.distanceKm > 5 && row.distanceKm < 15, `distance ${row.distanceKm}`);
r = await pro("GET", `/requests/${req1}`);
assert.equal(r.data.request.clientLat, 4.0205);
assert.ok(r.data.request.proLat > 4);
r = await other("GET", `/requests/${req1}`);
assert.equal(r.status, 404, "un tiers ne voit pas la demande");
step("position du client, distance et carte pour le professionnel");

// Refus motivé.
r = await pro("POST", `/requests/${req1}/decline`, {});
assert.equal(r.status, 422, "motif obligatoire");
r = await pro("POST", `/requests/${req1}/decline`, { reason: "Pas disponible cette semaine." });
assert.equal(r.status, 200);
r = await cli("GET", `/requests/${req1}`);
assert.equal(r.data.request.declineReason, "Pas disponible cette semaine.");
assert.equal(r.data.request.status, "cancelled");
step("refus motivé, motif visible par le client");

// Intervention programmée, en route, arrivé, en cours, terminée.
r = await cli("POST", "/requests", { ...base, title: "Chauffe-eau en panne", lat: 4.0205, lng: 9.6950 });
const req2 = r.data.request.id;
r = await pro("POST", `/requests/${req2}/accept`, { scheduledAt: "2027-03-02T09:00:00Z", priceMinor: 20000 });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await pro("GET", `/requests/${req2}`);
const bookingId = r.data.booking.id;
assert.equal(r.data.booking.status, "accepted");
r = await cli("POST", `/bookings/${bookingId}/on-the-way`, {});
assert.equal(r.status, 403, "seul le professionnel signale son départ");
r = await pro("POST", `/bookings/${bookingId}/on-the-way`, { etaMinutes: 25 });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await cli("GET", `/requests/${req2}`);
assert.equal(r.data.booking.status, "on_the_way");
assert.equal(r.data.booking.etaMinutes, 25);
assert.ok(r.data.booking.onTheWayAt);
r = await cli("GET", "/me/notifications");
assert.ok(r.data.notifications.some((n) => n.type === "booking.on_the_way" && /25 min/.test(n.body)));
r = await pro("POST", `/bookings/${bookingId}/on-the-way`, {});
assert.equal(r.status, 409, "déjà en route");
r = await pro("GET", "/requests?as=pro");
assert.equal(r.data.requests.find((x) => x.id === req2).bookingStatus, "on_the_way");
r = await pro("GET", "/me/pro/home");
assert.ok(r.data.counts.activeJobs >= 1, "commande en route comptée comme active");
r = await pro("POST", `/bookings/${bookingId}/arrived`);
assert.equal(r.status, 200);
r = await cli("GET", `/requests/${req2}`);
assert.equal(r.data.booking.status, "arrived");
assert.ok(r.data.booking.arrivedAt);
assert.deepEqual(r.data.booking.history.map((h) => h.to), ["accepted", "on_the_way", "arrived"]);
r = await cli("POST", `/bookings/${bookingId}/pay`);
assert.notEqual(r.data.error, "booking_not_payable", "paiement possible une fois le professionnel sur place");
r = await pro("POST", `/bookings/${bookingId}/start`);
assert.equal(r.status, 200);
r = await pro("POST", `/bookings/${bookingId}/complete`, {});
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await cli("GET", `/requests/${req2}`);
assert.equal(r.data.booking.status, "completed");
step("intervention programmée, en route (heure estimée), arrivé, en cours, terminée");

// Lot 5 : revenus (jour, semaine, mois, total), en attente, payé, commission et net, séries.
r = await pro("GET", "/pro/earnings");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.currency, "XAF");
assert.equal(r.data.summary.awaitingConfirmationMinor, 20000, "terminée, en attente de la confirmation du client");
assert.equal(r.data.summary.today.revenueMinor, 0);
r = await cli("POST", `/bookings/${bookingId}/confirm`);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await pro("GET", "/pro/earnings");
const e = r.data;
for (const k of ["today", "week", "month", "total"]) {
  assert.equal(e.summary[k].revenueMinor, 20000, k);
  assert.equal(e.summary[k].jobs, 1, k);
}
assert.equal(e.summary.awaitingConfirmationMinor, 0);
assert.equal(e.summary.cashMinor, 20000, "payée hors portefeuille");
assert.equal(e.summary.walletMinor, 0);
assert.ok(e.summary.total.commissionMinor >= 0 && e.summary.total.commissionMinor < 20000);
assert.equal(e.daily.length, 30);
assert.equal(e.daily.at(-1).revenueMinor, 20000);
assert.equal(e.monthly.length, 12);
assert.equal(e.monthly.at(-1).revenueMinor, 20000);
const job = e.recent.find((x) => x.id === bookingId);
assert.equal(job.status, "confirmed");
assert.equal(job.priceMinor, 20000);
assert.equal(job.commissionMinor, e.summary.total.commissionMinor);
r = await cli("GET", "/pro/earnings");
assert.equal(r.status, 404, "réservé aux professionnels");
step("revenus : jour, semaine, mois, total, en attente, espèces, commission, séries 30 jours et 12 mois");

// Annulation possible pendant le trajet, avec motif.
r = await cli("POST", "/requests", { ...base, title: "Prise électrique" });
const req3 = r.data.request.id;
await pro("POST", `/requests/${req3}/accept`, { scheduledAt: "2027-03-03T09:00:00Z" });
r = await pro("GET", `/requests/${req3}`);
const booking3 = r.data.booking.id;
assert.equal(r.data.request.clientLat, null, "sans position partagée");
await pro("POST", `/bookings/${booking3}/on-the-way`, {});
r = await cli("POST", `/bookings/${booking3}/cancel`, { reason: "Je ne suis plus chez moi." });
assert.equal(r.status, 200);
r = await pro("GET", `/requests/${req3}`);
assert.equal(r.data.booking.status, "cancelled");
step("annulation pendant le trajet, avec motif");

// Lot 6 : réputation (taux de réponse, d'acceptation, d'annulation, ponctualité, avis non modifiables).
r = await cli("POST", `/bookings/${bookingId}/review`, { rating: 5, comment: "Rapide et soigneux." });
assert.equal(r.status, 201, JSON.stringify(r.data));
const reviewId = r.data.review.id;
r = await pro("GET", "/me/pro/reputation");
assert.equal(r.status, 200, JSON.stringify(r.data));
let rep = r.data.reputation;
assert.equal(rep.requests.received, 3);
assert.equal(rep.requests.answered, 3);
assert.equal(rep.requests.accepted, 2);
assert.equal(rep.requests.declined, 1);
assert.equal(rep.rates.response, 100);
assert.equal(rep.rates.acceptance, 66.7);
assert.ok(rep.requests.medianResponseMinutes >= 0);
assert.equal(rep.jobs.total, 2);
assert.equal(rep.jobs.cancelledByClient, 1, "annulé par le client : ne compte pas contre le pro");
assert.equal(rep.jobs.cancelledByPro, 0);
assert.equal(rep.rates.cancellation, 0);
assert.equal(rep.rates.punctuality, 100, "arrivé avant l'heure prévue");
assert.equal(rep.rating.avg, 5);
assert.equal(rep.rating.distribution["5"], 1);
assert.equal(rep.reliability, null, "pas d'indice avant 3 rendez-vous");
assert.equal(r.data.reviews[0].comment, "Rapide et soigneux.");
// Un rendez-vous annulé par le pro fait baisser la fiabilité.
r = await cli("POST", "/requests", { ...base, title: "Prise à changer" });
const req4 = r.data.request.id;
await pro("POST", `/requests/${req4}/accept`, { scheduledAt: "2027-03-04T09:00:00Z" });
r = await pro("GET", `/requests/${req4}`);
r = await pro("POST", `/bookings/${r.data.booking.id}/cancel`, { reason: "Empêchement de dernière minute." });
assert.equal(r.status, 200);
r = await pro("GET", "/me/pro/reputation");
rep = r.data.reputation;
assert.equal(rep.jobs.cancelledByPro, 1);
assert.equal(rep.rates.cancellation, 33.3);
assert.ok(rep.reliability > 0 && rep.reliability < 100, `indice ${rep.reliability}`);
// Le pro répond à l'avis mais ne peut ni le modifier ni le supprimer.
r = await pro("POST", `/reviews/${reviewId}/reply`, { reply: "Merci pour votre confiance." });
assert.equal(r.status, 200);
r = await pro("PATCH", `/reviews/${reviewId}`, { rating: 1 });
assert.ok(r.status === 404 || r.status === 405, "aucune route de modification d'avis");
r = await pro("DELETE", `/reviews/${reviewId}`);
assert.ok(r.status === 404 || r.status === 405, "aucune route de suppression d'avis");
r = await other("POST", `/reviews/${reviewId}/reply`, { reply: "Je réponds à la place." });
assert.equal(r.status, 404, "un autre compte ne répond pas à la place du pro");
r = await cli("GET", `/pros/${slug}`);
assert.equal(r.data.pro.reviews[0].rating, 5);
assert.equal(r.data.pro.reviews[0].proReply, "Merci pour votre confiance.");
r = await cli("GET", "/me/pro/reputation");
assert.equal(r.status, 404, "réservé au professionnel");
step("réputation : réponse, acceptation, annulation, ponctualité, fiabilité, avis non modifiables");

console.log("NOHIVO PRO lots 4 à 6 : tous les tests passent.");
