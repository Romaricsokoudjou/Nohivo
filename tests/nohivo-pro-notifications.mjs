// NOHIVO PRO, lot 7 : copies des notifications importantes par e-mail et SMS (préférences, relais chaque minute).
// Le serveur doit tourner avec "wrangler dev --test-scheduled".
// Usage : PSQL_URL=postgres://... node tests/nohivo-pro-notifications.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
const stamp = Date.now();
const sqlRun = (q) => execSync(`psql "${PSQL}" -q -c "${q}"`);
const sqlValue = (q) => execSync(`psql "${PSQL}" -At -c "${q}"`).toString().trim();
// Lance la tâche de chaque minute (plusieurs fois si d'autres tests ont laissé des notifications en attente).
const tick = async () => {
  for (let i = 0; i < 5; i++) {
    await fetch(BASE + "/cdn-cgi/handler/scheduled?cron=" + encodeURIComponent("* * * * *")).then((r) => r.text());
    await new Promise((res) => setTimeout(res, 800));
    if (sqlValue("SELECT count(*) FROM notifications WHERE relay_state IS NULL AND created_at > now() - interval '1 hour'") === "0") return;
  }
};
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

const cat = await cli("GET", "/ref/catalog?lang=fr");
const trade = cat.data.categories.flatMap((c) => c.trades)[0];
const douala = (await cli("GET", "/ref/countries/CM/cities")).data.cities.find((c) => c.slug === "douala");

let r = await cli("GET", "/me/pro/notification-channels");
assert.equal(r.status, 401, "visiteur refusé");

r = await pro("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Nina", lastName: "Ewane", email: `nina${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id, accountType: "pro" });
assert.equal(r.status, 201);
r = await pro("PUT", "/me/pro", { displayName: `Nina Froid ${stamp}`, kind: "artisan", headline: "Froid", bio: "Réparation de réfrigérateurs à Douala.", yearsExperience: 4, cityId: douala.id, lat: 4.05, lng: 9.76, travelRadiusKm: 20, offersHomeService: true, offersWorkshopService: false });
assert.equal(r.status, 200, JSON.stringify(r.data));
const slug = r.data.slug;
await pro("PUT", "/me/pro/trades", { trades: [{ tradeId: trade.id, isPrimary: true }] });
await pro("POST", "/me/pro/publish", { published: true });
sqlRun(`UPDATE pro_profiles SET verification_status = 'approved' WHERE slug = '${slug}'`);
r = await cli("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Paul", lastName: "Mbia", email: `paul${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
assert.equal(r.status, 201);

r = await cli("GET", "/me/pro/notification-channels");
assert.equal(r.status, 404, "un client n'a pas de réglages NOHIVO PRO");

r = await pro("GET", "/me/pro/notification-channels");
assert.equal(r.status, 200, JSON.stringify(r.data));
const ch = r.data.channels;
assert.equal(ch.email.enabled, true, "e-mail actif par défaut");
assert.equal(ch.sms.enabled, true, "SMS actif par défaut");
assert.equal(ch.email.ready, true, "adresse e-mail vérifiée");
assert.equal(ch.email.address, `nina${stamp}@exemple.cm`);
assert.equal(typeof ch.email.available, "boolean");
assert.equal(ch.sms.available, false, "sans fournisseur SMS : en attente d'intégration");
assert.deepEqual(r.data.recent, []);
step("canaux et état réel (e-mail vérifié, SMS en attente d'intégration)");

r = await pro("PUT", "/me/pro/notification-channels", { sms: false });
assert.equal(r.status, 200);
assert.equal(r.data.channels.sms.enabled, false);
assert.equal(r.data.channels.email.enabled, true);
r = await pro("PUT", "/me/pro/notification-channels", { email: "oui" });
assert.equal(r.status, 422);
r = await pro("PUT", "/me/pro/notification-channels", { sms: true });
assert.equal(r.data.channels.sms.enabled, true);
step("activer et couper chaque canal");

// Une nouvelle demande crée une notification, relayée par la tâche de chaque minute.
r = await cli("POST", "/requests", { proSlug: slug, tradeId: trade.id, location: "at_home", cityId: douala.id, address: "Akwa", title: "Frigo en panne", description: "Le réfrigérateur ne refroidit plus depuis hier soir." });
assert.equal(r.status, 201, JSON.stringify(r.data));
const proUser = sqlValue(`SELECT user_id FROM pro_profiles WHERE slug = '${slug}'`);
assert.equal(sqlValue(`SELECT coalesce(relay_state, 'null') FROM notifications WHERE user_id = '${proUser}' AND type = 'request.new'`), "null");
await tick();
assert.equal(sqlValue(`SELECT relay_state FROM notifications WHERE user_id = '${proUser}' AND type = 'request.new'`), "seen", "notification traitée une seule fois");
// Sans fournisseur configuré, aucun envoi n'est enregistré.
assert.equal(sqlValue(`SELECT count(*) FROM notification_deliveries WHERE user_id = '${proUser}'`), "0");
step("relais chaque minute : notification traitée, rien d'envoyé sans fournisseur");

// Une notification ancienne n'est jamais relayée après coup.
sqlRun(`INSERT INTO notifications (user_id, type, title, created_at) VALUES ('${proUser}', 'request.new', 'Ancienne', now() - interval '2 hours')`);
await tick();
assert.equal(sqlValue(`SELECT coalesce(relay_state, 'null') FROM notifications WHERE user_id = '${proUser}' AND title = 'Ancienne'`), "null");
step("les notifications de plus d'une heure ne sont pas relayées");

// Le journal des envois est visible du professionnel seulement.
const nid = sqlValue(`SELECT id FROM notifications WHERE user_id = '${proUser}' AND type = 'request.new' AND title <> 'Ancienne' LIMIT 1`);
sqlRun(`INSERT INTO notification_deliveries (notification_id, user_id, channel, status) VALUES ('${nid}', '${proUser}', 'email', 'sent')`);
r = await pro("GET", "/me/pro/notification-channels");
assert.equal(r.data.recent.length, 1);
assert.equal(r.data.recent[0].channel, "email");
assert.equal(r.data.recent[0].status, "sent");
step("journal des derniers envois");

// Suspension du compte : le professionnel est prévenu (la notification part aussi par e-mail et SMS).
const admin = client();
r = await admin("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Ad", lastName: "Min", email: `adminnotif${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
sqlRun(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'adminnotif${stamp}@exemple.cm'`);
r = await admin("POST", `/admin/users/${proUser}/status`, { status: "suspended", reason: "Contrôle de documents." });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(sqlValue(`SELECT count(*) FROM notifications WHERE user_id = '${proUser}' AND type = 'account.suspended'`), "1");
assert.equal(sqlValue(`SELECT body FROM notifications WHERE user_id = '${proUser}' AND type = 'account.suspended'`).includes("Contrôle"), false, "le motif interne n'est pas envoyé");
await tick();
assert.equal(sqlValue(`SELECT relay_state FROM notifications WHERE user_id = '${proUser}' AND type = 'account.suspended'`), "seen");
r = await admin("POST", `/admin/users/${proUser}/status`, { status: "active", reason: "Documents conformes." });
assert.equal(sqlValue(`SELECT count(*) FROM notifications WHERE user_id = '${proUser}' AND type = 'account.active'`), "1");
step("suspension et réactivation du compte : le professionnel est prévenu");

console.log("NOHIVO PRO notifications : tous les tests passent");
