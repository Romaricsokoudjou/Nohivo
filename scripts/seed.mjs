// Regenere puis applique les donnees de reference (pays, villes, devises, catalogue, roles, commissions).
// Le script est idempotent. Usage : DATABASE_URL=postgres://... node scripts/seed.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL manquant.");
  process.exit(1);
}

const root = join(import.meta.dirname, "..");
execFileSync(process.execPath, [join(root, "scripts", "build-seed.mjs")], { stdio: "inherit" });

const db = postgres(url, { max: 1, onnotice: () => {} });
await db.begin(async (tx) => {
  await tx.unsafe(readFileSync(join(root, "db", "seed", "seed.sql"), "utf8"));
});
await db.end();
console.log("Donnees de reference appliquees.");
