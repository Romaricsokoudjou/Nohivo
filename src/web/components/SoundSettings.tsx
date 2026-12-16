import { useEffect, useRef, useState } from "react";
import { Check, FileAudio, Music, Play, Smartphone, Square } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { isNativeApp } from "../lib/platform";
import {
  MAX_SOUND_FILE, choiceLabel, getChoice, phoneSoundsAvailable, pickPhoneSound, presets, previewSound,
  setFileSound, setNohivoSound, type SoundChoice, type SoundUse,
} from "../lib/sounds";
import { Alert } from "./ui";

/**
 * Settings › Sonnerie: the sound of calls and new orders, and the sound of new messages, for this device.
 * NOHIVO sounds everywhere, a sound file from the phone, and the phone's own sounds in the Android applications.
 */
export function SoundSettings() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  return (
    <div className="space-y-6">
      <SoundPicker use="ring" title={l("Appels et alertes de course", "Calls and order alerts")}
        hint={l("Quand on vous appelle, ou qu'une nouvelle course ou livraison arrive.", "When someone calls you, or a new ride or delivery comes in.")} />
      <div className="border-t border-slate-100" />
      <SoundPicker use="message" title={l("Messages", "Messages")}
        hint={l("Quand un nouveau message arrive.", "When a new message comes in.")} />
      <p className="border-t border-slate-100 pt-4 text-sm text-slate-500">
        {l("Ces sons jouent quand NOHIVO est ouvert, sur ce téléphone seulement. Quand NOHIVO est fermé, le téléphone joue son propre son de notification, qui se change dans les réglages du téléphone.",
          "These sounds play while NOHIVO is open, on this phone only. When NOHIVO is closed, the phone plays its own notification sound, which you change in the phone's settings.")}
      </p>
    </div>
  );
}

