// Applique les migrations SQL de db/migrations dans l'ordre, une seule fois chacune.
// Usage : DATABASE_URL=postgres://... node scripts/migrate.mjs
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL manquant.");
  process.exit(1);
}

const dir = join(import.meta.dirname, "..", "db", "migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const db = postgres(url, { max: 1, onnotice: () => {} });

await db`CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
const done = new Set((await db`SELECT name FROM _migrations`).map((r) => r.name));

for (const file of files) {
  if (done.has(file)) continue;
  const statements = readFileSync(join(dir, file), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
  await db.begin(async (tx) => {
    for (const s of statements) await tx.unsafe(s);
    await tx`INSERT INTO _migrations (name) VALUES (${file})`;
  });
  console.log(`Migration appliquee : ${file}`);
}

await db.end();
console.log("Base a jour.");
