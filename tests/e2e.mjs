// Parcours de bout en bout contre une instance lancée (wrangler dev).
// Usage : node tests/e2e.mjs http://localhost:8787 [commande SQL pour promouvoir un admin]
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
    return { status: res.status, data, headers: res.headers };
  };
}

const step = (name) => console.log("  ok -", name);
const pro = client();
const admin = client();
const visitor = client();

// Catalogue et villes
const cat = await visitor("GET", "/ref/catalog?lang=fr");
assert.equal(cat.status, 200);
assert.ok(cat.data.categories.length >= 14);
const electricien = cat.data.categories.flatMap((c) => c.trades).find((t) => t.slug === "electricien-batiment");
step(`catalogue : ${cat.data.categories.length} catégories`);
const cities = await visitor("GET", "/ref/countries/CM/cities");
const douala = cities.data.cities.find((c) => c.slug === "douala");
assert.ok(douala);
const sugg = await visitor("GET", "/ref/trades/suggest?q=electri&lang=fr");
assert.ok(sugg.data.trades.length > 0);
step("suggestion de métiers");

// Inscription d'un professionnel
let r = await pro("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Paul", lastName: "Ngono", email: `paul${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id, accountType: "pro" });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.ok(r.data.user.roles.includes("pro"));
step("inscription pro");
r = await pro("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "X", lastName: "Y", email: `paul${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" });
assert.equal(r.status, 409);
step("e-mail en double refusé");

// L'adresse est confirmée à l'inscription (code renvoyé en développement et confirmé par le client de test).
r = await pro("GET", "/auth/me");
assert.ok(r.data.user.emailVerifiedAt);
r = await pro("POST", "/auth/verify-email/request");
assert.equal(r.status, 200);
assert.equal(r.data.alreadyVerified, true);
step("e-mail vérifié à l'inscription");

// Profil
r = await pro("PUT", "/me/pro", { displayName: "Paul Électricité", kind: "artisan", headline: "Dépannage électrique 7j/7", bio: "10 ans d'expérience en installation et dépannage électrique.", yearsExperience: 10, cityId: douala.id, lat: 4.0483, lng: 9.7043, travelRadiusKm: 15, offersHomeService: true, offersWorkshopService: true, workshopAddress: "Akwa, rue Joss", publicPhone: "+237690000001", neighborhood: "Akwa", spokenLanguages: ["fr", "dua"], birthDate: "1988-04-12" });
assert.equal(r.status, 200, JSON.stringify(r.data));
const slug = r.data.slug;
r = await pro("PUT", "/me/pro/trades", { trades: [{ tradeId: electricien.id, isPrimary: true }] });
assert.equal(r.status, 200);
r = await pro("PUT", "/me/pro/prices", { prices: [{ label: "Diagnostic", unit: "fixed", amountMinor: 5000 }, { label: "Installation", unit: "on_quote" }] });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await pro("PUT", "/me/pro/availability", { slots: [{ weekday: 1, start: "08:00", end: "18:00" }] });
assert.equal(r.status, 200);
step("profil, métiers, tarifs, horaires");

// Publication impossible sans être vérifié ? Non : publication libre, badge réservé aux dossiers validés.
r = await pro("POST", "/me/pro/submit-verification");
assert.equal(r.status, 422);
assert.equal(r.data.error, "pro_file_incomplete");
assert.deepEqual(r.data.missing, ["avatar", "identity"]);
r = await pro("GET", "/me/pro/checklist");
assert.equal(r.status, 200);
assert.equal(r.data.complete, false);
assert.equal(r.data.items.find((i) => i.key === "prices").done, true);
step("dossier incomplet : photo de profil et pièce d'identité manquantes");
const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
let fd = new FormData();
fd.set("file", new Blob([png], { type: "image/png" }), "cni.png");
fd.set("kind", "identity");
r = await pro("POST", "/me/pro/documents", fd, true);
assert.equal(r.status, 201, JSON.stringify(r.data));
const docId = r.data.document.id;
fd = new FormData();
fd.set("file", new Blob([png], { type: "image/png" }), "chantier.png");
r = await pro("POST", "/me/pro/photos", fd, true);
assert.equal(r.status, 201);
const photoKey = r.data.photo.objectKey;
const photo = await fetch(`${BASE}/files/${photoKey}`);
assert.equal(photo.status, 200);
const privateTry = await fetch(`${BASE}/files/private/documents/x`);
assert.equal(privateTry.status, 404);
step("documents privés et photos publiques");

fd = new FormData();
fd.set("file", new Blob([png], { type: "image/png" }), "visage.png");
r = await pro("POST", "/me/pro/avatar", fd, true);
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal((await fetch(`${BASE}/files/${r.data.avatarKey}`)).status, 200);
r = await pro("GET", "/me/pro/checklist");
assert.equal(r.data.complete, true, JSON.stringify(r.data));
step("photo de profil : dossier complet");

r = await pro("POST", "/me/pro/submit-verification");
assert.equal(r.status, 200);
r = await pro("POST", "/me/pro/publish", { published: true });
assert.equal(r.status, 200);
step("dossier soumis, profil publié");

// NOHIVO PRO : un professionnel n'est visible des clients qu'après l'approbation de son compte.
r = await visitor("GET", `/pros/search?trade=electricien-batiment&city=${douala.id}`);
assert.ok(!r.data.results.some((p) => p.slug === slug), "pro masqué avant approbation");
r = await visitor("GET", `/pros/${slug}`);
assert.equal(r.status, 404, "page publique masquée avant approbation");
r = await pro("GET", `/pros/${slug}`);
assert.equal(r.status, 200, "le pro voit sa propre page");
const proId = r.data.id ?? r.data.pro?.id;
let hit = { id: proId };
step("masqué des clients avant approbation");

// Administrateur
r = await admin("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Admin", lastName: "Nohivo", email: `admin${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" });
assert.equal(r.status, 201);
r = await admin("GET", "/admin/stats");
assert.equal(r.status, 403);
execSync(`psql "${PSQL}" -q -c "UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'admin${stamp}@exemple.cm'"`);
r = await admin("GET", "/admin/stats");
assert.equal(r.status, 200);
step("accès admin limité au rôle");

r = await admin("POST", `/admin/verifications/${hit.id}/decision`, { decision: "approved" });
assert.equal(r.status, 422, "badge refusé tant que la pièce n'est pas validée");
const file = await fetch(`${BASE}/api/v1/admin/documents/${docId}/file`, { headers: {} });
assert.equal(file.status, 401);
r = await admin("POST", `/admin/documents/${docId}/review`, { status: "approved" });
assert.equal(r.status, 200);
r = await admin("POST", `/admin/verifications/${hit.id}/decision`, { decision: "approved" });
assert.equal(r.status, 200);
step("validation du dossier");

r = await visitor("GET", `/pros/search?lat=4.05&lng=9.70&radiusKm=10&verified=1`);
hit = r.data.results.find((p) => p.slug === slug);
assert.ok(hit && hit.verified && hit.distanceKm !== null);
step(`recherche géolocalisée : ${hit.distanceKm} km, badge vérifié`);

r = await visitor("GET", `/pros/${slug}?lang=en`);
assert.equal(r.status, 200);
assert.equal(r.data.pro.trades[0].name, "Building electrician");
assert.equal(r.data.pro.userId, undefined);
step("profil public traduit");

r = await pro("GET", "/me/notifications");
assert.ok(r.data.notifications.some((n) => n.type === "verification.approved"));
r = await admin("GET", "/admin/audit");
assert.ok(r.data.entries.some((e) => e.action === "pro.verification_approved"));
step("notification et journal d'audit");

r = await admin("POST", "/admin/trades", { categoryId: cat.data.categories[0].id, names: { fr: `Métier test ${stamp}`, en: `Test trade ${stamp}` } });
assert.equal(r.status, 201);
r = await admin("POST", "/admin/commission-rules", { countryCode: "CM", flatMinor: 2000, location: "at_home" });
assert.equal(r.status, 201);
step("gestion du catalogue et des commissions");

// Cross-site
const cs = await fetch(BASE + "/api/v1/auth/logout", { method: "POST", headers: { Origin: "https://attaquant.example" } });
assert.equal(cs.status, 403);
step("requête d'un autre site refusée");

r = await pro("POST", "/auth/logout");
r = await pro("GET", "/auth/me");
assert.equal(r.data.user, null);
r = await pro("POST", "/auth/login", { identifier: `PAUL${stamp}@exemple.cm`, password: "mauvais" });
assert.equal(r.status, 401);
r = await pro("POST", "/auth/login", { identifier: `PAUL${stamp}@exemple.cm`, password: "motdepasse1" });
assert.equal(r.status, 200);
step("déconnexion et reconnexion");



/* ---------------- Demandes, devis, réservations ---------------- */
const cli = client();
r = await cli("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Awa", lastName: "Bella", email: `awa${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
assert.equal(r.status, 201);
r = await cli("POST", "/requests", { proSlug: slug, tradeId: electricien.id, location: "at_home", cityId: douala.id, title: "Panne de courant", description: "Plus de courant dans la cuisine depuis hier.", wantsQuote: true });
assert.equal(r.status, 422, "adresse requise à domicile");
r = await cli("POST", "/requests", { proSlug: slug, tradeId: electricien.id, location: "at_home", cityId: douala.id, address: "Bonapriso, rue 1.234", title: "Panne de courant", description: "Plus de courant dans la cuisine depuis hier.", wantsQuote: true, preferredDate: "2027-01-10" });
assert.equal(r.status, 201, JSON.stringify(r.data));
const reqId = r.data.request.id;
fd = new FormData();
fd.append("file", new Blob([png], { type: "image/png" }), "panne.png");
r = await cli("POST", `/requests/${reqId}/photos`, fd, true);
assert.equal(r.status, 201);
const photoId = r.data.photo.id;
r = await visitor("GET", `/requests/${reqId}`);
assert.equal(r.status, 401);
r = await admin("GET", `/requests/${reqId}`);
assert.equal(r.status, 404, "demande invisible pour un tiers");
step("demande avec photo, privée");

r = await pro("GET", "/requests?as=pro");
assert.ok(r.data.requests.some((x) => x.id === reqId));
r = await pro("GET", `/requests/${reqId}/photos/${photoId}`);
assert.equal(r.status, 200);
r = await pro("POST", `/requests/${reqId}/quotes`, { amountMinor: 25000, message: "Remplacement du disjoncteur" });
assert.equal(r.status, 201);
const quoteId = r.data.quote.id;
r = await cli("GET", `/requests/${reqId}`);
assert.equal(r.data.request.status, "quoted");
assert.equal(r.data.quotes[0].amountMinor, 25000);
r = await cli("POST", `/quotes/${quoteId}/accept`, { scheduledAt: "2020-01-01T10:00:00Z" });
assert.equal(r.status, 422, "date passée refusée");
r = await cli("POST", `/quotes/${quoteId}/accept`, { scheduledAt: "2027-01-10T09:00:00+01:00" });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await cli("GET", `/requests/${reqId}`);
const bookingId = r.data.booking.id;
assert.equal(r.data.booking.status, "accepted");
assert.equal(r.data.booking.priceMinor, 25000);
step("devis envoyé, accepté, rendez-vous fixé");

r = await cli("POST", `/bookings/${bookingId}/review`, { rating: 5 });
assert.equal(r.status, 409, "avis impossible avant confirmation");
r = await cli("POST", `/bookings/${bookingId}/start`);
assert.equal(r.status, 403);
r = await pro("POST", `/bookings/${bookingId}/start`);
assert.equal(r.status, 200);
r = await pro("POST", `/bookings/${bookingId}/complete`, {});
assert.equal(r.status, 200);
assert.equal((await cli("GET", "/auth/me")).data.user.activatedAt, null);
r = await cli("POST", `/bookings/${bookingId}/confirm`);
assert.equal(r.status, 200);
// Première prestation confirmée : l'identifiant du client devient actif.
assert.ok((await cli("GET", "/auth/me")).data.user.activatedAt);
r = await cli("POST", `/bookings/${bookingId}/confirm`);
assert.equal(r.status, 409);
r = await pro("GET", `/requests/${reqId}`);
assert.equal(r.data.booking.status, "confirmed");
assert.equal(r.data.booking.commission.amountMinor, 2500, "grille électricité Cameroun");
assert.deepEqual(r.data.booking.history.map((h) => h.to), ["accepted", "in_progress", "completed", "confirmed"]);
step("intervention commencée, terminée, confirmée, commission 2 500 FCFA");

r = await cli("POST", `/bookings/${bookingId}/review`, { rating: 4, comment: "Travail propre et rapide." });
assert.equal(r.status, 201);
const reviewId = r.data.review.id;
r = await cli("POST", `/bookings/${bookingId}/review`, { rating: 1 });
assert.equal(r.status, 409);
r = await pro("POST", `/reviews/${reviewId}/reply`, { reply: "Merci pour votre confiance." });
assert.equal(r.status, 200);
r = await visitor("GET", `/pros/${slug}`);
assert.equal(r.data.pro.ratingCount, 1);
assert.equal(r.data.pro.ratingAvg, 4);
assert.equal(r.data.pro.completedJobs, 1);
assert.equal(r.data.pro.reviews[0].proReply, "Merci pour votre confiance.");
step("avis réservé au client confirmé, réponse du pro, note publique");

r = await pro("GET", "/pro/earnings");
assert.equal(r.data.commissions[0].status, "due");
r = await admin("GET", "/admin/commissions?status=due");
const cm = r.data.commissions.find((x) => x.proSlug === slug);
assert.ok(cm);
r = await admin("POST", `/admin/commissions/${cm.id}/settle`, { action: "paid" });
assert.equal(r.status, 422);
r = await admin("POST", `/admin/commissions/${cm.id}/settle`, { action: "paid", method: "orange_money", reference: "OM123" });
assert.equal(r.status, 200);
r = await pro("GET", "/pro/earnings");
assert.equal(r.data.commissions[0].status, "paid");
step("commission due puis encaissée par l'administration");

// Seconde demande : acceptation directe, réclamation, arbitrage
r = await cli("POST", "/requests", { proSlug: slug, tradeId: electricien.id, location: "at_workshop", cityId: douala.id, title: "Rallonge à réparer", description: "La rallonge ne fonctionne plus du tout." });
const req2 = r.data.request.id;
r = await pro("POST", `/requests/${req2}/accept`, { scheduledAt: "2027-02-01T10:00:00Z", priceMinor: 3000 });
assert.equal(r.status, 200);
r = await cli("GET", `/requests/${req2}`);
const booking2 = r.data.booking.id;
r = await cli("POST", `/bookings/${booking2}/dispute`, { reason: "no_show", description: "Le professionnel n'était pas présent à l'atelier." });
assert.equal(r.status, 201);
r = await admin("GET", "/admin/disputes");
const dispute = r.data.disputes.find((d) => d.bookingId === booking2);
assert.ok(dispute && dispute.previousStatus === "accepted");
r = await admin("POST", `/admin/disputes/${dispute.id}`, { status: "resolved", resolution: "Rendez-vous annulé, aucun frais.", bookingOutcome: "cancelled" });
assert.equal(r.status, 200);
r = await cli("GET", `/requests/${req2}`);
assert.equal(r.data.booking.status, "cancelled");
assert.equal(r.data.booking.dispute.status, "resolved");
step("réclamation ouverte puis arbitrée");

// Signalement et modération d'un avis
r = await cli("POST", "/reports", { entityType: "pro", entityId: hit.id, reason: "spam" });
assert.equal(r.status, 201);
r = await admin("GET", "/admin/reports");
assert.ok(r.data.reports.some((x) => x.entityId === hit.id));
r = await admin("POST", `/admin/reviews/${reviewId}/visibility`, { hidden: true });
assert.equal(r.status, 200);
r = await visitor("GET", `/pros/${slug}`);
assert.equal(r.data.pro.ratingCount, 0);
await admin("POST", `/admin/reviews/${reviewId}/visibility`, { hidden: false });
step("signalement et masquage d'un avis");

/* ---------------- Messagerie ---------------- */
r = await cli("POST", "/conversations", { proSlug: slug });
assert.equal(r.status, 200);
const convId = r.data.conversation.id;
r = await cli("POST", "/conversations", { proSlug: slug });
assert.equal(r.data.conversation.id, convId, "une seule conversation par paire");
r = await cli("POST", `/conversations/${convId}/messages`, { body: "Bonjour, êtes-vous disponible samedi ?" });
assert.equal(r.status, 201);
fd = new FormData();
fd.append("body", "Voici la prise");
fd.append("file", new Blob([png], { type: "image/png" }), "prise.png");
r = await cli("POST", `/conversations/${convId}/messages`, fd, true);
assert.equal(r.status, 201);
const msgId = r.data.message.id;
r = await pro("GET", "/conversations/unread");
assert.equal(r.data.unread, 2);
r = await pro("GET", `/conversations/${convId}`);
assert.equal(r.data.messages.length, 2);
assert.equal(r.data.messages[0].mine, false);
r = await pro("GET", `/messages/${msgId}/attachment`);
assert.equal(r.status, 200);
r = await admin("GET", `/conversations/${convId}`);
assert.equal(r.status, 404);
r = await pro("POST", `/conversations/${convId}/messages`, { body: "Oui, à partir de 9 h." });
r = await pro("GET", "/conversations/unread");
assert.equal(r.data.unread, 0);
r = await cli("GET", "/me/notifications");
assert.equal(r.data.notifications.filter((n) => n.type === "message.new").length, 1);
step("messagerie avec photo, accès limité aux participants");

// Fichiers et messages vocaux
fd = new FormData();
fd.append("file", new Blob(["%PDF-1.4 devis"], { type: "application/pdf" }), "devis-salle-de-bain.pdf");
r = await cli("POST", `/conversations/${convId}/messages`, fd, true);
assert.equal(r.status, 201);
assert.equal(r.data.message.kind, "file");
assert.equal(r.data.message.attachmentName, "devis-salle-de-bain.pdf");
const pdfId = r.data.message.id;
r = await pro("GET", `/messages/${pdfId}/attachment`);
assert.equal(r.status, 200);
assert.match(r.headers.get("content-disposition"), /attachment/);
fd = new FormData();
fd.append("file", new Blob(["PK"], { type: "" }), "plans.docx");
r = await cli("POST", `/conversations/${convId}/messages`, fd, true);
assert.equal(r.status, 201, "type deduit de l'extension");
assert.equal(r.data.message.attachmentType, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
fd = new FormData();
fd.append("file", new Blob(["<script>alert(1)</script>"], { type: "text/html" }), "page.html");
r = await cli("POST", `/conversations/${convId}/messages`, fd, true);
assert.equal(r.status, 422, "HTML refuse");
fd = new FormData();
fd.append("file", new Blob([new Uint8Array(64)], { type: "audio/webm;codecs=opus" }), "message-vocal.webm");
fd.append("duration", "7");
r = await pro("POST", `/conversations/${convId}/messages`, fd, true);
assert.equal(r.status, 201);
assert.equal(r.data.message.kind, "audio");
assert.equal(r.data.message.durationSec, 7);
r = await cli("GET", `/messages/${r.data.message.id}/attachment`);
assert.equal(r.status, 200);
assert.equal(r.headers.get("content-type"), "audio/webm");
r = await cli("GET", "/conversations");
assert.equal(r.data.conversations[0].previewKind, "audio");
step("fichiers (PDF, Word) et message vocal, HTML refuse");

// Appels : sonnerie, reponse, fin, historique
const offer = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n";
r = await cli("GET", "/calls/ice-servers");
assert.ok(r.data.iceServers.length >= 1);
r = await cli("POST", `/conversations/${convId}/calls`, { video: true, offer });
assert.equal(r.status, 201);
const callId = r.data.call.id;
r = await pro("GET", "/conversations/unread");
assert.equal(r.data.call.id, callId, "appel entrant visible");
assert.equal(r.data.call.video, true);
r = await admin("GET", `/calls/${callId}`);
assert.equal(r.status, 404, "appel prive");
r = await cli("POST", `/calls/${callId}/answer`, { answer: offer });
assert.equal(r.status, 403, "seul l'appele repond");
r = await pro("GET", `/calls/${callId}`);
assert.equal(r.data.call.offer, offer);
r = await pro("POST", `/calls/${callId}/answer`, { answer: offer });
assert.equal(r.status, 200);
r = await cli("GET", `/calls/${callId}`);
assert.equal(r.data.call.status, "active");
assert.equal(r.data.call.answer, offer);
r = await pro("POST", `/calls/${callId}/ice`, { candidates: [{ candidate: "candidate:1 1 udp 1 127.0.0.1 9 typ host", sdpMid: "0", sdpMLineIndex: 0 }] });
assert.equal(r.status, 200);
r = await cli("POST", `/calls/${callId}/end`);
assert.equal(r.data.status, "ended");
r = await pro("POST", `/calls/${callId}/end`);
assert.equal(r.data.status, "ended", "fin idempotente");
// Appel sans reponse : manque, notification a l'appele
r = await cli("POST", `/conversations/${convId}/calls`, { video: false, offer });
const missedId = r.data.call.id;
r = await cli("POST", `/calls/${missedId}/end`);
assert.equal(r.data.status, "missed");
// Appel refuse
r = await cli("POST", `/conversations/${convId}/calls`, { video: false, offer });
r = await pro("POST", `/calls/${r.data.call.id}/end`);
assert.equal(r.data.status, "declined");
r = await pro("GET", `/conversations/${convId}`);
const callMsgs = r.data.messages.filter((m) => m.kind === "call");
assert.deepEqual(callMsgs.map((m) => m.callStatus), ["ended", "missed", "declined"]);
assert.equal(callMsgs[0].callVideo, true);
assert.ok(callMsgs[0].durationSec >= 0);
r = await pro("GET", "/me/notifications");
assert.ok(r.data.notifications.some((n) => n.type === "call.missed"));
r = await pro("GET", "/conversations/unread");
assert.equal(r.data.call, null);
step("appels audio et video : sonnerie, reponse, manque, refus, historique");
/* ---------------- Espace entreprise ---------------- */
const yaounde = cities.data.cities.find((c) => c.slug === "yaounde");
r = await pro("PUT", "/me/company", { name: `Paul Électricité SARL ${stamp}`, description: "Installations et dépannages", phone: "+237690000002" });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await pro("POST", "/me/company/branches", { name: "Agence de Yaoundé", cityId: yaounde.id, address: "Bastos, avenue 1", isWorkshop: true });
assert.equal(r.status, 201);
r = await visitor("GET", `/pros/search?city=${yaounde.id}&trade=electricien-batiment`);
assert.ok(r.data.results.some((p) => p.slug === slug), "trouvé via son agence");
r = await visitor("GET", `/pros/${slug}`);
assert.equal(r.data.pro.branches[0].name, "Agence de Yaoundé");
assert.ok(r.data.pro.companyName.startsWith("Paul Électricité SARL"));
step("entreprise, agence et recherche par agence");

const tech = client();
r = await tech("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Jean", lastName: "Tech", email: `jean${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
const techId = r.data.user.id;
r = await pro("POST", "/me/company/members", { identifier: `inconnu${stamp}@exemple.cm`, role: "technician" });
assert.equal(r.status, 404);
r = await pro("POST", "/me/company/members", { identifier: `JEAN${stamp}@exemple.cm`, role: "technician" });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await tech("GET", "/me/company");
assert.equal(r.data.role, "technician");

r = await cli("POST", "/requests", { proSlug: slug, tradeId: electricien.id, location: "at_home", cityId: douala.id, address: "Akwa", title: "Installation lustre", description: "Installer un lustre dans le salon." });
const req3 = r.data.request.id;
r = await tech("GET", `/requests/${req3}`);
assert.equal(r.status, 404, "technicien sans affectation");
r = await pro("POST", `/requests/${req3}/accept`, { scheduledAt: "2027-03-01T10:00:00Z", priceMinor: 10000 });
r = await pro("GET", `/requests/${req3}`);
const booking3 = r.data.booking.id;
assert.ok(r.data.team.some((m) => m.id === techId));
r = await tech("POST", `/me/company/bookings/${booking3}/assign`, { memberId: techId });
assert.equal(r.status, 403, "un technicien n'affecte pas");
r = await pro("POST", `/me/company/bookings/${booking3}/assign`, { memberId: techId });
assert.equal(r.status, 200);
r = await tech("GET", "/requests?as=pro");
assert.ok(r.data.requests.some((x) => x.id === req3));
r = await tech("POST", `/bookings/${booking3}/start`);
assert.equal(r.status, 200);
r = await tech("POST", `/bookings/${booking3}/complete`, {});
assert.equal(r.status, 200);
r = await tech("GET", "/me/company/activity");
assert.ok(r.data.bookings.every((b) => b.assignedMemberId === techId));
r = await pro("GET", "/me/company/activity");
assert.ok(r.data.stats[0].confirmed >= 1);
assert.ok(r.data.perMember.some((m) => m.id === techId));
r = await tech("GET", "/me/notifications");
assert.ok(r.data.notifications.some((n) => n.type === "company.assigned"));
step("équipe, affectation au technicien, suivi et statistiques");

console.log("\nTous les tests sont passés.");
