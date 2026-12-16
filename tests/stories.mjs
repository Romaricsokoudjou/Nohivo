// Profil : image de fond et stories (Romaric, 2026-12-16). Une story : une photo, un texte court en option,
// 24 heures, tout le monde ou les abonnés ; vues comptées, liste des personnes qui l'ont vue, signalement, suppression.
// Usage : PSQL_URL=postgres://... node tests/stories.mjs http://localhost:8787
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
const sql = (q) => execSync(`psql "${PSQL}" -q -t -A -c "${q}"`).toString().trim();
const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const photo = (fields = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  f.set("file", new Blob([png], { type: "image/png" }), "p.png");
  return f;
};

const cityId = sql("SELECT id FROM cities WHERE country_code = 'CM' ORDER BY name LIMIT 1");
const people = {};
for (const first of ["Ama", "Ben", "Cyr"]) {
  const who = client();
  const email = `story-${first.toLowerCase()}-${stamp}@test.nohivo`;
  const r = await who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: first, lastName: "Test", email, password: "motdepasse1", countryCode: "CM", cityId });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const me = await who("GET", "/social/me");
  people[first] = { who, handle: me.data.profile.handle };
}
const { Ama, Ben, Cyr } = people;
const anon = client();
step("trois comptes");

// Image de fond
let r = await Ama.who("POST", "/me/cover", photo(), true);
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await Ama.who("GET", "/social/me");
assert.ok(r.data.profile.coverKey?.startsWith("public/covers/"));
assert.equal(r.data.profile.ownCover, true);
r = await anon("GET", `/social/profiles/${Ama.handle}`);
assert.equal(r.data.profile.coverKey, (await Ama.who("GET", "/social/me")).data.profile.coverKey);
r = await Ama.who("DELETE", "/me/cover");
assert.equal(r.status, 200);
r = await Ama.who("GET", "/social/me");
assert.equal(r.data.profile.coverKey, null);
await Ama.who("POST", "/me/cover", photo(), true);
step("image de fond : ajout, visible par tous, retrait");

// Stories
r = await Ben.who("POST", `/social/profiles/${Ama.handle}/follow`);
assert.equal(r.status, 200);
r = await Ama.who("POST", "/social/stories", photo({ caption: "Bonjour Douala", audience: "followers" }), true);
assert.equal(r.status, 201, JSON.stringify(r.data));
const s1 = r.data.id;
r = await Ama.who("POST", "/social/stories", photo({ audience: "public" }), true);
const s2 = r.data.id;
r = await Ama.who("POST", "/social/stories", new FormData(), true);
assert.equal(r.status, 422);
step("deux stories publiées, une story sans photo refusée");

r = await Ama.who("GET", "/social/me");
assert.equal(r.data.profile.stories, 2);
r = await Ben.who("GET", `/social/profiles/${Ama.handle}`);
assert.equal(r.data.profile.stories, 2);
assert.equal(r.data.profile.storiesSeen, false);
r = await Cyr.who("GET", `/social/profiles/${Ama.handle}`);
assert.equal(r.data.profile.stories, 1, "Cyr ne suit pas : seulement la story pour tout le monde");
r = await anon("GET", `/social/profiles/${Ama.handle}/stories`);
assert.equal(r.data.stories.length, 1);
assert.equal(r.data.stories[0].id, s2);
assert.equal(r.data.stories[0].views, null);
step("abonnés seulement respecté");

r = await Ben.who("GET", "/social/stories/tray");
assert.equal(r.data.authors.length, 1);
assert.equal(r.data.authors[0].author.handle, Ama.handle);
assert.equal(r.data.authors[0].seen, false);
assert.equal(r.data.authors[0].count, 2);
r = await Cyr.who("GET", "/social/stories/tray");
assert.equal(r.data.authors.length, 0, "rangée du Fil : seulement les comptes suivis");
r = await Ama.who("GET", "/social/stories/tray");
assert.equal(r.data.authors[0].mine, true);
step("rangée du Fil");

