import type { Context } from "hono";
import type { AppEnv } from "../env";
import { schema } from "../db/client";

export async function audit(
  c: Context<AppEnv>,
  action: string,
  entityType: string,
  entityId: string | null,
  details?: Record<string, unknown>,
) {
  await c.var.db.insert(schema.auditLogs).values({
    actorId: c.var.user?.id ?? null,
    action,
    entityType,
    entityId,
    details: details ?? null,
    ip: c.req.header("cf-connecting-ip") ?? null,
  });
}
