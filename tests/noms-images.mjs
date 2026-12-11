// Contact WhatsApp obligatoire à l'inscription, changement d'adresse e-mail confirmé par code,
// changements de nom limités (utilisateur : 3 sur 30 jours ; professionnel et entreprise : une correction,
// puis un changement tous les 30 jours ; remise à zéro par l'administration), photo de profil et bannière.
// Usage : PSQL_URL=postgresql://... node tests/noms-images.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
// Contact WhatsApp, obligatoire à l'inscription (un numéro différent à chaque compte).
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
if (!PSQL) throw new Error("PSQL_URL manquant");
const stamp = Date.now();
const sqlRun = (q) => execSync(`psql "${PSQL}" -q -v ON_ERROR_STOP=1 -c "${q}"`, { stdio: ["ignore", "pipe", "pipe"] });
const sqlValue = (q) => execSync(`psql "${PSQL}" -At -c "${q}"`).toString().trim();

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
const DAY = 24 * 60 * 60 * 1000;

const cities = await client()("GET", "/ref/countries/CM/cities");
const douala = cities.data.cities.find((c) => c.slug === "douala");
const register = (who, name, extra = {}) =>
  who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: name, lastName: "Test", email: `${name.toLowerCase()}.noms${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id, ...extra });

// Petites images valides (en-têtes réels).
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const imageForm = (bytes, type, name = "photo.png") => {
  const fd = new FormData();
  fd.append("file", new Blob([bytes], { type }), name);
  return fd;
};

// ---------- Utilisateur simple : 3 changements sur 30 jours ----------
const ana = client();
let r = await register(ana, "Ana");
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.ok(r.data.user.memberId.startsWith("UL"));
const anaId = r.data.user.id;
r = await ana("GET", "/me/name-rules");
assert.equal(r.data.rule, "user");
assert.deepEqual([r.data.user.canChange, r.data.user.remaining], [true, 3]);
assert.equal(r.data.pro, null);
r = await ana("PATCH", "/me", { firstName: "Ana", lastName: "Test", cityId: douala.id });
assert.equal(r.status, 200);
assert.equal(Number(sqlValue(`SELECT count(*) FROM name_changes WHERE user_id = '${anaId}'`)), 0);
step("enregistrer le même nom ne compte pas");

for (const [i, n] of ["Anna", "Annie", "Anaïs"].entries()) {
  r = await ana("PATCH", "/me", { firstName: n });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.user.firstName, n);
  const rules = (await ana("GET", "/me/name-rules")).data.user;
  assert.equal(rules.remaining, 2 - i);
}
r = await ana("PATCH", "/me", { firstName: "Anouk" });
assert.equal(r.status, 422);
assert.equal(r.data.error, "name_change_limit");
const next = new Date(r.data.nextAllowedAt).getTime();
assert.ok(next > Date.now() + 29 * DAY && next < Date.now() + 31 * DAY, r.data.nextAllowedAt);
r = await ana("GET", "/auth/me");
assert.equal(r.data.user.firstName, "Anaïs");
step("utilisateur : 3 changements acceptés, le 4e refusé avec la date du prochain");

r = await ana("PATCH", "/me", { lastName: "Autre" });
assert.equal(r.status, 422);
r = await ana("PATCH", "/me", { language: "en" });
assert.equal(r.status, 200);
step("le nom de famille compte aussi ; les autres champs restent modifiables");

// Le plus ancien sort de la fenêtre de 30 jours : un changement redevient possible.
sqlRun(`UPDATE name_changes SET changed_at = now() - interval '31 days' WHERE id = (SELECT id FROM name_changes WHERE user_id = '${anaId}' ORDER BY changed_at LIMIT 1)`);
r = await ana("GET", "/me/name-rules");
assert.deepEqual([r.data.user.canChange, r.data.user.remaining], [true, 1]);
r = await ana("PATCH", "/me", { firstName: "Anouk" });
assert.equal(r.status, 200);
r = await ana("PATCH", "/me", { firstName: "Ana" });
assert.equal(r.status, 422);
step("30 jours glissants : un changement de plus quand le plus ancien a plus de 30 jours");

// Deux enregistrements au même moment ne passent pas tous les deux.
const zoe = client();
r = await register(zoe, "Zoe");
await zoe("PATCH", "/me", { firstName: "Zoé" });
await zoe("PATCH", "/me", { firstName: "Zoey" });
const both = await Promise.all([zoe("PATCH", "/me", { firstName: "Zo1" }), zoe("PATCH", "/me", { firstName: "Zo2" })]);
assert.deepEqual(both.map((x) => x.status).sort(), [200, 422]);
step("deux changements simultanés au 3e : un seul accepté");

// ---------- Remise à zéro par l'administration ----------
const boss = client();
r = await register(boss, "Boss");
sqlRun(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE id = '${r.data.user.id}'`);
r = await ana("POST", `/admin/users/${anaId}/name-reset`);
assert.equal(r.status, 403);
r = await boss("GET", `/admin/users?q=${encodeURIComponent(`ana.noms${stamp}`)}`);
assert.equal(r.status, 200);
assert.ok(r.data.users[0].lastNameChangeAt);
r = await boss("POST", `/admin/users/${anaId}/name-reset`);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await ana("GET", "/me/name-rules");
assert.deepEqual([r.data.user.canChange, r.data.user.remaining], [true, 3]);
r = await ana("PATCH", "/me", { firstName: "Ana" });
assert.equal(r.status, 200);
assert.equal(sqlValue(`SELECT count(*) FROM audit_logs WHERE action = 'user.name_changes_reset' AND entity_id = '${anaId}'`), "1");
step("« Réinitialiser le nom » (administration) : le compte peut changer de nom tout de suite, action tracée");

