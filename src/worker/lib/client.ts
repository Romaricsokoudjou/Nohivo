import type { Context } from "hono";
import type { AppEnv } from "../env";

/**
 * True for the clients' NOHIVO Android app only (user agent NohivoApp). Professional accounts are created
 * everywhere else: NOHIVO WORKERS (Android app or icon on the iPhone) and the website.
 */
export function isClientAppRequest(c: Context<AppEnv>): boolean {
  return /NohivoApp/.test(c.req.header("user-agent") ?? "");
}
