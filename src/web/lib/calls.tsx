import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { Mic, MicOff, Phone, PhoneOff, RefreshCw, Video, VideoOff } from "lucide-react";
import { api, ApiRequestError } from "./api";
import { useAuth } from "./auth";
import { useI18n } from "./i18n";
import { realtime, type RealtimeEvent } from "./realtime";
import { syncPush } from "./push";

/**
 * In-app audio and video calls between a client and a professional.
 * WebRTC peer to peer; the server only relays the offer, the answer and late
 * ICE candidates, and keeps the call history in the conversation.
 */

type Phase = "idle" | "preparing" | "outgoing" | "incoming" | "connecting" | "active" | "ended";

interface CallState {
  phase: Phase;
  callId: string | null;
  conversationId: string | null;
  otherName: string;
  video: boolean;
  mine: boolean;
  /** Outcome shown on the end screen. */
  outcome: "ended" | "missed" | "declined" | "failed" | "busy" | "media" | "unsupported" | null;
  startedAt: number | null;
}

interface IncomingCall { id: string; conversationId: string; video: boolean; callerName: string }

interface CallsApi {
  startCall: (conversationId: string, otherName: string, video: boolean) => void;
  notifyIncoming: (call: IncomingCall | null) => void;
  busy: boolean;
}

const CallsContext = createContext<CallsApi | null>(null);

export function useCalls() {
  const ctx = useContext(CallsContext);
  if (!ctx) throw new Error("useCalls outside CallProvider");
  return ctx;
}

const RING_MS = 45_000;
const IDLE: CallState = { phase: "idle", callId: null, conversationId: null, otherName: "", video: false, mine: false, outcome: null, startedAt: null };

let iceCache: { servers: RTCIceServer[]; at: number } | null = null;
async function getIceServers(): Promise<RTCIceServer[]> {
  if (iceCache && Date.now() - iceCache.at < 30 * 60_000) return iceCache.servers;
  const r = await api.get<{ iceServers: RTCIceServer[] }>("/calls/ice-servers").catch(() => null);
  const servers = r?.iceServers ?? [{ urls: "stun:stun.cloudflare.com:3478" }];
  iceCache = { servers, at: Date.now() };
  return servers;
}

/** Waits for ICE gathering so the SDP already holds the candidates (bounded, trickle covers the rest). */
function waitForIce(pc: RTCPeerConnection, ms: number) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      pc.removeEventListener("icegatheringstatechange", check);
      clearTimeout(timer);
      resolve();
    };
    const check = () => pc.iceGatheringState === "complete" && done();
    const timer = setTimeout(done, ms);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

/**
 * One audio context for the whole app, unlocked by the first tap or key press.
 * Browsers (iPhone above all) refuse to start sound without a user gesture, so a context
 * created later, when a call arrives, would stay silent. Unlocked early, it can ring at any time.
 */
let sharedCtx: AudioContext | null = null;
function audioContext(): AudioContext | null {
  try {
    if (!sharedCtx || sharedCtx.state === "closed") {
      const Ctor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      sharedCtx = new Ctor();
    }
    if (sharedCtx.state !== "running") void sharedCtx.resume().catch(() => null);
    return sharedCtx;
  } catch {
    return null;
  }
}

if (typeof window !== "undefined") {
  const unlock = () => {
    const ctx = audioContext();
    if (!ctx) return;
    // A silent sample really unlocks output on iOS.
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, 22050);
    src.connect(ctx.destination);
    src.start(0);
    if (ctx.state === "running") {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
      window.removeEventListener("touchend", unlock, true);
    }
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
  window.addEventListener("touchend", unlock, true);
  // Back from the background: the context may have been suspended.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && sharedCtx && sharedCtx.state !== "running") void sharedCtx.resume().catch(() => null);
  });
}

