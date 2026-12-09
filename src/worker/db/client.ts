import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

import type { Env } from "../env";

export function createDb(connectionString: string, viaHyperdrive = true) {
  const client = postgres(connectionString, {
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