// ---------- Professionnel : une correction, puis un changement tous les 30 jours ----------
const paul = client();
r = await register(paul, "Paul", { accountType: "pro" });
assert.equal(r.status, 201, JSON.stringify(r.data));
const paulId = r.data.user.id;
const proBody = (displayName, headline = "Électricité") => ({ displayName, kind: "artisan", headline, cityId: douala.id, offersHomeService: true, offersWorkshopService: false });
r = await paul("PUT", "/me/pro", proBody("Paul Électricité"));
assert.equal(r.status, 200, JSON.stringify(r.data));
const slug = r.data.slug;
r = await paul("GET", "/me/name-rules");
assert.equal(r.data.rule, "pro");
assert.deepEqual([r.data.pro.canChange, r.data.pro.remaining], [true, 1]);
r = await paul("PUT", "/me/pro", proBody("Paul Électricité", "Dépannage 7j/7"));
assert.equal(r.status, 200);
step("professionnel : la saisie du nom et les autres champs ne comptent pas");
r = await paul("PUT", "/me/pro", proBody("Paul Électricité Pro"));
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await paul("PUT", "/me/pro", proBody("Paul Élec"));
assert.equal(r.status, 422);
assert.equal(r.data.error, "name_change_locked");
assert.ok(new Date(r.data.nextAllowedAt).getTime() > Date.now() + 29 * DAY);
r = await paul("PUT", "/me/pro", proBody("Paul Électricité Pro", "Autre accroche"));
assert.equal(r.status, 200);
step("professionnel : une correction acceptée, la suivante refusée pendant 30 jours");
sqlRun(`UPDATE name_changes SET changed_at = now() - interval '31 days' WHERE user_id = '${paulId}' AND subject = 'pro'`);
r = await paul("PUT", "/me/pro", proBody("Paul Élec"));
assert.equal(r.status, 200);
r = await paul("PUT", "/me/pro", proBody("Paul Électricien"));
assert.equal(r.status, 422);
step("professionnel : après 30 jours, un changement, puis de nouveau 30 jours");

r = await paul("PATCH", "/me", { firstName: "Paulin" });
assert.equal(r.status, 200);
r = await paul("PATCH", "/me", { firstName: "Paulo" });
assert.equal(r.status, 422);
assert.equal(r.data.error, "name_change_locked");
step("compte professionnel : son nom personnel suit la même règle");

