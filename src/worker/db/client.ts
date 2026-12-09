import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

import type { Env } from "../env";

/**
 * Accepts the string as copied from the Neon console: tolerates a leading "psql", quotes and spaces,
 * and drops channel_binding, which the Workers runtime cannot negotiate.
 */
export function cleanConnectionString(raw: string) {
  let s = raw.trim().replace(/^psql\s+/, "").trim().replace(/^['"]|['"]$/g, "").trim();
  try {
    const u = new URL(s);
    u.searchParams.delete("channel_binding");
    if (!u.searchParams.has("sslmode") && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) u.searchParams.set("sslmode", "require");
    s = u.toString();
  } catch {
    // Leave it untouched; postgres() will report the problem.
  }
  return s;
}

export function createDb(connectionString: string, viaHyperdrive = true) {
  const client = postgres(viaHyperdrive ? connectionString : cleanConnectionString(connectionString), {
    max: 5,
    fetch_types: false,
    // Prepared statements are cached by Hyperdrive; Neon's pooler is used directly otherwise.
    prepare: viaHyperdrive,
  });
  return { db: drizzle(client, { schema }), client };
}

export function createDbFromEnv(env: Env) {
  if (env.HYPERDRIVE) return createDb(env.HYPERDRIVE.connectionString, true);
  if (env.DATABASE_URL) return createDb(env.DATABASE_URL, false);
  throw new Error("No database configured: bind HYPERDRIVE or set the DATABASE_URL secret.");
}

export type Database = ReturnType<typeof createDb>["db"];
export { schema };
