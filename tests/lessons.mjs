// Parcours des cours de langue contre une instance lancée (wrangler dev).
// Usage : PSQL_URL=$DATABASE_URL node tests/lessons.mjs http://localhost:8787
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
const pdf = (name) => {
  const fd = new FormData();
  fd.set("file", new File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], name, { type: "application/pdf" }));
  return fd;
};
const teacher = client();
const teacher2 = client();
const learner = client();
const admin = client();
const visitor = client();

const cities = await visitor("GET", "/ref/countries/CM/cities");
const douala = cities.data.cities.find((c) => c.slug === "douala");
const yaounde = cities.data.cities.find((c) => c.slug === "yaounde");

// Catalogue de langues
let r = await visitor("GET", "/lessons/languages?lang=fr");
assert.equal(r.status, 200);
assert.ok(r.data.languages.some((l) => l.code === "en"));
assert.ok(["fr", "zh", "ar", "es"].every((c) => r.data.languages.some((l) => l.code === c)));
assert.ok(!r.data.languages.some((l) => l.code === "dua"));
step(`${r.data.languages.length} langues proposées`);

// Professeur natif d'anglais
r = await teacher("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Grace", lastName: "Mbah", email: `grace${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id, accountType: "pro" });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await teacher("GET", "/me/lessons/offers");
assert.equal(r.data.profile, false);
r = await teacher("POST", "/me/lessons/offers", { languageCode: "en", isNative: true, level: "native", hourlyRateMinor: 5000, online: true, atStudent: true, atTeacher: false, levelsTaught: ["beginner", "intermediate"] });
assert.equal(r.status, 422);
assert.equal(r.data.error, "pro_profile_required");
r = await teacher("PUT", "/me/pro", { displayName: `Grace English ${stamp}`, kind: "independent", cityId: douala.id, offersHomeService: true, offersWorkshopService: false });
assert.equal(r.status, 200, JSON.stringify(r.data));
const teacherSlug = r.data.slug;
step("profil professionnel requis avant d'ajouter une langue");

r = await teacher("POST", "/me/lessons/offers", { languageCode: "en", isNative: true, level: "C1", hourlyRateMinor: 5000, online: true, atStudent: true, atTeacher: false, levelsTaught: ["beginner"] });
assert.equal(r.data.error, "level_invalid");
r = await teacher("POST", "/me/lessons/offers", { languageCode: "en", isNative: true, level: "native", hourlyRateMinor: 5000, online: true, atStudent: true, atTeacher: false, levelsTaught: ["beginner", "intermediate"], description: "Cours d'anglais conversationnel." });
assert.equal(r.status, 201, JSON.stringify(r.data));
const offerId = r.data.offer.id;
r = await teacher("POST", "/me/lessons/offers", { languageCode: "en", isNative: true, level: "native", hourlyRateMinor: 5000, online: true, atStudent: false, atTeacher: false, levelsTaught: ["beginner"] });
assert.equal(r.status, 409);
step("langue ajoutée en brouillon (natif, 5 000 FCFA / h)");

// Questionnaire selon le statut natif
r = await teacher("GET", "/me/lessons/questions");
const questions = r.data.questions;
const nativeQs = questions.filter((q) => q.audience !== "non_native");
assert.ok(nativeQs.some((q) => q.audience === "native"));
assert.ok(!nativeQs.some((q) => q.audience === "non_native"));
r = await teacher("POST", `/me/lessons/offers/${offerId}/submit`);
assert.equal(r.status, 422);
assert.ok(r.data.missing.includes("answers") && r.data.missing.includes("identity") && r.data.missing.includes("cv"));
step("envoi refusé tant que le dossier est incomplet");

const answerFor = (q) => {
  switch (q.kind) {
    case "number": return 6;
    case "yes_no": return true;
    case "choice": return q.options[0].value;
    case "multi": return [q.options[0].value, q.options[1].value];
    default: return "Réponse détaillée du professeur pour le test.";
  }
};
const badChoice = nativeQs.find((q) => q.kind === "choice");
r = await teacher("PUT", `/me/lessons/offers/${offerId}/answers`, { answers: { [badChoice.id]: "inexistant" } });
assert.equal(r.data.error, "answer_invalid");
r = await teacher("PUT", `/me/lessons/offers/${offerId}/answers`, { answers: Object.fromEntries(questions.map((q) => [q.id, answerFor(q)])) });
assert.equal(r.status, 200);
assert.equal(r.data.answered, nativeQs.length, "les questions pour non natifs sont ignorées");
step(`questionnaire rempli (${nativeQs.length} questions pour un natif)`);

r = await teacher("POST", `/me/lessons/offers/${offerId}/documents`, (() => { const f = pdf("cv.pdf"); f.set("kind", "cv"); return f; })(), true);
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await teacher("POST", `/me/lessons/offers/${offerId}/documents`, (() => { const f = pdf("cni.pdf"); f.set("kind", "identity"); return f; })(), true);
assert.equal(r.status, 201);
r = await teacher("POST", `/me/lessons/offers/${offerId}/submit`);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await teacher("PUT", `/me/lessons/offers/${offerId}/answers`, { answers: {} });
assert.equal(r.data.error, "offer_locked");
step("dossier envoyé, verrouillé pendant la vérification");

// Non visible avant validation
r = await visitor("GET", "/lessons/teachers?language=en");
assert.ok(!r.data.results.some((o) => o.id === offerId));
step("non visible des clients avant validation");

// Professeur non natif : certificat obligatoire
r = await teacher2("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Paul", lastName: "Etoa", email: `paul${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: yaounde.id, accountType: "pro" });
await teacher2("PUT", "/me/pro", { displayName: `Paul Deutsch ${stamp}`, kind: "independent", cityId: yaounde.id, offersHomeService: true, offersWorkshopService: false });
r = await teacher2("POST", "/me/lessons/offers", { languageCode: "de", isNative: false, level: "C1", hourlyRateMinor: 4000, online: true, atStudent: false, atTeacher: true, levelsTaught: ["beginner"] });
const offer2 = r.data.offer.id;
await teacher2("PUT", `/me/lessons/offers/${offer2}/answers`, { answers: Object.fromEntries(questions.map((q) => [q.id, answerFor(q)])) });
for (const kind of ["cv", "identity"]) {
  const f = pdf(kind + ".pdf"); f.set("kind", kind);
  await teacher2("POST", `/me/lessons/offers/${offer2}/documents`, f, true);
}
r = await teacher2("POST", `/me/lessons/offers/${offer2}/submit`);
assert.equal(r.status, 422);
assert.deepEqual(r.data.missing, ["language_certificate"]);
const goethe = pdf("goethe-c1.pdf"); goethe.set("kind", "language_certificate");
await teacher2("POST", `/me/lessons/offers/${offer2}/documents`, goethe, true);
r = await teacher2("POST", `/me/lessons/offers/${offer2}/submit`);
assert.equal(r.status, 200);
step("non natif : certificat de langue exigé");

