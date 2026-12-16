/**
 * Sounds of NOHIVO: the ringtone of calls and new orders (RIDE, DELIVERY) and the sound of new messages.
 *
 * Each user picks them in Settings › Sonnerie, for this device only (kept in localStorage and IndexedDB):
 * - a NOHIVO sound, made with Web Audio (no file to download, works offline, every phone);
 * - a sound file stored on the phone (decoded and played through the same unlocked audio context);
 * - in the NOHIVO Android applications, one of the phone's own ringtones or notification sounds,
 *   chosen in Android's own list and played by the native NohivoRingtone plugin.
 * These play while NOHIVO is open. When it is closed, the phone plays its own notification sound.
 */
import { registerPlugin } from "@capacitor/core";

export type SoundUse = "ring" | "message";
export type SoundChoice =
  | { kind: "nohivo"; id: string }
  | { kind: "file"; name: string }
  | { kind: "phone"; uri: string; title: string };

type Note = { f: number; at: number; len: number; type?: OscillatorType; to?: number };
interface Preset { id: string; fr: string; en: string; notes: Note[]; every: number; volume: number; vibrate?: number[] }

const RING_PRESETS: Preset[] = [
  { id: "classique", fr: "Classique", en: "Classic", every: 2200, volume: 0.4, vibrate: [400, 200, 400],
    notes: [{ f: 880, at: 0, len: 0.18 }, { f: 660, at: 0.2, len: 0.18 }, { f: 880, at: 0.6, len: 0.18 }, { f: 660, at: 0.8, len: 0.18 }] },
  { id: "alerte", fr: "Alerte forte", en: "Loud alert", every: 1400, volume: 1, vibrate: [700, 200, 700],
    notes: [1320, 990, 1320, 990, 1320, 990].map((f, i) => ({ f, at: i * 0.15, len: 0.13, type: "square" as const })) },
  { id: "carillon", fr: "Carillon", en: "Chime", every: 2000, volume: 0.6, vibrate: [400, 200, 400],
    notes: [523, 659, 784, 1047].map((f, i) => ({ f, at: i * 0.16, len: 0.5, type: "triangle" as const })) },
  { id: "marimba", fr: "Marimba", en: "Marimba", every: 1800, volume: 0.6, vibrate: [300, 150, 300],
    notes: [784, 988, 1175, 988, 784, 988].map((f, i) => ({ f, at: i * 0.12, len: 0.16 })) },
  { id: "sirene", fr: "Sirène", en: "Siren", every: 1600, volume: 0.5, vibrate: [700, 200, 700],
    notes: [0, 0.4, 0.8].map((at) => ({ f: 650, to: 1250, at, len: 0.38, type: "sawtooth" as const })) },
  { id: "douce", fr: "Douce", en: "Soft", every: 2600, volume: 0.35, vibrate: [300, 300, 300],
    notes: [{ f: 660, at: 0, len: 0.6 }, { f: 880, at: 0.5, len: 0.8 }] },
];

const MESSAGE_PRESETS: Preset[] = [
  { id: "goutte", fr: "Goutte", en: "Drop", every: 0, volume: 0.5, notes: [{ f: 1400, to: 700, at: 0, len: 0.18 }] },
  { id: "bip", fr: "Double bip", en: "Double beep", every: 0, volume: 0.35, notes: [{ f: 1046, at: 0, len: 0.09 }, { f: 1046, at: 0.14, len: 0.09 }] },
  { id: "carillon", fr: "Carillon", en: "Chime", every: 0, volume: 0.45, notes: [{ f: 784, at: 0, len: 0.3, type: "triangle" }, { f: 1047, at: 0.14, len: 0.45, type: "triangle" }] },
  { id: "pop", fr: "Pop", en: "Pop", every: 0, volume: 0.5, notes: [{ f: 300, to: 900, at: 0, len: 0.08 }] },
  { id: "aucun", fr: "Aucun son", en: "No sound", every: 0, volume: 0, notes: [] },
];

/** The NOHIVO sounds offered for each use. */
export function presets(use: SoundUse): Preset[] {
  return use === "ring" ? RING_PRESETS : MESSAGE_PRESETS;
}

const DEFAULT_MESSAGE = "goutte";

// ---------- Audio context ----------

/**
 * One audio context for the whole app, unlocked by the first tap or key press.
 * Browsers (iPhone above all) refuse to start sound without a user gesture, so a context
 * created later, when a call arrives, would stay silent. Unlocked early, it can ring at any time.
 */
