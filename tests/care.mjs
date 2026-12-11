// Parcours NOHIVO CARE contre une instance lancée (wrangler dev) :
// candidature, 8 étapes de vérification, contrôles renforcés garde d'enfants, validation, demande client,
// placement, coordonnées protégées, avis, signalement de sécurité et suspension immédiate.
// Usage : PSQL_URL=postgres://... node tests/care.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
const stamp = Date.now();
// Identifiant d'un membre actif, obligatoire comme intermédiaire à l'inscription.
const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
// Contact WhatsApp, obligatoire à l'inscription (un numéro différent à chaque compte).
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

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
const family = client();
const nanny = client();
const cleaner = client();
const admin = client();
const plain = client();

const cities = await visitor("GET", "/ref/countries/CM/cities");
const douala = cities.data.cities.find((c) => c.slug === "douala");
assert.ok(douala);

let r = await visitor("GET", "/care/trades");
assert.equal(r.status, 200);
const childTrade = r.data.trades.find((t) => t.childCare);
assert.ok(childTrade, "un métier de garde d'enfants existe");
assert.ok(r.data.trades.some((t) => t.slug === "menage"));
step(`${r.data.trades.length} métiers CARE, dont la garde d'enfants`);

for (const [who, first, email] of [[family, "Fanny", `fanny${stamp}`], [nanny, "Nadia", `nadia${stamp}`], [cleaner, "Carine", `carine${stamp}`], [admin, "Admin", `admin.c${stamp}`], [plain, "Paul", `paul${stamp}`]]) {
  r = await who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: first, lastName: "Mbarga", email: `${email}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}
execSync(`psql "${PSQL}" -q -c "UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'admin.c${stamp}@exemple.cm'"`);
execSync(`psql "${PSQL}" -q -c "UPDATE users SET phone = '+2376911${String(stamp).slice(-5)}' WHERE email = 'nadia${stamp}@exemple.cm'"`);
execSync(`psql "${PSQL}" -q -c "UPDATE users SET phone = '+2376922${String(stamp).slice(-5)}' WHERE email = 'fanny${stamp}@exemple.cm'"`);
r = await admin("POST", "/auth/login", { identifier: `admin.c${stamp}@exemple.cm`, password: "motdepasse1" });
assert.equal(r.status, 200);
step("comptes famille, baby-sitter, ménagère, administrateur");

// Droits : un utilisateur sans rôle n'accède pas à l'administration CARE.
r = await plain("GET", "/admin/care/candidates");
assert.equal(r.status, 403);
step("administration CARE refusée sans le droit care.manage");

// Candidature baby-sitter
const profile = {
  cityId: douala.id, district: "Bonamoussadi", headline: "Baby-sitter attentionnée, 6 ans d'expérience", bio: "J'aime les enfants.",
  experienceYears: 6, skills: ["Repas", "Aide aux devoirs"], languages: ["Français", "Anglais"], availability: ["full_time", "live_in"], trades: [childTrade.slug],
};
r = await nanny("PUT", "/care/me/candidate", profile);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await nanny("GET", "/care/me/candidate");
assert.equal(r.data.candidate.status, "candidate");
assert.ok(r.data.candidate.steps.some((s) => s.step === "criminal_record"), "étapes renforcées pour la garde d'enfants");
assert.equal(r.data.candidate.steps.length, 10);
const nannyId = r.data.candidate.id;

const upload = async (who, kind, name = `${kind}.pdf`) => {
  const fd = new FormData();
  fd.set("kind", kind);
  fd.set("file", new Blob(["%PDF-1.4 test"], { type: "application/pdf" }), name);
  const res = await who("POST", "/care/me/candidate/documents", fd, true);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data.document.id;
};

r = await nanny("POST", "/care/me/candidate/submit");
assert.equal(r.data.error, "care_documents_missing_child");
const idDoc = await upload(nanny, "identity");
const addrDoc = await upload(nanny, "proof_of_address");
r = await nanny("POST", "/care/me/candidate/submit");
assert.equal(r.data.error, "care_documents_missing_child", "casier judiciaire exigé pour la garde d'enfants");
const crimDoc = await upload(nanny, "criminal_record");
r = await nanny("POST", "/care/me/candidate/submit");
assert.equal(r.data.error, "care_references_missing");
const refIds = [];
for (const [i, kind] of [[1, "professional"], [2, "personal"]].map(([i, k]) => [i, k])) {
  r = await nanny("POST", "/care/me/candidate/references", { kind, name: `Référence ${i}`, phone: `+23767000000${i}`, relation: "Ancienne employeuse", childCare: true });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  refIds.push(r.data.reference.id);
}
r = await nanny("POST", "/care/me/candidate/submit");
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await nanny("PUT", "/care/me/candidate", { ...profile, trades: ["menage"] });
assert.equal(r.data.error, "care_trades_locked");
step("dossier envoyé seulement avec pièce, justificatif, casier et 2 références ; métiers figés ensuite");

// Rien n'est public avant la validation.
r = await visitor("GET", "/care/pros");
assert.ok(!r.data.pros.some((p) => p.id === nannyId));
r = await visitor("GET", `/care/pros/${nannyId}`);
assert.equal(r.status, 404);
step("candidat invisible des clients avant validation");

// Les pièces ne sont jamais servies publiquement.
const fileRes = await fetch(`${BASE}/api/v1/admin/care/documents/${idDoc}/file`);
assert.equal(fileRes.status, 401);
r = await plain("GET", `/admin/care/documents/${idDoc}/file`);
assert.equal(r.status, 403);
const keyRow = execSync(`psql "${PSQL}" -At -c "SELECT object_key FROM care_documents WHERE id = '${idDoc}'"`).toString().trim();
assert.ok(keyRow.startsWith("private/care/"));
assert.equal((await fetch(`${BASE}/files/${keyRow}`)).status, 404);
r = await admin("GET", `/admin/care/documents/${idDoc}/file`);
assert.equal(r.status, 200);
const viewed = execSync(`psql "${PSQL}" -At -c "SELECT count(*) FROM audit_logs WHERE action = 'care_document.viewed' AND entity_id = '${idDoc}'"`).toString().trim();
assert.equal(viewed, "1");
step("pièces privées : refusées sans droit, ouverture par l'équipe inscrite au journal");

// Vérifications
r = await admin("GET", "/admin/care/candidates?status=verifying");
assert.ok(r.data.candidates.some((c) => c.id === nannyId && c.childCare));
r = await admin("POST", `/admin/care/candidates/${nannyId}/checks`, { step: "identity", result: "passed" });
assert.equal(r.data.error, "care_identity_not_approved");
for (const d of [idDoc, addrDoc, crimDoc]) {
  r = await admin("POST", `/admin/care/documents/${d}/review`, { status: "approved" });
  assert.equal(r.status, 200);
}
r = await admin("POST", `/admin/care/candidates/${nannyId}/checks`, { step: "references", result: "passed" });
assert.equal(r.data.error, "care_references_not_confirmed");
for (const id of refIds) await admin("POST", `/admin/care/references/${id}`, { status: "confirmed", notes: "Très sérieuse" });
r = await admin("POST", `/admin/care/candidates/${nannyId}/checks`, { step: "interview", result: "passed" });
assert.equal(r.data.error, "care_interview_not_passed");
r = await admin("POST", `/admin/care/candidates/${nannyId}/interviews`, { scheduledAt: new Date(Date.now() + 86400000).toISOString(), mode: "in_person", place: "Bureau NOHIVO, Akwa" });
assert.equal(r.status, 201);
await admin("PATCH", `/admin/care/interviews/${r.data.interview.id}`, { status: "done", outcome: "passed", notes: "Calme et ponctuelle" });
r = await admin("POST", `/admin/care/candidates/${nannyId}/status`, { status: "training" });
assert.equal(r.status, 200);
r = await admin("POST", `/admin/care/candidates/${nannyId}/trainings`, { module: "Sécurité de l'enfant et premiers secours", startsOn: "2026-12-15", endsOn: "2026-12-17" });
assert.equal(r.status, 201);
await admin("PATCH", `/admin/care/trainings/${r.data.training.id}`, { status: "passed" });
for (const s of ["identity", "documents", "references", "interview", "behaviour", "skills", "training", "criminal_record"]) {
  r = await admin("POST", `/admin/care/candidates/${nannyId}/checks`, { step: s, result: "passed" });
  assert.equal(r.status, 200, `${s}: ${JSON.stringify(r.data)}`);
}
r = await admin("POST", `/admin/care/candidates/${nannyId}/checks`, { step: "skills", result: "failed" });
assert.equal(r.data.error, "reason_required");
step("chaque étape exige ce sur quoi elle repose (pièce validée, 2 références confirmées, entretien, formation)");

r = await admin("POST", `/admin/care/candidates/${nannyId}/validate`);
assert.equal(r.data.error, "care_not_awaiting_validation");
await admin("POST", `/admin/care/candidates/${nannyId}/status`, { status: "awaiting_validation" });
r = await admin("POST", `/admin/care/candidates/${nannyId}/validate`);
assert.equal(r.status, 422);
assert.deepEqual(r.data.missing.sort(), ["child_references", "child_safety_training"]);
await admin("POST", `/admin/care/candidates/${nannyId}/checks`, { step: "child_references", result: "passed" });
await admin("POST", `/admin/care/candidates/${nannyId}/checks`, { step: "child_safety_training", result: "passed" });
r = await admin("POST", `/admin/care/candidates/${nannyId}/validate`);
assert.equal(r.status, 200, JSON.stringify(r.data));
step("validation refusée tant qu'une étape manque, y compris les contrôles renforcés");

// Profil public : jamais de nom de famille, téléphone, e-mail ni pièces.
r = await visitor("GET", `/care/pros?trade=${childTrade.slug}&city=${douala.id}&availability=live_in`);
const pub = r.data.pros.find((p) => p.id === nannyId);
assert.ok(pub);
assert.equal(pub.displayName, "Nadia M.");
assert.equal(pub.childCareChecked, true);
const text = JSON.stringify(r.data);
assert.ok(!text.includes("Mbarga") && !text.includes("+2376911") && !text.includes("@exemple.cm") && !text.includes("private/"));
r = await visitor("GET", `/care/pros?trade=menage`);
assert.ok(!r.data.pros.some((p) => p.id === nannyId));
r = await visitor("GET", `/care/pros/${nannyId}`);
assert.equal(r.status, 200);
assert.ok(!JSON.stringify(r.data).includes("Mbarga"));
step("profil validé visible, filtré par métier, ville et disponibilité, sans données sensibles");

// Demande d'une famille
r = await family("POST", "/care/requests", { tradeSlug: childTrade.slug, cityId: douala.id, district: "Bonapriso", address: "Rue Tokoto, portail bleu", schedule: "full_time", tasks: "Garder deux enfants après l'école, repas et devoirs." });
assert.equal(r.data.error, "care_children_required");
r = await family("POST", "/care/requests", {
  tradeSlug: childTrade.slug, cityId: douala.id, district: "Bonapriso", address: "Rue Tokoto, portail bleu", preferredCandidateId: nannyId,
  schedule: "full_time", startDate: "2027-01-05", tasks: "Garder deux enfants après l'école, repas et devoirs.", childrenCount: 2, childrenAges: "4 et 7 ans",
});
assert.equal(r.status, 201, JSON.stringify(r.data));
const requestId = r.data.request.id;
r = await admin("GET", `/admin/care/requests/${requestId}`);
assert.ok(r.data.matches.some((m) => m.id === nannyId));
r = await admin("POST", `/admin/care/requests/${requestId}/placements`, { candidateId: nannyId, startsOn: "2027-01-05", terms: "Essai de 2 semaines" });
assert.equal(r.status, 201, JSON.stringify(r.data));
const placementId = r.data.placement.id;
r = await family("GET", "/care/requests");
let pl = r.data.placements.find((p) => p.id === placementId);
assert.equal(pl.status, "proposed");
assert.equal(pl.phone, null, "pas de téléphone avant confirmation");
r = await nanny("GET", "/care/me/candidate");
let mine = r.data.candidate.placements.find((p) => p.id === placementId);
assert.equal(mine.address, null);
assert.equal(mine.clientPhone, null);
r = await family("POST", `/care/placements/${placementId}/answer`, { accept: true });
assert.equal(r.status, 200);
r = await family("GET", "/care/requests");
pl = r.data.placements.find((p) => p.id === placementId);
assert.equal(pl.status, "trial");
assert.ok(pl.phone?.startsWith("+2376911"));
assert.equal(r.data.requests.find((q) => q.id === requestId).status, "placed");
r = await nanny("GET", "/care/me/candidate");
mine = r.data.candidate.placements.find((p) => p.id === placementId);
assert.equal(mine.address, "Rue Tokoto, portail bleu");
step("demande, proposition, coordonnées échangées seulement après l'accord de la famille");

// Avis
r = await plain("POST", `/care/placements/${placementId}/review`, { rating: 1 });
assert.equal(r.status, 409);
r = await family("POST", `/care/placements/${placementId}/review`, { rating: 5, comment: "Excellente" });
assert.equal(r.status, 201);
r = await visitor("GET", `/care/pros/${nannyId}`);
assert.equal(r.data.pro.ratingCount, 1);
assert.equal(r.data.reviews[0].clientName, "Fanny");
step("avis de la famille après l'intervention");

// Un tiers ne peut pas signaler sur un placement qui n'est pas le sien.
r = await plain("POST", "/care/reports", { placementId, kind: "safety", description: "Signalement inventé par un tiers" });
assert.equal(r.status, 404);
// Signalement de sécurité : suspension immédiate.
r = await family("POST", "/care/reports", { placementId, kind: "safety", description: "Enfant laissé seul à la maison pendant deux heures." });
assert.equal(r.status, 201);
assert.equal(r.data.suspended, true);
r = await visitor("GET", "/care/pros");
assert.ok(!r.data.pros.some((p) => p.id === nannyId));
r = await admin("GET", "/admin/care/incidents");
const inc = r.data.incidents.find((i) => i.id && i.candidateId === nannyId);
assert.equal(inc.severity, "critical");
assert.equal(inc.candidateStatus, "suspended");
r = await admin("PATCH", `/admin/care/placements/${placementId}`, { status: "active" });
assert.equal(r.data.error, "care_candidate_not_validated");
r = await admin("PATCH", `/admin/care/incidents/${inc.id}`, { status: "resolved" });
assert.equal(r.data.error, "reason_required");
r = await admin("PATCH", `/admin/care/incidents/${inc.id}`, { status: "resolved", resolution: "Enquête faite, malentendu avec la famille." });
assert.equal(r.status, 200);
step("signalement de sécurité : professionnel suspendu aussitôt et retiré de l'appli");

// Réintégration : retour en attente de validation, puis nouvelle validation.
r = await admin("POST", `/admin/care/candidates/${nannyId}/status`, { status: "awaiting_validation", note: "Réintégration après enquête" });
assert.equal(r.status, 200);
r = await visitor("GET", "/care/pros");
assert.ok(!r.data.pros.some((p) => p.id === nannyId));
r = await admin("POST", `/admin/care/candidates/${nannyId}/validate`);
assert.equal(r.status, 200);
r = await admin("POST", `/admin/care/candidates/${nannyId}/checks`, { step: "behaviour", result: "failed", note: "Retards répétés" });
assert.equal(r.status, 200);
r = await nanny("GET", "/care/me/candidate");
assert.equal(r.data.candidate.status, "awaiting_validation", "une étape échouée retire la validation");
step("réintégration seulement par une nouvelle validation ; une étape échouée retire le profil");

// Suspension manuelle et refus
r = await cleaner("PUT", "/care/me/candidate", { ...profile, headline: "Ménagère", availability: ["part_time"], trades: ["menage"] });
assert.equal(r.status, 200);
r = await cleaner("GET", "/care/me/candidate");
assert.equal(r.data.candidate.steps.length, 7, "7 étapes pour un métier sans garde d'enfants");
const cleanerId = r.data.candidate.id;
r = await admin("POST", `/admin/care/candidates/${cleanerId}/reject`, { reason: "Dossier incomplet après relances" });
assert.equal(r.status, 200);
r = await cleaner("POST", "/care/me/candidate/documents", (() => { const fd = new FormData(); fd.set("kind", "identity"); fd.set("file", new Blob(["x"], { type: "application/pdf" }), "a.pdf"); return fd; })(), true);
assert.equal(r.data.error, "care_file_closed");
step("dossier refusé fermé aux nouveaux envois");

// Conditions
r = await visitor("GET", "/care/terms?country=CM");
assert.equal(r.status, 200);
assert.ok(r.data.terms?.contractFr?.includes("JURISTE"));
r = await admin("PUT", "/admin/care/terms/CM", { pricingFr: "Frais d'agence : à définir.", pricingEn: "Agency fee: to be set.", contractFr: r.data.terms.contractFr, contractEn: r.data.terms.contractEn });
assert.equal(r.status, 200);
step("conditions par pays (contrat en brouillon marqué à relire par un juriste)");

console.log("NOHIVO CARE : tous les tests sont passés.");
