/**
 * The API handler, registered once by index.ts, so that a route (Assistant NOHIVO) can read other routes as the
 * signed-in person, with exactly their rights, without importing index.ts.
 */
type Handler = (req: Request, env: unknown, ctx: ExecutionContext) => Response | Promise<Response>;
let handler: Handler | null = null;
export function setInternalHandler(h: Handler) { handler = h; }
export function internalHandler() {
  if (!handler) throw new Error("internal handler not set");
  return handler;
}
