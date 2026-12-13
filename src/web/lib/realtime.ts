/**
 * Realtime channel: a single WebSocket per tab to the user's hub.
 * Carries new-message signals, incoming calls and call signalling.
 * Reconnects on its own; the rest of the app keeps polling as a fallback.
 */
export type RealtimeEvent =
  | { type: "message"; conversationId: string }
  | { type: "call.ring"; call: { id: string; conversationId: string; video: boolean; callerName: string } }
  | { type: "call.answer"; callId: string; answer: string }
  | { type: "call.ice"; callId: string; candidates: RTCIceCandidateInit[] }
  | { type: "call.taken"; callId: string }
  | { type: "call.end"; callId: string; status: string }
  /** NOHIVO GO and DELIVERY: a ride changed (accepted, driver arrived, started, completed, cancelled). */
  | { type: "ride.update"; rideId: string }
  /** Live position of the driver of a ride, sent to its client. */
  | { type: "ride.location"; rideId: string; lat: number; lng: number; at: string };

type Listener = (event: RealtimeEvent) => void;

const listeners = new Set<Listener>();
let socket: WebSocket | null = null;
let wanted = false;
let retry = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let pingTimer: ReturnType<typeof setInterval> | undefined;
let connected = false;

function open() {
  if (!wanted || socket) return;
  const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/v1/realtime`;
  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch {
    return schedule();
  }
  socket = ws;
  ws.onopen = () => {
    retry = 0;
    connected = true;
    clearInterval(pingTimer);
    pingTimer = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send("ping"), 25_000);
  };
  ws.onmessage = (e) => {
    if (e.data === "pong") return;
    try {
      const event = JSON.parse(e.data as string) as RealtimeEvent;
      listeners.forEach((l) => l(event));
    } catch {
      // Ignore malformed frames.
    }
  };
  ws.onclose = () => {
    clearInterval(pingTimer);
    connected = false;
    if (socket === ws) socket = null;
    schedule();
  };
}

function schedule() {
  if (!wanted) return;
  clearTimeout(retryTimer);
  const delay = Math.min(30_000, 1000 * 2 ** retry++);
  retryTimer = setTimeout(open, delay);
}

export const realtime = {
  start() {
    wanted = true;
    open();
  },
  stop() {
    wanted = false;
    clearTimeout(retryTimer);
    clearInterval(pingTimer);
    socket?.close();
    socket = null;
    connected = false;
  },
  /** Reconnects right away (e.g. when the app comes back to the foreground). */
  wake() {
    if (wanted && !socket) {
      retry = 0;
      open();
    }
  },
  get connected() {
    return connected;
  },
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