r = await boss("POST", `/admin/users/${paulId}/name-reset`);
r = await paul("PUT", "/me/pro", proBody("Paul Électricien"));
assert.equal(r.status, 200);
step("remise à zéro : le professionnel peut changer de nom tout de suite");

// ---------- Entreprise ----------
r = await paul("PUT", "/me/company", { name: "Paul & Fils SARL" });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await paul("PUT", "/me/company", { name: "Paul & Fils SARL", description: "Électricité générale" });
assert.equal(r.status, 200);
r = await paul("PUT", "/me/company", { name: "Paul et Fils SARL" });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await paul("PUT", "/me/company", { name: "Paul Fils" });
assert.equal(r.status, 422);
assert.equal(r.data.error, "name_change_locked");
r = await paul("GET", "/me/name-rules");
assert.equal(r.data.company.canChange, false);
step("entreprise : une correction du nom, puis 30 jours");

// ---------- Photo de profil (tous) ----------
r = await ana("POST", "/me/avatar", imageForm(PNG, "image/png"), true);
assert.equal(r.status, 201, JSON.stringify(r.data));
const avatarKey = r.data.avatarKey;
assert.ok(avatarKey.startsWith(`public/avatars/${anaId}/`));
let file = await fetch(`${BASE}/files/${avatarKey}`);
assert.equal(file.status, 200);
assert.equal(file.headers.get("content-type"), "image/png");
r = await ana("GET", "/auth/me");
assert.equal(r.data.user.avatarKey, avatarKey);
r = await ana("POST", "/me/avatar", imageForm(Buffer.from("<html>pas une image</html>"), "image/png"), true);
assert.equal(r.data.error, "image_type_not_allowed");
r = await ana("POST", "/me/avatar", imageForm(Buffer.from("GIF89a"), "image/gif", "a.gif"), true);
assert.equal(r.data.error, "image_type_not_allowed");
r = await ana("POST", "/me/avatar", imageForm(Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)]), "image/png"), true);
assert.equal(r.data.error, "file_too_large");
step("photo de profil pour un utilisateur simple ; faux fichiers et fichiers trop lourds refusés");

r = await ana("POST", "/me/avatar", imageForm(PNG, "image/png"), true);
assert.equal(r.status, 201);
file = await fetch(`${BASE}/files/${avatarKey}`);
assert.equal(file.status, 404);
r = await ana("DELETE", "/me/avatar");
assert.equal(r.status, 200);
r = await ana("GET", "/auth/me");
assert.equal(r.data.user.avatarKey, null);
step("changer la photo supprime l'ancienne ; retirer la photo");

// ---------- Bannière (professionnels et entreprises) ----------
r = await ana("POST", "/me/banner", imageForm(PNG, "image/png"), true);
assert.equal(r.status, 403);
assert.equal(r.data.error, "banner_pro_only");
const newPro = client();
await register(newPro, "Nina", { accountType: "pro" });
r = await newPro("POST", "/me/banner", imageForm(PNG, "image/png"), true);
assert.equal(r.data.error, "pro_profile_required");
step("bannière refusée à un utilisateur simple, et à un pro sans profil");

r = await paul("POST", "/me/banner", imageForm(PNG, "image/png"), true);
assert.equal(r.status, 201, JSON.stringify(r.data));
const bannerKey = r.data.bannerKey;
assert.ok(bannerKey.startsWith("public/banners/"));
r = await paul("GET", "/auth/me");
assert.equal(r.data.user.bannerKey, bannerKey);
r = await paul("GET", `/pros/${slug}`); // profil pas encore publié : visible par son propriétaire
assert.equal(r.status, 200);
assert.equal(r.data.pro.bannerKey, bannerKey);
r = await paul("POST", "/me/avatar", imageForm(PNG, "image/png"), true);
assert.equal(r.status, 201);
r = await paul("DELETE", "/me/banner");
assert.equal(r.status, 200);
file = await fetch(`${BASE}/files/${bannerKey}`);
assert.equal(file.status, 404);
step("professionnel : photo de profil et bannière, visible sur sa page publique, puis retirée");

