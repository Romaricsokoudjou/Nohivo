// Prepare le compte Cloudflare avant un deploiement :
//  - verifie le jeton et determine le compte,
//  - cree le bucket R2 "nohivo-files" s'il n'existe pas,
//  - cree (ou met a jour) la configuration Hyperdrive "nohivo-db" vers Neon,
//  - inscrit l'identifiant Hyperdrive dans wrangler.jsonc pour ce deploiement.
// Variables : CLOUDFLARE_API_TOKEN, DATABASE_URL, CLOUDFLARE_ACCOUNT_ID (optionnel).
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const token = process.env.CLOUDFLARE_API_TOKEN;
const dbUrl = process.env.DATABASE_URL;
if (!token || !dbUrl) fail("CLOUDFLARE_API_TOKEN et DATABASE_URL sont requis.");

const BUCKET = "nohivo-files";
const HYPERDRIVE = "nohivo-db";
const root = join(import.meta.dirname, "..");

async function cf(path, init = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok && body.success !== false, status: res.status, body };
}
const errors = (r) => (r.body.errors || []).map((e) => `${e.code}: ${e.message}`).join("; ");

// Compte
let accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
if (!accountId) {
  const r = await cf("/accounts?per_page=50");
  if (!r.ok) fail(`Jeton Cloudflare refuse (${errors(r)}).`);
  if (r.body.result.length !== 1) {
    fail(`Le jeton donne acces a ${r.body.result.length} comptes : ajoutez le secret CLOUDFLARE_ACCOUNT_ID.`);
  }
  accountId = r.body.result[0].id;
}
console.log(`Compte Cloudflare : ${accountId}`);
if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `CLOUDFLARE_ACCOUNT_ID=${accountId}\n`);

// Hyperdrive (connexion directe, sans le pooler Neon)
const u = new URL(dbUrl);
const origin = {
  host: u.hostname.replace("-pooler.", "."),
  port: Number(u.port || 5432),
  database: decodeURIComponent(u.pathname.slice(1)),
  user: decodeURIComponent(u.username),
  password: decodeURIComponent(u.password),
  scheme: "postgres",
};
const list = await cf(`/accounts/${accountId}/hyperdrive/configs`);
if (!list.ok) fail(`Lecture Hyperdrive impossible (${errors(list)}). Le jeton doit avoir le droit Hyperdrive:Edit.`);
const existing = list.body.result.find((c) => c.name === HYPERDRIVE);
let hyperdriveId;
if (existing) {
  const upd = await cf(`/accounts/${accountId}/hyperdrive/configs/${existing.id}`, {
    method: "PATCH",
    body: JSON.stringify({ origin }),
  });
  if (!upd.ok) fail(`Mise a jour Hyperdrive impossible (${errors(upd)}).`);
  hyperdriveId = existing.id;
  console.log(`Hyperdrive ${HYPERDRIVE} : mis a jour`);
} else {
  const created = await cf(`/accounts/${accountId}/hyperdrive/configs`, {
    method: "POST",
    body: JSON.stringify({ name: HYPERDRIVE, origin }),
  });
  if (!created.ok) fail(`Creation Hyperdrive impossible (${errors(created)}).`);
  hyperdriveId = created.body.result.id;
  console.log(`Hyperdrive ${HYPERDRIVE} : cree`);
}

// R2
const bucket = await cf(`/accounts/${accountId}/r2/buckets/${BUCKET}`);
if (bucket.ok) {
  console.log(`Bucket R2 ${BUCKET} : present`);
} else {
  const created = await cf(`/accounts/${accountId}/r2/buckets`, { method: "POST", body: JSON.stringify({ name: BUCKET }) });
  if (!created.ok) {
    if (errors(created).includes("10042")) fail("R2 n'est pas active : Tableau de bord Cloudflare > R2 > activer, puis relancer.");
    fail(`Creation du bucket R2 impossible (${errors(created)}). Le jeton doit avoir le droit Account > Workers R2 Storage > Edit.`);
  }
  console.log(`Bucket R2 ${BUCKET} : cree`);
}

const wranglerPath = join(root, "wrangler.jsonc");
const conf = readFileSync(wranglerPath, "utf8").replace(
  /("binding":\s*"HYPERDRIVE",\s*"id":\s*")[^"]*(")/,
  `$1${hyperdriveId}$2`,
);
writeFileSync(wranglerPath, conf);
console.log(`Identifiant Hyperdrive inscrit : ${hyperdriveId}`);

function fail(msg) {
  console.error(`::error::${msg}`);
  process.exit(1);
}