let sharedCtx: AudioContext | null = null;
export function audioContext(): AudioContext | null {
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

// ---------- Choices (this device only) ----------

const CHOICES_KEY = "nohivo-sounds";

export function getChoice(use: SoundUse): SoundChoice | null {
  try {
    const all = JSON.parse(localStorage.getItem(CHOICES_KEY) ?? "{}") as Partial<Record<SoundUse, SoundChoice>>;
    return all[use] ?? null;
  } catch {
    return null;
  }
}

function setChoiceValue(use: SoundUse, choice: SoundChoice | null) {
  try {
    const all = JSON.parse(localStorage.getItem(CHOICES_KEY) ?? "{}") as Partial<Record<SoundUse, SoundChoice>>;
    if (choice) all[use] = choice; else delete all[use];
    localStorage.setItem(CHOICES_KEY, JSON.stringify(all));
  } catch {
    // Storage refused (private browsing): the default sound stays.
  }
}

export function setNohivoSound(use: SoundUse, id: string | null) {
  setChoiceValue(use, id ? { kind: "nohivo", id } : null);
}

export function setPhoneSound(use: SoundUse, uri: string, title: string) {
  setChoiceValue(use, { kind: "phone", uri, title });
}

/** Largest sound file kept on the device. */
export const MAX_SOUND_FILE = 5 * 1024 * 1024;

export async function setFileSound(use: SoundUse, file: File) {
  if (file.size > MAX_SOUND_FILE) throw new Error("too_large");
  const buffer = await decode(await file.arrayBuffer());
  if (!buffer) throw new Error("unreadable");
  await idb("readwrite", (s) => s.put(file, use));
  decoded.set(use, buffer);
  setChoiceValue(use, { kind: "file", name: file.name });
}

// The sound files themselves stay in IndexedDB (too large for localStorage).
function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("nohivo-sounds", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("files");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const req = fn(db.transaction("files", mode).objectStore("files"));
      req.onsuccess = () => { resolve(req.result); db.close(); };
      req.onerror = () => { reject(req.error); db.close(); };
    };
  });
}

async function decode(data: ArrayBuffer): Promise<AudioBuffer | null> {
  const ctx = audioContext();
  if (!ctx) return null;
  try {
    return await ctx.decodeAudioData(data);
  } catch {
    return null;
  }
}

const decoded = new Map<SoundUse, AudioBuffer>();
async function fileBuffer(use: SoundUse): Promise<AudioBuffer | null> {
  const cached = decoded.get(use);
  if (cached) return cached;
  try {
    const blob = await idb<Blob | undefined>("readonly", (s) => s.get(use));
    if (!blob) return null;
    const buffer = await decode(await blob.arrayBuffer());
    if (buffer) decoded.set(use, buffer);
    return buffer;
  } catch {
    return null;
  }
}

// ---------- Phone sounds (NOHIVO Android applications) ----------

interface RingtonePlugin {
  pick(o: { type: "ringtone" | "notification"; current?: string }): Promise<{ cancelled?: boolean; uri?: string; title?: string }>;
  play(o: { uri: string; loop: boolean }): Promise<void>;
  stop(o: { loop: boolean }): Promise<void>;
}
const NativeRingtone = registerPlugin<RingtonePlugin>("NohivoRingtone");

type CapacitorGlobal = { isNativePlatform?: () => boolean; isPluginAvailable?: (name: string) => boolean };
/** True in a NOHIVO Android application built with the ringtone plugin (older APKs do not have it). */
export function phoneSoundsAvailable(): boolean {
  const cap = (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor;
  return !!cap?.isNativePlatform?.() && !!cap.isPluginAvailable?.("NohivoRingtone");
}

/** Opens Android's own list of ringtones (calls) or notification sounds (messages). */
export async function pickPhoneSound(use: SoundUse): Promise<boolean> {
  const current = getChoice(use);
  const r = await NativeRingtone.pick({ type: use === "ring" ? "ringtone" : "notification", current: current?.kind === "phone" ? current.uri : undefined });
  if (r.cancelled || !r.uri) return false;
  setPhoneSound(use, r.uri, r.title || "");
  return true;
}

// ---------- Playing ----------

type Player = { stop: () => void };

function vibrate(pattern?: number[]) {
  try { if (pattern && "vibrate" in navigator) navigator.vibrate?.(pattern); } catch { /* not supported */ }
}

function playNotes(preset: Preset, gainScale = 1): AudioScheduledSourceNode[] {
  const ctx = audioContext();
  if (!ctx || !preset.notes.length) return [];
  const now = ctx.currentTime;
  return preset.notes.map((n) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = n.type ?? "sine";
    osc.frequency.setValueAtTime(n.f, now + n.at);
    if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, now + n.at + n.len);
    gain.gain.setValueAtTime(0.0001, now + n.at);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, preset.volume * gainScale), now + n.at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + n.at + n.len);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now + n.at);
    osc.stop(now + n.at + n.len + 0.05);
    osc.onended = () => gain.disconnect();
    return osc;
  });
}

/** A NOHIVO sound, repeated (loop) or once. */
function presetPlayer(preset: Preset, loop: boolean): Player {
  let nodes: AudioScheduledSourceNode[] = [];
  let timer: ReturnType<typeof setInterval> | undefined;
  const beep = () => { nodes = playNotes(preset); vibrate(loop ? preset.vibrate : undefined); };
  beep();
  if (loop && preset.every) timer = setInterval(beep, preset.every);
  return {
    stop() {
      clearInterval(timer);
      nodes.forEach((n) => { try { n.stop(); } catch { /* already stopped */ } });
      if (loop) vibrate([0]);
    },
  };
}