// ---------- Contact WhatsApp à l'inscription ----------
const wa = WA();
const wendy = client();
r = await client()("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: "690000000", firstName: "Wendy", lastName: "Test", email: `wendy.noms${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" });
assert.equal(r.status, 422);
step("contact WhatsApp refusé s'il n'est pas au format international");
r = await wendy("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: wa, firstName: "Wendy", lastName: "Test", email: `wendy2.noms${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.user.whatsapp, wa);
assert.equal(r.data.user.phone, wa);
r = await client()("POST", "/auth/login", { identifier: wa, password: "motdepasse1" });
assert.equal(r.status, 200, JSON.stringify(r.data));
step("le numéro WhatsApp sert aussi à se connecter");
r = await client()("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: wa, firstName: "Sans", lastName: "Mail", password: "motdepasse1", countryCode: "CM" });
assert.equal(r.status, 422, "adresse e-mail obligatoire");
r = await client()("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: wa, firstName: "Frere", lastName: "Test", email: `frere.noms${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.user.whatsapp, wa);
assert.equal(r.data.user.phone, null);
step("numéro WhatsApp partagé : accepté avec une adresse e-mail, connexion par e-mail");
const shared = WA();
const pair = await Promise.all(["Duo1", "Duo2"].map((n) => client()("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: shared, firstName: n, lastName: "Test", email: `${n.toLowerCase()}.noms${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" })));
assert.deepEqual(pair.map((x) => x.status), [201, 201], JSON.stringify(pair.map((x) => x.data)));
assert.equal(pair.filter((x) => x.data.user.phone === shared).length, 1);
step("deux inscriptions simultanées avec le même numéro : les deux comptes créés");

// Compte existant sans numéro : il le renseigne depuis son profil.
sqlRun(`UPDATE users SET whatsapp = NULL WHERE id = '${anaId}'`);
r = await ana("GET", "/auth/me");
assert.equal(r.data.user.whatsapp, null);
r = await ana("PATCH", "/me", { whatsapp: "pas un numéro" });
assert.equal(r.status, 422);
r = await ana("PATCH", "/me", { whatsapp: "+237677112233" });
assert.equal(r.status, 200);
assert.equal(r.data.user.whatsapp, "+237677112233");
step("compte existant : contact WhatsApp ajouté depuis le profil");

// ---------- Changement d'adresse e-mail confirmé par code ----------
const newMail = `ana.nouvelle${stamp}@exemple.cm`;
r = await ana("POST", "/me/email/request", { email: newMail, password: "mauvais" });
assert.equal(r.data.error, "password_invalid");
r = await ana("POST", "/me/email/request", { email: `paul.noms${stamp}@exemple.cm`, password: "motdepasse1" });
assert.equal(r.status, 409);
r = await ana("POST", "/me/email/request", { email: newMail, password: "motdepasse1" });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.ok(r.data.devCode);
const mailCode = r.data.devCode;
r = await ana("GET", "/auth/me");
assert.equal(r.data.user.email, `ana.noms${stamp}@exemple.cm`);
step("l'adresse ne change pas avant la confirmation (mot de passe exigé, adresse prise refusée)");
r = await ana("POST", "/me/email/confirm", { code: mailCode === "000000" ? "111111" : "000000" });
assert.equal(r.data.error, "code_invalid");
r = await ana("POST", "/me/email/confirm", { code: mailCode });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.user.email, newMail);
assert.ok(r.data.user.emailVerifiedAt);
r = await client()("POST", "/auth/login", { identifier: newMail, password: "motdepasse1" });
assert.equal(r.status, 200);
r = await ana("POST", "/me/email/confirm", { code: mailCode });
assert.equal(r.data.error, "code_invalid");
step("code reçu sur la nouvelle adresse : adresse changée et vérifiée, code à usage unique");

console.log("Noms, photos, bannières, WhatsApp et e-mail : tout est bon.");