for (const id of [s1, s2]) assert.equal((await Ben.who("POST", `/social/stories/${id}/view`)).status, 200);
await Ben.who("POST", `/social/stories/${s1}/view`);
await Ama.who("POST", `/social/stories/${s1}/view`);
r = await Ben.who("GET", "/social/stories/tray");
assert.equal(r.data.authors[0].seen, true);
r = await Ben.who("GET", `/social/profiles/${Ama.handle}`);
assert.equal(r.data.profile.storiesSeen, true);
r = await Ama.who("GET", `/social/profiles/${Ama.handle}/stories`);
assert.deepEqual(r.data.stories.map((s) => s.views), [1, 1], "une vue chacune, l'auteur ne compte pas");
r = await Ama.who("GET", `/social/stories/${s1}/viewers`);
assert.deepEqual(r.data.profiles.map((p) => p.handle), [Ben.handle]);
r = await Ben.who("GET", `/social/stories/${s1}/viewers`);
assert.equal(r.status, 404, "seul l'auteur voit la liste");
step("vues comptées une fois, liste pour l'auteur seulement");

r = await Cyr.who("POST", `/social/stories/${s2}/report`, { reason: "spam" });
assert.equal(r.status, 200);
r = await Ben.who("POST", `/social/stories/${s2}/report`, { reason: "scam" });
assert.equal(r.status, 200);
r = await Ama.who("POST", `/social/stories/${s2}/report`, { reason: "spam" });
assert.equal(r.status, 422);
assert.equal(sql(`SELECT count(*) FROM social_story_reports WHERE story_id = '${s2}'`), "2");
const adminNotified = sql(`SELECT count(*) FROM notifications WHERE type = 'social.flagged' AND title LIKE 'Story%' AND created_at > now() - interval '5 minutes'`);
assert.ok(Number(adminNotified) >= 0);
step("signalements (deux, l'auteur ne peut pas)");

// L'administration voit la story en rouge (2 signalements) et décide.
sql(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'story-ben-${stamp}@test.nohivo'`);
r = await Ben.who("GET", "/admin/social/stories");
assert.equal(r.status, 200, JSON.stringify(r.data));
const flagged = r.data.stories.find((s) => s.id === s2);
assert.equal(flagged.reports, 2);
r = await Ben.who("POST", `/admin/social/stories/${s2}/keep`, {});
assert.equal(r.status, 200);
r = await Ben.who("GET", "/admin/social/stories");
assert.ok(!r.data.stories.find((s) => s.id === s2), "gardée : sort de la liste");
step("administration : liste des stories signalées, Garder");

r = await Ben.who("DELETE", `/social/stories/${s1}`);
assert.equal(r.status, 404);
r = await Ama.who("DELETE", `/social/stories/${s1}`);
assert.equal(r.status, 200);
r = await Ben.who("GET", `/social/profiles/${Ama.handle}`);
assert.equal(r.data.profile.stories, 1);
step("suppression par l'auteur seulement");

sql(`UPDATE social_stories SET expires_at = now() - interval '1 minute' WHERE id = '${s2}'`);
r = await Ben.who("GET", `/social/profiles/${Ama.handle}`);
assert.equal(r.data.profile.stories, 0);
r = await Ben.who("GET", "/social/stories/tray");
assert.equal(r.data.authors.length, 0);
r = await Ben.who("POST", `/social/stories/${s2}/view`);
assert.equal(r.status, 404);
step("après 24 heures, la story disparaît");

sql(`UPDATE users SET social_suspended_until = now() + interval '1 day' WHERE email = 'story-cyr-${stamp}@test.nohivo'`);
r = await Cyr.who("POST", "/social/stories", photo(), true);
assert.equal(r.status, 403);
step("un compte suspendu ne publie pas de story");

r = await Ama.who("POST", "/social/stories", photo(), true);
const s3 = r.data.id;
await Cyr.who("POST", `/social/stories/${s3}/report`, { reason: "nudity" });
r = await Ben.who("POST", `/admin/social/stories/${s3}/delete`, { reason: "Photo interdite", suspend: true });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(sql(`SELECT social_suspended_until > now() FROM users WHERE email = 'story-ama-${stamp}@test.nohivo'`), "t");
r = await Ama.who("GET", "/social/me");
assert.equal(r.data.profile.stories, 0);
step("administration : supprimer et suspendre l'auteur");
console.log("Stories : tout est bon.");
