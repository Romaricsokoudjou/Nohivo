import type { Context } from "hono";
import type { AppEnv } from "../env";

/** True when the request comes from the Android or iPhone app rather than the website. */
export function isAppRequest(c: Context<AppEnv>): boolean {
  if (c.req.header("x-nohivo-client") === "app") return true;
  return /NohivoApp/.test(c.req.header("user-agent") ?? "");
}
