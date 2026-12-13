// NOHIVO PRO, lots 1 à 3 : accueil de l'application des professionnels, huit statuts de compte,
// examen et demande de documents par l'administrateur, visibilité réservée aux comptes approuvés.
// Usage : PSQL_URL=postgres://... node tests/nohivo-pro.mjs http://localhost:8787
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
const admin = client();
const visitor = client();

const cat = await visitor("GET", "/ref/catalog?lang=fr");
const plombier = cat.data.categories.flatMap((c) => c.trades)[0];
const cities = await visitor("GET", "/ref/countries/CM/cities");
const douala = cities.data.cities.find((c) => c.slug === "douala");

// Inscription : identifiant PR, profil, statut « Inscription incomplète ».
let r = await pro("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Awa", lastName: "Mbarga", email: `awa${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id, accountType: "pro" });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await pro("GET", "/me/pro/home");
assert.equal(r.status, 200);
assert.equal(r.data.profile, null, "pas encore de profil");
const profile = { displayName: `Awa Plomberie ${stamp}`, kind: "artisan", headline: "Plomberie et sanitaire", bio: "Installation et dépannage de plomberie depuis huit ans, à domicile.", yearsExperience: 8, cityId: douala.id, travelRadiusKm: 12, offersHomeService: true, offersWorkshopService: false };
r = await pro("PUT", "/me/pro", profile);
assert.equal(r.status, 200, JSON.stringify(r.data));
const slug = r.data.slug;

// Lot 2 : date de naissance, quartier, langues parlées.
r = await pro("GET", "/me/pro/checklist");
assert.ok(r.data.missing.includes("personal"), "date de naissance et langues obligatoires");
assert.ok(r.data.missing.includes("location"), "quartier obligatoire");
const minor = new Date(Date.now() - 16 * 365.25 * 864e5).toISOString().slice(0, 10);
r = await pro("PUT", "/me/pro", { ...profile, birthDate: minor });
assert.equal(r.status, 422);
assert.equal(r.data.error, "pro_must_be_adult");
r = await pro("PUT", "/me/pro", { ...profile, birthDate: "1990-02-30" });
assert.equal(r.data.error, "birth_date_invalid");
r = await pro("PUT", "/me/pro", { ...profile, birthDate: "1991-06-15", neighborhood: "Bonamoussadi", spokenLanguages: ["fr", "en", "dua", "fr"] });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await pro("GET", "/me/pro");
assert.equal(r.data.account.birthDate, "1991-06-15");
assert.equal(r.data.profile.neighborhood, "Bonamoussadi");
assert.deepEqual(r.data.profile.spokenLanguages, ["fr", "en", "dua"]);
// Un enregistrement sans ces champs ne les efface pas.
r = await pro("PUT", "/me/pro", profile);
r = await pro("GET", "/me/pro");
assert.equal(r.data.profile.neighborhood, "Bonamoussadi");
assert.equal(r.data.account.birthDate, "1991-06-15");
r = await pro("GET", "/me/pro/checklist");
assert.ok(!r.data.missing.includes("personal") && !r.data.missing.includes("location"));
step("date de naissance (18 ans minimum), quartier et langues parlées");

// Téléphone confirmé par code SMS (en développement, le code revient dans la réponse).
r = await pro("GET", "/me/phone");
assert.equal(r.data.verified, false);
assert.equal(r.data.smsAvailable, false, "aucun opérateur SMS configuré en local");
assert.equal(r.data.canVerify, true);
const myPhone = `+2376${String(stamp).slice(-8)}`;
r = await pro("POST", "/me/phone/verify/request", { phone: myPhone });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.match(r.data.devCode, /^\d{6}$/);
const otp = r.data.devCode;
r = await pro("POST", "/me/phone/verify/request", { phone: myPhone });
assert.equal(r.status, 429, "un code par minute");
r = await pro("POST", "/me/phone/verify/complete", { code: otp === "000000" ? "111111" : "000000" });
assert.equal(r.status, 422);
r = await pro("POST", "/me/phone/verify/complete", { code: otp });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await pro("GET", "/me/phone");
assert.equal(r.data.verified, true);
assert.equal(r.data.phone, myPhone);
r = await pro("GET", "/me/pro/checklist");
assert.equal(r.data.items.find((i) => i.key === "phone").done, true);
step("téléphone confirmé par code SMS");
await pro("PUT", "/me/pro/trades", { trades: [{ tradeId: plombier.id, isPrimary: true }] });
await pro("PUT", "/me/pro/availability", { slots: [{ weekday: 2, start: "08:00", end: "17:00" }] });
await pro("POST", "/me/pro/publish", { published: true });
r = await pro("GET", "/me/pro/home");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.match(r.data.memberId, /^PR\d{5,}$/);
assert.equal(r.data.accountStatus, "incomplete");
assert.deepEqual(Object.keys(r.data.counts).sort(), ["activeJobs", "doneJobs", "newRequests", "unreadMessages"]);
assert.equal(r.data.month.currency, "XAF");
const memberId = r.data.memberId;
step(`accueil NOHIVO PRO : ${memberId}, inscription incomplète`);

// Publié mais non approuvé : invisible des clients.
r = await visitor("GET", `/pros/${slug}`);
assert.equal(r.status, 404);
r = await visitor("GET", `/pros/search?city=${douala.id}`);
assert.ok(!r.data.results.some((p) => p.slug === slug));
r = await visitor("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Cli", lastName: "Ent", email: `client${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" });
r = await visitor("POST", "/requests", { proSlug: slug, tradeId: plombier.id, cityId: douala.id, location: "at_home", address: "Bonapriso", title: "Fuite", description: "Fuite sous l'évier de la cuisine." });
assert.equal(r.status, 404, "aucune commande possible avant approbation");
r = await visitor("POST", "/conversations", { proSlug: slug });
assert.equal(r.status, 404, "aucun message possible avant approbation");
step("profil publié mais masqué des clients avant approbation");

// Documents soumis.
const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
let fd = new FormData();
fd.set("file", new Blob([png], { type: "image/png" }), "cni.png");
fd.set("kind", "identity");
r = await pro("POST", "/me/pro/documents", fd, true);
assert.equal(r.status, 201, JSON.stringify(r.data));
const docId = r.data.document.id;
r = await pro("GET", "/me/pro/checklist");
assert.equal(r.data.accountStatus, "documents_submitted");
step("documents soumis");

fd = new FormData();
fd.set("file", new Blob([png], { type: "image/png" }), "visage.png");
r = await pro("POST", "/me/pro/avatar", fd, true);
assert.equal(r.status, 201);
r = await pro("POST", "/me/pro/submit-verification");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.accountStatus, "pending_review");
r = await pro("GET", "/me/pro/home");
assert.equal(r.data.accountStatus, "pending_review");
assert.ok(r.data.submittedAt);
r = await pro("POST", "/me/pro/submit-verification");
assert.equal(r.status, 409);
step("en attente de vérification");

// Administrateur : recherche par identifiant PR, examen, demande de documents.
r = await admin("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Ad", lastName: "Min", email: `adminpro${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" });
execSync(`psql "${PSQL}" -q -c "UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'adminpro${stamp}@exemple.cm'"`);
r = await admin("GET", `/admin/verifications?q=${memberId}`);
assert.equal(r.status, 200);
assert.equal(r.data.pros.length, 1);
assert.equal(r.data.pros[0].memberId, memberId);
assert.equal(r.data.pros[0].accountStatus, "pending_review");
const proId = r.data.pros[0].id;
r = await admin("GET", `/admin/verifications?account=pending_review`);
assert.ok(r.data.pros.some((p) => p.id === proId));
step("admin : recherche par identifiant PR et par statut");

r = await admin("POST", `/admin/verifications/${proId}/start-review`);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await pro("GET", "/me/pro/home");
assert.equal(r.data.accountStatus, "in_review");
r = await admin("POST", `/admin/verifications/${proId}/start-review`);
assert.equal(r.status, 409);
r = await admin("GET", "/admin/verifications?status=in_review");
assert.ok(r.data.pros.some((p) => p.id === proId));
step("vérification en cours");

r = await admin("POST", `/admin/verifications/${proId}/request-info`, { message: "x" });
assert.equal(r.status, 422, "motif obligatoire");
r = await admin("POST", `/admin/verifications/${proId}/request-info`, { message: "Merci d'ajouter votre attestation de formation en plomberie.", documents: ["certificate"] });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.accountStatus, "documents_submitted");
r = await pro("GET", "/me/pro/home");
assert.equal(r.data.infoRequest.message, "Merci d'ajouter votre attestation de formation en plomberie.");
assert.deepEqual(r.data.infoRequest.documents, ["certificate"]);
r = await pro("GET", "/me/notifications");
assert.ok(r.data.notifications.some((n) => n.type === "verification.info_requested"));
step("documents supplémentaires demandés, motif et notification");

fd = new FormData();
fd.set("file", new Blob([png], { type: "image/png" }), "attestation.png");
fd.set("kind", "certificate");
r = await pro("POST", "/me/pro/documents", fd, true);
assert.equal(r.status, 201);
r = await pro("POST", "/me/pro/submit-verification");
assert.equal(r.status, 200);
r = await pro("GET", "/me/pro/home");
assert.equal(r.data.accountStatus, "pending_review");
assert.equal(r.data.infoRequest, null, "la demande est levée au renvoi");
step("dossier renvoyé");

// Refus puis approbation.
r = await admin("POST", `/admin/verifications/${proId}/start-review`);
r = await admin("POST", `/admin/verifications/${proId}/decision`, { decision: "rejected" });
assert.equal(r.status, 422, "motif de refus obligatoire");
r = await admin("POST", `/admin/verifications/${proId}/decision`, { decision: "rejected", reason: "Photo floue." });
assert.equal(r.status, 200);
r = await pro("GET", "/me/pro/home");
assert.equal(r.data.accountStatus, "rejected");
assert.equal(r.data.rejectionReason, "Photo floue.");
step("compte refusé avec motif");

r = await pro("POST", "/me/pro/submit-verification");
assert.equal(r.status, 200);
r = await admin("POST", `/admin/verifications/${proId}/start-review`);
r = await admin("POST", `/admin/documents/${docId}/review`, { status: "approved" });
r = await admin("POST", `/admin/verifications/${proId}/decision`, { decision: "approved" });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await pro("GET", "/me/pro/home");
assert.equal(r.data.accountStatus, "approved");
r = await visitor("GET", `/pros/${slug}`);
assert.equal(r.status, 200);
assert.deepEqual(r.data.pro.spokenLanguages, ["fr", "en", "dua"]);
assert.equal(r.data.pro.birthDate, undefined, "la date de naissance reste privée");
r = await admin("GET", `/admin/verifications/${proId}`);
assert.equal(r.data.pro.birthDate, "1991-06-15");
assert.equal(r.data.pro.phoneVerified, true);
r = await visitor("GET", `/pros/search?city=${douala.id}`);
assert.ok(r.data.results.some((p) => p.slug === slug && p.verified));
step("compte approuvé : visible des clients avec le badge");

// Lot 3 : prestations, tarifs flexibles, description, conditions, masquage par l'administrateur.
r = await pro("PUT", "/me/pro/prices", { prices: [
  { label: "Débouchage d'évier", unit: "fixed", amountMinor: 15000, tradeId: plombier.id, description: "Débouchage mécanique, test d'écoulement.", conditions: "Déplacement inclus dans Douala." },
  { label: "Chantier plomberie", unit: "daily", amountMinor: 40000 },
  { label: "Remplacement de chauffe-eau", unit: "per_job", amountMinor: 30000, conditions: "Pièces non comprises." },
  { label: "Rénovation de salle de bain", unit: "on_quote" },
] });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await pro("PUT", "/me/pro/prices", { prices: [{ label: "Sans prix", unit: "daily" }] });
assert.equal(r.data.error, "amount_required");
r = await pro("PUT", "/me/pro/prices", { prices: [{ id: "00000000-0000-4000-8000-000000000000", label: "Inconnue", unit: "on_quote" }] });
assert.equal(r.status, 404);
r = await pro("GET", "/me/pro");
let mine = r.data.prices;
assert.equal(mine.length, 4);
assert.deepEqual(mine.map((p) => p.unit), ["fixed", "daily", "per_job", "on_quote"]);
assert.equal(mine[0].description, "Débouchage mécanique, test d'écoulement.");
// Réordonner et modifier conserve les identifiants (un masquage reste attaché à sa prestation).
const ids = mine.map((p) => p.id);
r = await pro("PUT", "/me/pro/prices", { prices: [
  { ...mine[1], amountMinor: 45000 }, { ...mine[0] }, { ...mine[2] }, { ...mine[3] },
].map(({ hidden: _h, hiddenReason: _r, ...p }) => p) });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await pro("GET", "/me/pro");
mine = r.data.prices;
assert.deepEqual(mine.map((p) => p.id), [ids[1], ids[0], ids[2], ids[3]]);
assert.equal(mine[0].amountMinor, 45000);
r = await visitor("GET", `/pros/${slug}?currency=EUR`);
assert.equal(r.data.pro.prices.length, 4);
const debouchage = r.data.pro.prices.find((p) => p.id === ids[0]);
assert.equal(debouchage.conditions, "Déplacement inclus dans Douala.");
assert.equal(debouchage.approx.currency, "EUR");
assert.ok(debouchage.approx.amountMinor > 0);
step("prestations : forfait, par jour, par intervention, sur devis, description et conditions");

r = await admin("GET", `/admin/services?q=${memberId}`);
assert.equal(r.status, 200);
assert.equal(r.data.total, 4);
r = await admin("POST", `/admin/services/${ids[0]}/hide`, { reason: "abc" });
assert.equal(r.status, 422, "motif obligatoire");
r = await admin("POST", `/admin/services/${ids[0]}/hide`, { reason: "Tarif trompeur, à corriger." });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await visitor("GET", `/pros/${slug}`);
assert.ok(!r.data.pro.prices.some((p) => p.id === ids[0]), "prestation masquée invisible des clients");
r = await visitor("GET", `/pros/search?city=${douala.id}`);
assert.equal(r.data.results.find((p) => p.slug === slug).priceFrom.amountMinor, 30000, "prix de départ sans la prestation masquée");
r = await pro("GET", "/me/pro");
const masked = r.data.prices.find((p) => p.id === ids[0]);
assert.equal(masked.hidden, true);
assert.equal(masked.hiddenReason, "Tarif trompeur, à corriger.");
// Le professionnel la modifie : elle reste masquée jusqu'à la décision de l'administrateur.
r = await pro("PUT", "/me/pro/prices", { prices: r.data.prices.map(({ hidden: _h, hiddenReason: _r, ...p }) => (p.id === ids[0] ? { ...p, amountMinor: 18000 } : p)) });
r = await visitor("GET", `/pros/${slug}`);
assert.ok(!r.data.pro.prices.some((p) => p.id === ids[0]));
r = await pro("GET", "/me/notifications");
assert.ok(JSON.stringify(r.data).includes("Tarif trompeur"), "le professionnel reçoit le motif");
r = await admin("GET", "/admin/services?hidden=1");
assert.ok(r.data.services.some((s) => s.id === ids[0]));
r = await admin("POST", `/admin/services/${ids[0]}/unhide`);
assert.equal(r.status, 200);
r = await visitor("GET", `/pros/${slug}`);
assert.equal(r.data.pro.prices.find((p) => p.id === ids[0]).amountMinor, 18000);
r = await pro("GET", "/admin/services");
assert.equal(r.status, 403, "réservé à l'administration");
step("admin : prestation masquée avec motif puis rendue visible");

// Suspension et désactivation (compte utilisateur).
r = await admin("GET", `/admin/users?q=${memberId}`);
const userId = r.data.users[0].id;
r = await admin("POST", `/admin/users/${userId}/status`, { status: "suspended", reason: "Contrôle qualité" });
assert.equal(r.status, 200);
r = await admin("GET", `/admin/verifications/${proId}`);
assert.equal(r.data.pro.accountStatus, "suspended");
r = await visitor("GET", `/pros/${slug}`);
assert.equal(r.status, 404);
r = await admin("POST", `/admin/users/${userId}/status`, { status: "disabled", reason: "Fraude avérée" });
r = await admin("GET", `/admin/verifications?account=disabled`);
assert.ok(r.data.pros.some((p) => p.id === proId));
r = await admin("POST", `/admin/users/${userId}/status`, { status: "active", reason: "Réactivation" });
r = await admin("GET", `/admin/verifications/${proId}`);
assert.equal(r.data.pro.accountStatus, "approved");
step("compte suspendu, désactivé puis réactivé");

r = await admin("GET", "/admin/audit");
const actions = r.data.entries.map((e) => e.action);
for (const a of ["service.hidden", "service.unhidden", "pro.verification_started", "pro.verification_info_requested", "pro.verification_rejected", "pro.verification_approved"]) assert.ok(actions.includes(a), a);
step("journal d'audit complet");

console.log("NOHIVO PRO lots 1 à 3 : tous les tests passent.");
