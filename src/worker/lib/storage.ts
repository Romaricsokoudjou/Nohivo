import { eq } from "drizzle-orm";
import type { Env } from "../env";
import { schema, type Database } from "../db/client";

/**
 * File storage. Uses the R2 bucket when it is bound; otherwise falls back to
 * the stored_files table so uploads keep working until R2 is enabled.
 */
export interface StoredObject {
  body: ReadableStream | Uint8Array;
  contentType: string;
}

export async function putObject(env: Env, db: Database, key: string, file: File): Promise<void> {
  if (env.FILES) {
    await env.FILES.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
    return;
  }
  const data = new Uint8Array(await file.arrayBuffer());
  await db.insert(schema.storedFiles).values({ key, contentType: file.type, size: data.byteLength, data });
}

export async function getObject(env: Env, db: Database, key: string): Promise<StoredObject | null> {
  if (env.FILES) {
    const object = await env.FILES.get(key);
    if (object) return { body: object.body, contentType: object.httpMetadata?.contentType ?? "application/octet-stream" };
  }
  const [row] = await db
    .select({ contentType: schema.storedFiles.contentType, data: schema.storedFiles.data })
    .from(schema.storedFiles)
    .where(eq(schema.storedFiles.key, key));
  return row ? { body: new Uint8Array(row.data), contentType: row.contentType } : null;
}

export async function deleteObject(env: Env, db: Database, key: string): Promise<void> {
  if (env.FILES) await env.FILES.delete(key);
  await db.delete(schema.storedFiles).where(eq(schema.storedFiles.key, key));
}