// Validation par l'administration
await admin("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Admin", lastName: "Langues", email: `admin${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" });
execSync(`psql "${PSQL}" -q -c "UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'admin${stamp}@exemple.cm'"`);
r = await admin("GET", "/admin/lessons/offers?status=pending");
assert.ok(r.data.offers.some((o) => o.id === offerId));
r = await admin("GET", `/admin/lessons/offers/${offerId}`);
assert.equal(r.data.documents.length, 2);
assert.equal(r.data.questions.filter((q) => r.data.offer.answers[q.id] !== undefined).length, nativeQs.length);
const docRes = await fetch(`${BASE}/api/v1/admin/lessons/documents/${r.data.documents[0].id}/file`, { headers: { Origin: BASE } });
assert.equal(docRes.status, 401, "document privé inaccessible sans session");
r = await admin("POST", `/admin/lessons/offers/${offer2}/decision`, { decision: "rejected" });
assert.equal(r.data.error, "reason_required");
r = await admin("POST", `/admin/lessons/offers/${offer2}/decision`, { decision: "rejected", note: "Certificat illisible, merci de le renvoyer." });
assert.equal(r.status, 200);
r = await admin("POST", `/admin/lessons/offers/${offerId}/decision`, { decision: "approved" });
assert.equal(r.status, 200);
r = await teacher2("GET", "/me/lessons/offers");
assert.equal(r.data.offers[0].status, "rejected");
assert.equal(r.data.offers[0].reviewNote, "Certificat illisible, merci de le renvoyer.");
step("validation et refus motivé par l'administration");

// Publication puis visibilité
r = await teacher("POST", "/me/pro/publish", { published: true });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await visitor("GET", "/lessons/teachers?language=en&native=1&currency=EUR&lang=fr");
const card = r.data.results.find((o) => o.id === offerId);
assert.ok(card, "professeur visible après validation");
assert.equal(card.isNative, true);
assert.equal(card.hourlyRateMinor, 5000);
assert.ok(card.convertedRateMinor > 0, "tarif converti en euros");
assert.ok(card.highlights.length > 0, "réponses publiques affichées");
r = await visitor("GET", `/lessons/teachers?pro=${teacherSlug}`);
assert.equal(r.data.results.length, 1);
r = await visitor("GET", "/lessons/teachers?language=en&format=in_person&city=" + douala.id);
assert.ok(r.data.results.some((o) => o.id === offerId));
r = await visitor("GET", "/pros/search?trade=cours-de-langue");
assert.ok(r.data.results.some((p) => p.slug === teacherSlug), "présent dans le métier Cours de langue");
step(`visible : natif, 5 000 FCFA / h (≈ ${card.convertedRateMinor / 100} EUR)`);

// Réservation à l'heure par un client
r = await learner("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Alice", lastName: "Kamga", email: `alice${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
assert.equal(r.status, 201);
r = await learner("POST", "/lessons/requests", { offerId, format: "at_teacher", hours: 3, learnerLevel: "beginner", goal: "Préparer un entretien en anglais." });
assert.equal(r.data.error, "location_not_offered");
r = await learner("POST", "/lessons/requests", { offerId, format: "at_student", hours: 3, learnerLevel: "beginner", goal: "Préparer un entretien en anglais." });
assert.equal(r.data.error, "city_invalid");
r = await learner("POST", "/lessons/requests", { offerId, format: "online", hours: 3, learnerLevel: "beginner", goal: "Préparer un entretien d'embauche en anglais.", preferredTime: "Le soir",
  onlineMode: "audio", motivations: ["work", "travel"], availability: ["evening"] });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.request.totalMinor, 15000);
const reqId = r.data.request.id;
step("demande de 3 h en ligne : 15 000 FCFA");

r = await teacher("GET", `/requests/${reqId}`);
assert.equal(r.data.lesson.hours, 3);
assert.equal(r.data.lesson.totalMinor, 15000);
assert.equal(r.data.request.location, "online");
assert.equal(r.data.lesson.onlineMode, "audio");
assert.deepEqual(r.data.lesson.motivations, ["work", "travel"]);
assert.equal(r.data.request.clientPhone, null, "aucun numéro échangé pour un cours");
// Messagerie : coordonnées masquées entre l'élève et le professeur
r = await learner("POST", "/conversations", { requestId: reqId });
const convId = r.data.conversation.id;
r = await learner("POST", `/conversations/${convId}/messages`, { body: "Appelez-moi au +237 6 99 12 34 56 ou alice@exemple.cm, cours le 12/12/2026" });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.ok(!r.data.message.body.includes("99 12"), r.data.message.body);
assert.ok(!r.data.message.body.includes("alice@"), r.data.message.body);
assert.ok(r.data.message.body.includes("12/12/2026"));
step("cours en audio, motivations transmises, coordonnées masquées");
const at = new Date(Date.now() + 2 * 86400000).toISOString();
r = await teacher("POST", `/requests/${reqId}/accept`, { scheduledAt: at });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await learner("GET", `/requests/${reqId}`);
assert.equal(r.data.booking.priceMinor, 15000, "prix = heures x tarif");
r = await teacher("POST", `/bookings/${r.data.booking.id}/complete`, {});
assert.equal(r.status, 200);
r = await learner("GET", `/requests/${reqId}`);
const bookingId = r.data.booking.id;
r = await learner("POST", `/bookings/${bookingId}/confirm`);
assert.equal(r.status, 200);
r = await teacher("GET", `/requests/${reqId}`);
assert.equal(r.data.booking.commission.amountMinor, 2250, "part NOHIVO : 15 % de 15 000 FCFA");
step("commission NOHIVO de 15 % : 2 250 FCFA");
r = await learner("POST", `/bookings/${bookingId}/review`, { rating: 5, comment: "Très bon professeur." });
assert.equal(r.status, 201);
r = await visitor("GET", `/lessons/teachers?pro=${teacherSlug}`);
assert.equal(r.data.results[0].hoursGiven, 3);
assert.equal(r.data.results[0].ratingCount, 1);
assert.equal(r.data.results[0].lessonsSold, 1);
assert.equal(r.data.results[0].recentReviews[0].rating, 5);
step("cours acceptés, terminés, confirmés et notés (3 h données)");

// Le professeur ne peut pas supprimer une langue déjà réservée
r = await teacher("DELETE", `/me/lessons/offers/${offerId}`);
assert.equal(r.data.error, "offer_in_use");
r = await teacher("POST", `/me/lessons/offers/${offerId}/withdraw`);
assert.equal(r.status, 200);
r = await visitor("GET", `/lessons/teachers?pro=${teacherSlug}`);
assert.equal(r.data.results.length, 0);
step("retrait de la langue : plus visible");

// Paramètres administrables
r = await admin("POST", "/admin/lessons/languages", { code: "bm", nameFr: "Bambara", nameEn: "Bambara" });
assert.ok([201, 409].includes(r.status));
r = await admin("POST", "/admin/lessons/questions", { audience: "native", kind: "choice", promptFr: "Question de test ?", promptEn: "Test question?", options: [{ value: "a", fr: "A", en: "A" }] });
assert.equal(r.status, 422, "un choix exige au moins deux options");
r = await admin("POST", "/admin/lessons/questions", { audience: "native", kind: "yes_no", promptFr: "Question de test ?", promptEn: "Test question?", required: false, active: false });
assert.equal(r.status, 201);
r = await admin("GET", "/admin/lessons/settings");
assert.ok(r.data.languages.some((l) => l.code === "bm"));
r = await visitor("GET", "/admin/lessons/settings");
assert.equal(r.status, 401);
step("langues et questions administrables");

console.log("Cours de langue : tous les tests passent.");
