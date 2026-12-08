// A lancer apres `drizzle-kit generate` : drizzle place le type PostGIS entre guillemets,
// ce que Postgres refuse. Ce script corrige les fichiers de db/migrations.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dirname, "..", "db", "migrations");
for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
  const path = join(dir, file);
  const before = readFileSync(path, "utf8");
  const after = before.replaceAll('"geography(Point, 4326)"', "geography(Point, 4326)");
  if (after !== before) {
    writeFileSync(path, after);
    console.log(`Corrige : ${file}`);
  }
}