/** Ringtones made with Web Audio: no file to download, works offline. */
function createTone(kind: "ring" | "ringback" | "alarm") {
  let timer: ReturnType<typeof setInterval> | undefined;
  let active = false;
  const voices: { osc: OscillatorNode; gain: GainNode }[] = [];
  const beep = () => {
    const ctx = audioContext();
    if (!ctx || !active) return;
    const now = ctx.currentTime;
    // Ring: two quick double tones, like a phone. Ringback: one long, soft tone.
    // Alarm (new order in NOHIVO RIDE): louder and faster, high notes that carry.
    const notes = kind === "alarm" ? [[1320, 0], [990, 0.15], [1320, 0.3], [990, 0.45], [1320, 0.6], [990, 0.75]]
      : kind === "ring" ? [[880, 0], [660, 0.2], [880, 0.6], [660, 0.8]] : [[440, 0]];
    notes.forEach(([f, at]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = f;
      if (kind === "alarm") osc.type = "square";
      const len = kind === "alarm" ? 0.13 : kind === "ring" ? 0.18 : 1;
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(kind === "alarm" ? 1 : kind === "ring" ? 0.4 : 0.08, now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + len);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + at);
      osc.stop(now + at + len + 0.05);
      const voice = { osc, gain };
      voices.push(voice);
      osc.onended = () => {
        gain.disconnect();
        voices.splice(voices.indexOf(voice), 1);
      };
    });
    if (kind !== "ringback" && "vibrate" in navigator) navigator.vibrate?.(kind === "alarm" ? [700, 200, 700] : [400, 200, 400]);
  };
  return {
    start() {
      active = true;
      beep();
      timer = setInterval(beep, kind === "alarm" ? 1400 : kind === "ring" ? 2200 : 3000);
    },
    stop() {
      active = false;
      clearInterval(timer);
      voices.splice(0).forEach(({ osc, gain }) => {
        try {
          osc.stop();
        } catch {
          // Already stopped.
        }
        gain.disconnect();
      });
      if ("vibrate" in navigator) navigator.vibrate?.(0);
    },
  };
}


/**
 * Rings loudly (and vibrates) for a new order in NOHIVO RIDE, until stop() or `seconds` have passed.
 * The sound plays only once the page has been touched since it opened (a browser rule).
 */