/** A sound file from the phone, through the unlocked audio context. Falls back while it loads or if it is gone. */
function filePlayer(use: SoundUse, loop: boolean, fallback: () => Player | null): Player {
  let stopped = false;
  let src: AudioBufferSourceNode | null = null;
  let backup: Player | null = null;
  let buzz: ReturnType<typeof setInterval> | undefined;
  void fileBuffer(use).then((buffer) => {
    if (stopped) return;
    const ctx = audioContext();
    if (!buffer || !ctx) { backup = fallback(); return; }
    src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    src.connect(ctx.destination);
    src.start();
    if (loop) { vibrate([400, 200, 400]); buzz = setInterval(() => vibrate([400, 200, 400]), 2200); }
  });
  return {
    stop() {
      stopped = true;
      clearInterval(buzz);
      try { src?.stop(); } catch { /* already stopped */ }
      src?.disconnect();
      backup?.stop();
      if (loop) vibrate([0]);
    },
  };
}

/** One of the phone's own sounds, played by Android. Falls back to a NOHIVO sound if the plugin fails. */
function phonePlayer(uri: string, loop: boolean, fallback: () => Player | null): Player {
  let stopped = false;
  let backup: Player | null = null;
  let buzz: ReturnType<typeof setInterval> | undefined;
  if (phoneSoundsAvailable()) {
    void NativeRingtone.play({ uri, loop }).catch(() => { if (!stopped) backup = fallback(); });
    if (loop) { vibrate([400, 200, 400]); buzz = setInterval(() => vibrate([400, 200, 400]), 2200); }
  } else {
    // A phone sound chosen in the Android app cannot play in a browser.
    backup = fallback();
  }
  return {
    stop() {
      stopped = true;
      clearInterval(buzz);
      if (phoneSoundsAvailable()) void NativeRingtone.stop({ loop }).catch(() => null);
      backup?.stop();
      if (loop) vibrate([0]);
    },
  };
}

function presetById(use: SoundUse, id: string): Preset | undefined {
  return presets(use).find((p) => p.id === id);
}

/** Plays a given choice: the chosen sound loops for the ring, plays once for a message. */
export function playChoice(use: SoundUse, choice: SoundChoice | null, fallbackId: string): Player {
  const loop = use === "ring";
  const fallback = () => {
    const p = presetById(use, fallbackId);
    return p ? presetPlayer(p, loop) : null;
  };
  if (choice?.kind === "file") return filePlayer(use, loop, fallback);
  if (choice?.kind === "phone") return phonePlayer(choice.uri, loop, fallback);
  const p = (choice?.kind === "nohivo" && presetById(use, choice.id)) || presetById(use, fallbackId);
  return p ? presetPlayer(p, loop) : { stop() { /* no sound */ } };
}

/**
 * Tones used by calls and new orders. "ring" (incoming call) and "alarm" (new order in RIDE or DELIVERY)
 * play the sound chosen in Settings › Sonnerie, or by default the classic ring and the loud alert.
 * "ringback" (the caller waiting) stays one long, soft tone.
 */
export function createTone(kind: "ring" | "ringback" | "alarm") {
  let player: Player | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    start() {
      if (kind === "ringback") {
        const p: Preset = { id: "ringback", fr: "", en: "", every: 3000, volume: 0.08, notes: [{ f: 440, at: 0, len: 1 }] };
        const beep = () => playNotes(p);
        beep();
        timer = setInterval(beep, p.every);
        return;
      }
      player = playChoice("ring", getChoice("ring"), kind === "alarm" ? "alerte" : "classique");
    },
    stop() {
      clearInterval(timer);
      player?.stop();
      player = null;
    },
  };
}

/** The short sound of a new message, while NOHIVO is open. */
export function playMessageSound() {
  // Plays once and ends by itself: nothing to stop.
  playChoice("message", getChoice("message"), DEFAULT_MESSAGE);
}

/** Listening to a sound in Settings: a few seconds of the ring, the message sound once. */
export function previewSound(use: SoundUse, choice: SoundChoice | null): () => void {
  const player = playChoice(use, choice, use === "ring" ? "classique" : DEFAULT_MESSAGE);
  const t = setTimeout(() => player.stop(), use === "ring" ? 4000 : 3000);
  return () => { clearTimeout(t); player.stop(); };
}

export function choiceLabel(use: SoundUse, choice: SoundChoice | null, lang: string): string {
  const fr = lang !== "en";
  if (!choice) return use === "ring" ? (fr ? "NOHIVO par défaut" : "NOHIVO default") : (presetById("message", DEFAULT_MESSAGE)?.[fr ? "fr" : "en"] ?? "");
  if (choice.kind === "nohivo") return presetById(use, choice.id)?.[fr ? "fr" : "en"] ?? "";
  if (choice.kind === "file") return choice.name;
  return choice.title || (fr ? "Sonnerie du téléphone" : "Phone sound");
}