function sameChoice(a: SoundChoice | null, b: SoundChoice | null) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function SoundPicker({ use, title, hint }: { use: SoundUse; title: string; hint: string }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [choice, setChoice] = useState<SoundChoice | null>(() => getChoice(use));
  const [playing, setPlaying] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "error" | "success" | "info"; text: string } | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const phone = phoneSoundsAvailable();

  const stop = () => { stopRef.current?.(); stopRef.current = null; setPlaying(null); };
  useEffect(() => () => stopRef.current?.(), []);

  const listen = (key: string, c: SoundChoice | null) => {
    if (playing === key) return stop();
    stop();
    stopRef.current = previewSound(use, c);
    setPlaying(key);
    setTimeout(() => setPlaying((p) => (p === key ? null : p)), use === "ring" ? 4000 : 3000);
  };
  const choose = (key: string, id: string | null) => {
    setNohivoSound(use, id);
    const c = getChoice(use);
    setChoice(c);
    setMsg(null);
    listen(key, c);
  };
  const fromPhone = async () => {
    stop();
    setMsg(null);
    try {
      if (await pickPhoneSound(use)) {
        const c = getChoice(use);
        setChoice(c);
        listen("phone", c);
      }
    } catch {
      setMsg({ kind: "error", text: l("La liste des sonneries du téléphone n'a pas pu s'ouvrir.", "The phone's sound list could not open.") });
    }
  };
  const fromFile = async (file: File) => {
    stop();
    setMsg(null);
    if (file.size > MAX_SOUND_FILE) return setMsg({ kind: "error", text: l("Ce fichier est trop lourd : 5 Mo au plus.", "This file is too large: 5 MB at most.") });
    try {
      await setFileSound(use, file);
      const c = getChoice(use);
      setChoice(c);
      listen("file", c);
    } catch {
      setMsg({ kind: "error", text: l("Ce fichier ne peut pas être lu comme un son. Essayez un fichier MP3 ou M4A.", "This file can't be played as a sound. Try an MP3 or M4A file.") });
    }
  };

  const rows: { key: string; label: string; sub?: string; choice: SoundChoice | null; id: string | null }[] = [
    ...(use === "ring" ? [{ key: "default", label: l("NOHIVO par défaut", "NOHIVO default"), sub: l("Classique pour les appels, Alerte forte pour les courses", "Classic for calls, Loud alert for orders"), choice: null, id: null }] : []),
    ...presets(use).map((p) => ({
      key: p.id, label: l(p.fr, p.en), choice: { kind: "nohivo" as const, id: p.id }, id: p.id,
    })),
  ];
  // For messages, no choice means the first NOHIVO sound.
  const selected = (c: SoundChoice | null) => sameChoice(choice, c) || (use === "message" && !choice && c?.kind === "nohivo" && c.id === presets("message")[0].id);
  const own = choice && choice.kind !== "nohivo" ? choice : null;

  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
        <p className="text-sm text-slate-600">{hint}</p>
        <p className="mt-1 text-sm font-semibold text-brand-700">{l("Choisi : ", "Chosen: ")}{choiceLabel(use, choice, lang)}</p>
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}

      <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
        {own && (
          <SoundRow label={choiceLabel(use, own, lang)} sub={own.kind === "phone" ? l("Sonnerie du téléphone", "Phone sound") : l("Fichier du téléphone", "File from the phone")}
            icon={own.kind === "phone" ? Smartphone : FileAudio} checked playing={playing === own.kind}
            onPick={() => listen(own.kind, own)} onListen={() => listen(own.kind, own)} l={l} />
        )}
        {rows.map((r) => (
          <SoundRow key={r.key} label={r.label} sub={r.sub} icon={Music} checked={selected(r.choice)} playing={playing === r.key}
            onPick={() => choose(r.key, r.id)} onListen={() => listen(r.key, r.choice)} l={l} />
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {phone && (
          <button type="button" className="btn-primary inline-flex items-center gap-2 text-sm" onClick={() => void fromPhone()}>
            <Smartphone className="h-4 w-4" aria-hidden="true" />
            {use === "ring" ? l("Sonneries du téléphone", "Phone ringtones") : l("Sons de notification du téléphone", "Phone notification sounds")}
          </button>
        )}
        <label className="btn-outline inline-flex cursor-pointer items-center gap-2 text-sm">
          <FileAudio className="h-4 w-4" aria-hidden="true" />{l("Choisir un son sur mon téléphone", "Pick a sound on my phone")}
          <input type="file" accept="audio/*" className="sr-only"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void fromFile(f); }} />
        </label>
      </div>
      {!phone && isNativeApp() && (
        <p className="text-sm text-slate-500">
          {l("Pour choisir parmi les sonneries du téléphone, installez la dernière version de l'application Android.", "To pick one of the phone's ringtones, install the latest version of the Android app.")}
        </p>
      )}
    </section>
  );
}

function SoundRow({ label, sub, icon: Icon, checked, playing, onPick, onListen, l }: {
  label: string; sub?: string; icon: typeof Music; checked: boolean; playing: boolean;
  onPick: () => void; onListen: () => void; l: (fr: string, en: string) => string;
}) {
  return (
    <div className={`flex min-h-14 items-center gap-3 px-3 ${checked ? "bg-brand-50" : ""}`}>
      <button type="button" role="radio" aria-checked={checked} onClick={onPick} className="flex min-h-14 flex-1 items-center gap-3 text-left">
        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${checked ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300"}`}>
          {checked && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
        </span>
        <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        <span className="min-w-0">
          <span className="block truncate font-semibold text-ink">{label}</span>
          {sub && <span className="block text-xs text-slate-500">{sub}</span>}
        </span>
      </button>
      <button type="button" onClick={onListen} aria-label={playing ? l("Arrêter", "Stop") : l("Écouter", "Listen")}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-brand-700 hover:bg-slate-100">
        {playing ? <Square className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
      </button>
    </div>
  );
}