export function startOfferRing(seconds = 30) {
  const tone = createTone("alarm");
  tone.start();
  const t = setTimeout(() => tone.stop(), seconds * 1000);
  return () => { clearTimeout(t); tone.stop(); };
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [state, setState] = useState<CallState>(IDLE);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const pendingIce = useRef<RTCIceCandidateInit[]>([]);
  const outgoingIce = useRef<RTCIceCandidateInit[]>([]);
  const iceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const timers = useRef<ReturnType<typeof setTimeout | typeof setInterval>[]>([]);
  const tone = useRef<ReturnType<typeof createTone> | null>(null);
  const facing = useRef<"user" | "environment">("user");
  const declined = useRef(new Set<string>());

  // Realtime connection follows the signed-in user.
  useEffect(() => {
    if (!user) return realtime.stop();
    realtime.start();
    void syncPush();
    const wake = () => document.visibilityState === "visible" && realtime.wake();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [user]);

  const stopTone = () => {
    tone.current?.stop();
    tone.current = null;
  };
  const playTone = (kind: "ring" | "ringback") => {
    stopTone();
    tone.current = createTone(kind);
    tone.current.start();
  };

  const cleanup = useCallback(() => {
    stopTone();
    timers.current.forEach((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
    timers.current.forEach((t) => clearInterval(t as ReturnType<typeof setInterval>));
    timers.current = [];
    clearTimeout(iceTimer.current);
    pcRef.current?.close();
    pcRef.current = null;
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    pendingIce.current = [];
    outgoingIce.current = [];
    setLocal(null);
    setRemote(null);
    setMuted(false);
    setCameraOff(false);
  }, []);

  const finish = useCallback((outcome: CallState["outcome"]) => {
    cleanup();
    setState((s) => ({ ...s, phase: "ended", outcome }));
    const keep = outcome === "missed" && stateRef.current.mine;
    if (!keep) timers.current.push(setTimeout(() => setState(IDLE), 2500));
  }, [cleanup]);

  const hangup = useCallback(() => {
    const s = stateRef.current;
    if (s.callId) void api.post(`/calls/${s.callId}/end`).catch(() => null);
    if (s.phase === "outgoing" || s.phase === "preparing") finish("missed");
    else if (s.phase === "incoming") {
      if (s.callId) declined.current.add(s.callId);
      cleanup();
      setState(IDLE);
    } else finish("ended");
  }, [cleanup, finish]);

  const flushIce = useCallback(() => {
    const id = stateRef.current.callId;
    if (!id || !outgoingIce.current.length) return;
    const candidates = outgoingIce.current.splice(0, 30);
    void api.post(`/calls/${id}/ice`, { candidates }).catch(() => null);
  }, []);

  const createPeer = useCallback(async () => {
    const pc = new RTCPeerConnection({ iceServers: await getIceServers() });
    pcRef.current = pc;
    const stream = new MediaStream();
    setRemote(stream);
    pc.ontrack = (e) => {
      stream.addTrack(e.track);
      setRemote(new MediaStream(stream.getTracks()));
    };
    pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      outgoingIce.current.push(e.candidate.toJSON());
      clearTimeout(iceTimer.current);
      iceTimer.current = setTimeout(flushIce, 300);
    };
    pc.onconnectionstatechange = () => {
      if (pc !== pcRef.current) return;
      if (pc.connectionState === "connected") {
        setState((s) => (s.phase === "active" ? s : { ...s, phase: "active", startedAt: Date.now() }));
      } else if (pc.connectionState === "failed") {
        const id = stateRef.current.callId;
        if (id) void api.post(`/calls/${id}/end`).catch(() => null);
        finish("failed");
      }
    };
    localRef.current?.getTracks().forEach((t) => pc.addTrack(t, localRef.current!));
    return pc;
  }, [finish, flushIce]);

  const getMedia = async (video: boolean) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: video ? { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } } : false,
    });
    localRef.current = stream;
    setLocal(stream);
    return stream;
  };

  const supported = () => typeof RTCPeerConnection !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

  const applyAnswer = useCallback(async (answer: string) => {
    const pc = pcRef.current;
    if (!pc || pc.signalingState !== "have-local-offer") return;
    stopTone();
    setState((s) => ({ ...s, phase: "connecting" }));
    await pc.setRemoteDescription({ type: "answer", sdp: answer });
    for (const c of pendingIce.current.splice(0)) await pc.addIceCandidate(c).catch(() => null);
    flushIce();
  }, [flushIce]);

  const startCall = useCallback((conversationId: string, otherName: string, video: boolean) => {
    if (stateRef.current.phase !== "idle" && stateRef.current.phase !== "ended") return;
    cleanup();
    if (!supported()) {
      setState({ ...IDLE, phase: "ended", otherName, conversationId, video, mine: true, outcome: "unsupported" });
      return;
    }
    setState({ ...IDLE, phase: "preparing", conversationId, otherName, video, mine: true });
    void (async () => {
      try {
        await getMedia(video);
      } catch {
        cleanup();
        setState((s) => ({ ...s, phase: "ended", outcome: "media" }));
        return;
      }
      try {
        const pc = await createPeer();
        await pc.setLocalDescription(await pc.createOffer());
        await waitForIce(pc, 2500);
        if (pcRef.current !== pc) return;
        outgoingIce.current = [];
        const r = await api.post<{ call: { id: string } }>(`/conversations/${conversationId}/calls`, { video, offer: pc.localDescription!.sdp });
        if (pcRef.current !== pc) {
          void api.post(`/calls/${r.call.id}/end`).catch(() => null);
          return;
        }
        setState((s) => ({ ...s, phase: "outgoing", callId: r.call.id }));
        playTone("ringback");
        // Fallback when the realtime channel is down: poll the call state.
        timers.current.push(setInterval(async () => {
          const st = stateRef.current;
          if (st.callId !== r.call.id || (st.phase !== "outgoing" && st.phase !== "connecting" && st.phase !== "active")) return;
          const c = await api.get<{ call: { status: string; answer: string | null } }>(`/calls/${r.call.id}`).catch(() => null);
          if (!c) return;
          if (c.call.answer && st.phase === "outgoing") await applyAnswer(c.call.answer).catch(() => null);
          if (["ended", "declined", "missed", "cancelled"].includes(c.call.status) && stateRef.current.callId === r.call.id) {
            finish(c.call.status === "declined" ? "declined" : c.call.status === "missed" ? "missed" : "ended");
          }
        }, realtime.connected ? 6000 : 2000));
        timers.current.push(setTimeout(() => {
          if (stateRef.current.callId === r.call.id && stateRef.current.phase === "outgoing") hangup();
        }, RING_MS));
      } catch (e) {
        const code = (e as ApiRequestError).code;
        finish(code === "too_many_calls" ? "busy" : "failed");
      }
    })();
  }, [applyAnswer, cleanup, createPeer, finish, hangup]);

  const accept = useCallback(() => {
    const s = stateRef.current;
    if (s.phase !== "incoming" || !s.callId) return;
    stopTone();
    setState((x) => ({ ...x, phase: "connecting" }));
    void (async () => {
      try {
        const r = await api.get<{ call: { status: string; offer: string | null } }>(`/calls/${s.callId}`);
        if (r.call.status !== "ringing" || !r.call.offer) return finish("missed");
        if (!supported()) return finish("unsupported");
        try {
          await getMedia(s.video);
        } catch {
          void api.post(`/calls/${s.callId}/end`).catch(() => null);
          return finish("media");
        }
        const pc = await createPeer();
        await pc.setRemoteDescription({ type: "offer", sdp: r.call.offer });
        for (const c of pendingIce.current.splice(0)) await pc.addIceCandidate(c).catch(() => null);
        await pc.setLocalDescription(await pc.createAnswer());
        await waitForIce(pc, 2000);
        outgoingIce.current = [];
        await api.post(`/calls/${s.callId}/answer`, { answer: pc.localDescription!.sdp });
        timers.current.push(setInterval(async () => {
          if (realtime.connected || stateRef.current.callId !== s.callId) return;
          const c = await api.get<{ call: { status: string } }>(`/calls/${s.callId}`).catch(() => null);
          if (c && c.call.status !== "active" && stateRef.current.callId === s.callId) finish("ended");
        }, 4000));
      } catch {
        void api.post(`/calls/${s.callId}/end`).catch(() => null);
        finish("failed");
      }
    })();
  }, [createPeer, finish]);

  const notifyIncoming = useCallback((call: IncomingCall | null) => {
    if (!call || declined.current.has(call.id)) return;
    const s = stateRef.current;
    if (s.callId === call.id) return;
    if (s.phase !== "idle" && s.phase !== "ended") {
      // Already in a call: let the caller know this line is busy.
      void api.post(`/calls/${call.id}/end`).catch(() => null);
      return;
    }
    cleanup();
    setState({ ...IDLE, phase: "incoming", callId: call.id, conversationId: call.conversationId, otherName: call.callerName, video: call.video });
    playTone("ring");
    timers.current.push(setTimeout(() => {
      if (stateRef.current.callId === call.id && stateRef.current.phase === "incoming") {
        cleanup();
        setState(IDLE);
      }
    }, RING_MS));
  }, [cleanup]);

  // Realtime signalling.
  useEffect(() => realtime.subscribe((e: RealtimeEvent) => {
    const s = stateRef.current;
    if (e.type === "call.ring") notifyIncoming(e.call);
    else if (e.type === "call.answer" && e.callId === s.callId) void applyAnswer(e.answer).catch(() => finish("failed"));
    else if (e.type === "call.ice" && e.callId === s.callId) {
      const pc = pcRef.current;
      if (pc?.remoteDescription) e.candidates.forEach((c) => void pc.addIceCandidate(c).catch(() => null));
      else pendingIce.current.push(...e.candidates);
    } else if (e.type === "call.taken" && e.callId === s.callId && s.phase === "incoming") {
      cleanup();
      setState(IDLE);
    } else if (e.type === "call.end" && e.callId === s.callId && s.phase !== "ended") {
      if (s.phase === "incoming") {
        cleanup();
        setState(IDLE);
      } else finish(e.status === "declined" ? "declined" : e.status === "missed" && s.mine ? "missed" : "ended");
    }
  }), [applyAnswer, cleanup, finish, notifyIncoming]);

  // Leaving the page ends the call cleanly.
  useEffect(() => {
    const leave = () => {
      const s = stateRef.current;
      if (s.callId && s.phase !== "idle" && s.phase !== "ended" && s.phase !== "incoming") {
        navigator.sendBeacon?.(`/api/v1/calls/${s.callId}/end`);
      }
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, []);

  const toggleMute = () => {
    const next = !muted;
    localRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  };
  const toggleCamera = () => {
    const next = !cameraOff;
    localRef.current?.getVideoTracks().forEach((t) => (t.enabled = !next));
    setCameraOff(next);
  };
  const switchCamera = async () => {
    const pc = pcRef.current;
    const old = localRef.current?.getVideoTracks()[0];
    if (!pc || !old) return;
    facing.current = facing.current === "user" ? "environment" : "user";
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing.current } });
      const track = s.getVideoTracks()[0];
      const sender = pc.getSenders().find((x) => x.track?.kind === "video");
      await sender?.replaceTrack(track);
      old.stop();
      localRef.current!.removeTrack(old);
      localRef.current!.addTrack(track);
      setLocal(new MediaStream(localRef.current!.getTracks()));
    } catch {
      facing.current = facing.current === "user" ? "environment" : "user";
    }
  };

  const value = useMemo<CallsApi>(() => ({ startCall, notifyIncoming, busy: state.phase !== "idle" && state.phase !== "ended" }), [startCall, notifyIncoming, state.phase]);

  return (
    <CallsContext.Provider value={value}>
      {children}
      {state.phase !== "idle" && (
        <CallScreen state={state} local={local} remote={remote} muted={muted} cameraOff={cameraOff}
          onAccept={accept} onHangup={hangup} onMute={toggleMute} onCamera={toggleCamera} onSwitch={switchCamera}
          onClose={() => { cleanup(); setState(IDLE); }} />
      )}
    </CallsContext.Provider>
  );
}

