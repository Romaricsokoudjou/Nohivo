import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

/**
 * One SignalHub per user. Every open tab or app of that user keeps a WebSocket
 * to it; the API pushes events (new message, incoming call, call answer, ICE
 * candidates, hang up) which are relayed to all of the user's sockets.
 * Sockets use the hibernation API, so an idle connection costs nothing.
 */
export class SignalHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return new Response("not found", { status: 404 });
  }

  /** Sends an event to every connected socket of this user. Returns how many received it. */
  async send(event: unknown): Promise<number> {
    const data = JSON.stringify(event);
    let delivered = 0;
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(data);
        delivered++;
      } catch {
        // Socket already closing.
      }
    }
    return delivered;
  }

  async webSocketMessage() {
    // Clients only listen; pings are answered by the auto response.
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code, "closed");
    } catch {
      // Already closed.
    }
  }
}

/** Pushes an event to a user if the realtime hub is configured. Never throws. */
export async function pushToUser(env: Env, userId: string, event: Record<string, unknown>): Promise<number> {
  if (!env.SIGNALS) return 0;
  try {
    const stub = env.SIGNALS.get(env.SIGNALS.idFromName(userId));
    return await stub.send(event);
  } catch (e) {
    console.error("realtime push failed", (e as Error).message);
    return 0;
  }
}
