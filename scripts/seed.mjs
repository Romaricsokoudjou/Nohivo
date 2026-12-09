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
const db = postgres(url, { max: 1, onnotice: () => {} });

// --if-empty : n'applique les donnees que sur une base neuve (premier deploiement),
// pour ne jamais ecraser les modifications faites depuis l'administration.
if (process.argv.includes("--if-empty")) {
  const [{ n }] = await db`SELECT count(*)::int AS n FROM countries`;
  if (n > 0) {
    console.log("Donnees de reference deja presentes : rien a faire.");
    await db.end();
    process.exit(0);
  }
}
execFileSync(process.execPath, [join(root, "scripts", "build-seed.mjs")], { stdio: "inherit" });

await db.begin(async (tx) => {
  await tx.unsafe(readFileSync(join(root, "db", "seed", "seed.sql"), "utf8"));
});
await db.end();
console.log("Donnees de reference appliquees.");