function RemoteAudio({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) {
      ref.current.srcObject = stream;
      void ref.current.play().catch(() => null);
    }
  }, [stream]);
  return <audio ref={ref} autoPlay />;
}

function MediaView({ stream, muted, className, mirror }: { stream: MediaStream | null; muted?: boolean; className?: string; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) {
      ref.current.srcObject = stream;
      void ref.current.play().catch(() => null);
    }
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} style={mirror ? { transform: "scaleX(-1)" } : undefined} />;
}

function Duration({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return <>{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`}</>;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
}

function CallScreen(props: {
  state: CallState; local: MediaStream | null; remote: MediaStream | null; muted: boolean; cameraOff: boolean;
  onAccept: () => void; onHangup: () => void; onMute: () => void; onCamera: () => void; onSwitch: () => void; onClose: () => void;
}) {
  const { state, local, remote, muted, cameraOff } = props;
  const { lang } = useI18n();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const hasRemoteVideo = state.video && !!remote?.getVideoTracks().length;
  const live = state.phase === "active" || state.phase === "connecting";

  const status = (() => {
    switch (state.phase) {
      case "preparing": return l("Préparation de l'appel…", "Preparing the call…");
      case "outgoing": return l("Appel en cours… ça sonne", "Calling… ringing");
      case "incoming": return state.video ? l("Appel vidéo entrant", "Incoming video call") : l("Appel entrant", "Incoming call");
      case "connecting": return l("Connexion…", "Connecting…");
      case "active": return null;
      case "ended":
        switch (state.outcome) {
          case "missed": return state.mine ? l("Pas de réponse", "No answer") : l("Appel manqué", "Missed call");
          case "declined": return l("Appel refusé", "Call declined");
          case "failed": return l("La connexion n'a pas pu être établie.", "The connection could not be established.");
          case "busy": return l("Trop d'appels en peu de temps. Réessayez dans une minute.", "Too many calls in a short time. Try again in a minute.");
          case "media": return state.video
            ? l("Autorisez l'accès au micro et à la caméra pour appeler.", "Allow microphone and camera access to call.")
            : l("Autorisez l'accès au micro pour appeler.", "Allow microphone access to call.");
          case "unsupported": return l("Votre navigateur ne permet pas les appels. Mettez-le à jour.", "Your browser does not support calls. Please update it.");
          default: return l("Appel terminé", "Call ended");
        }
      default: return null;
    }
  })();

  const round = "flex h-14 w-14 items-center justify-center rounded-full transition focus:outline-none focus-visible:ring-4 focus-visible:ring-gold-400";

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-brand-950 text-white" role="dialog" aria-modal="true"
      aria-label={l("Appel", "Call")} style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      {/* Remote media: video fills the screen; for audio calls the hidden player still plays the sound. */}
      {live && (hasRemoteVideo
        ? <MediaView stream={remote} className="absolute inset-0 h-full w-full object-cover" />
        : <RemoteAudio stream={remote} />)}
      {state.video && local && !cameraOff && (state.phase === "outgoing" || state.phase === "preparing") && (
        <MediaView stream={local} muted mirror className="absolute inset-0 h-full w-full object-cover opacity-60" />
      )}

      <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        {!hasRemoteVideo && (
          <div className={`flex h-28 w-28 items-center justify-center rounded-full bg-brand-800 text-4xl font-bold text-gold-300 ring-4 ring-gold-500/40 ${state.phase === "incoming" || state.phase === "outgoing" ? "animate-pulse" : ""}`}>
            {initials(state.otherName) || "?"}
          </div>
        )}
        <div className={hasRemoteVideo ? "absolute left-4 top-4 rounded-xl bg-black/40 px-3 py-2 text-left" : ""}>
          <p className="text-2xl font-bold">{state.otherName}</p>
          <p className="mt-1 text-sm text-brand-100" aria-live="polite">
            {state.phase === "active" && state.startedAt ? <Duration since={state.startedAt} /> : status}
          </p>
          {state.phase === "active" && !state.video && <p className="mt-1 text-xs text-brand-200">{l("Appel audio NOHIVO", "NOHIVO audio call")}</p>}
        </div>
      </div>

      {state.video && local && live && !cameraOff && (
        <MediaView stream={local} muted mirror className="absolute bottom-32 right-4 z-10 h-40 w-28 rounded-2xl border-2 border-white/70 object-cover shadow-xl sm:h-48 sm:w-36" />
      )}

      <div className="relative z-10 flex flex-wrap items-center justify-center gap-5 px-6 pb-10">
        {state.phase === "incoming" && (
          <>
            <div className="flex flex-col items-center gap-2 px-6">
              <button className={`${round} h-16 w-16 bg-red-600 hover:bg-red-700`} onClick={props.onHangup} aria-label={l("Refuser", "Decline")}>
                <PhoneOff className="h-7 w-7" aria-hidden="true" />
              </button>
              <span className="text-sm text-brand-100" aria-hidden="true">{l("Refuser", "Decline")}</span>
            </div>
            <div className="flex flex-col items-center gap-2 px-6">
              <button className={`${round} h-16 w-16 bg-emerald-500 hover:bg-emerald-600`} onClick={props.onAccept} aria-label={l("Décrocher", "Answer")}>
                {state.video ? <Video className="h-7 w-7" aria-hidden="true" /> : <Phone className="h-7 w-7" aria-hidden="true" />}
              </button>
              <span className="text-sm text-brand-100" aria-hidden="true">{l("Décrocher", "Answer")}</span>
            </div>
          </>
        )}

        {(live || state.phase === "outgoing" || state.phase === "preparing") && (
          <>
            <button className={`${round} ${muted ? "bg-white text-brand-900" : "bg-white/15 hover:bg-white/25"}`} onClick={props.onMute}
              aria-pressed={muted} aria-label={muted ? l("Réactiver le micro", "Unmute") : l("Couper le micro", "Mute")}>
              {muted ? <MicOff className="h-6 w-6" aria-hidden="true" /> : <Mic className="h-6 w-6" aria-hidden="true" />}
            </button>
            {state.video && (
              <>
                <button className={`${round} ${cameraOff ? "bg-white text-brand-900" : "bg-white/15 hover:bg-white/25"}`} onClick={props.onCamera}
                  aria-pressed={cameraOff} aria-label={cameraOff ? l("Activer la caméra", "Turn camera on") : l("Couper la caméra", "Turn camera off")}>
                  {cameraOff ? <VideoOff className="h-6 w-6" aria-hidden="true" /> : <Video className="h-6 w-6" aria-hidden="true" />}
                </button>
                <button className={`${round} bg-white/15 hover:bg-white/25`} onClick={props.onSwitch} aria-label={l("Changer de caméra", "Switch camera")}>
                  <RefreshCw className="h-6 w-6" aria-hidden="true" />
                </button>
              </>
            )}
            <button className={`${round} bg-red-600 hover:bg-red-700`} onClick={props.onHangup} aria-label={l("Raccrocher", "Hang up")}>
              <PhoneOff className="h-6 w-6" aria-hidden="true" />
            </button>
          </>
        )}

        {state.phase === "ended" && state.mine && state.outcome === "missed" && state.conversationId && (
          <div className="flex w-full max-w-xs flex-col gap-3">
            <button className="btn-gold w-full" onClick={() => { props.onClose(); navigate(`/messages/${state.conversationId}?vocal=1`); }}>
              <Mic className="h-4 w-4" aria-hidden="true" />{l("Laisser un message vocal", "Leave a voice message")}
            </button>
            <button className="btn-outline w-full border-white/40 text-white hover:bg-white/10" onClick={() => { props.onClose(); navigate(`/messages/${state.conversationId}`); }}>
              {l("Écrire un message", "Write a message")}
            </button>
            <button className="text-sm text-brand-100 underline" onClick={props.onClose}>{l("Fermer", "Close")}</button>
          </div>
        )}
        {state.phase === "ended" && !(state.mine && state.outcome === "missed") && state.outcome !== "ended" && state.outcome !== "declined" && (
          <button className="btn-outline border-white/40 text-white hover:bg-white/10" onClick={props.onClose}>{l("Fermer", "Close")}</button>
        )}
      </div>
    </div>
  );
}
