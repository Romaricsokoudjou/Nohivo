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

const warn = (msg) => console.log(`::warning::${msg}`);

// Hyperdrive (connexion directe, sans le pooler Neon). Facultatif : sans ce droit,
// le Worker se connecte directement a Neon avec le secret DATABASE_URL.
let hyperdriveId = null;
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
if (!list.ok) {
  warn(`Hyperdrive indisponible (${errors(list)}) : connexion directe a Neon.`);
} else {
  const existing = list.body.result.find((c) => c.name === HYPERDRIVE);
  const r = existing
    ? await cf(`/accounts/${accountId}/hyperdrive/configs/${existing.id}`, { method: "PATCH", body: JSON.stringify({ origin }) })
    : await cf(`/accounts/${accountId}/hyperdrive/configs`, { method: "POST", body: JSON.stringify({ name: HYPERDRIVE, origin }) });
  if (r.ok) {
    hyperdriveId = existing ? existing.id : r.body.result.id;
    console.log(`Hyperdrive ${HYPERDRIVE} : ${existing ? "mis a jour" : "cree"}`);
  } else {
    warn(`Hyperdrive non configure (${errors(r)}) : connexion directe a Neon.`);
  }
}

// R2. Facultatif : sans bucket, les fichiers sont conserves dans Postgres.
let r2Ready = (await cf(`/accounts/${accountId}/r2/buckets/${BUCKET}`)).ok;
if (r2Ready) {
  console.log(`Bucket R2 ${BUCKET} : present`);
} else {
  const created = await cf(`/accounts/${accountId}/r2/buckets`, { method: "POST", body: JSON.stringify({ name: BUCKET }) });
  r2Ready = created.ok;
  if (r2Ready) console.log(`Bucket R2 ${BUCKET} : cree`);
  else warn(`R2 indisponible (${errors(created)}) : fichiers conserves dans Postgres en attendant.`);
}

// Configuration du deploiement
const wranglerPath = join(root, "wrangler.jsonc");
const conf = JSON.parse(readFileSync(wranglerPath, "utf8"));
if (hyperdriveId) conf.hyperdrive = [{ binding: "HYPERDRIVE", id: hyperdriveId }];
else delete conf.hyperdrive;
if (r2Ready) conf.r2_buckets = [{ binding: "FILES", bucket_name: BUCKET }];
else delete conf.r2_buckets;
writeFileSync(wranglerPath, JSON.stringify(conf, null, 2));

// Secret transmis au Worker avec la version deployee (fichier temporaire hors du depot).
const secretsPath = join(process.env.RUNNER_TEMP || "/tmp", "nohivo-secrets.json");
writeFileSync(secretsPath, JSON.stringify({ DATABASE_URL: dbUrl }), { mode: 0o600 });
if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `SECRETS_FILE=${secretsPath}\n`);
console.log(`Base : ${hyperdriveId ? "Hyperdrive" : "connexion directe"} ; fichiers : ${r2Ready ? "R2" : "Postgres"}`);

function fail(msg) {
  console.error(`::error::${msg}`);
  process.exit(1);
}
