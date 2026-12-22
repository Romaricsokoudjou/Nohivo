import { useEffect, useRef, useState } from "react";
import { MailCheck } from "lucide-react";
import { useI18n } from "../lib/i18n";

/**
 * The 6-digit NOHIVO code, one box per digit (Romaric, 2026-12-22 : « 3eme le code de vérification / Dois unique, evolue et garde
 * notre esprit »). One real input sits over the boxes, so pasting the whole code or the phone's code suggestion still works.
 */
export function CodeBoxes({ value, onChange, autoFocus = true }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const { lang } = useI18n();
  const [focused, setFocused] = useState(false);
  return (
    <div className="relative">
      <div className="grid grid-cols-6 gap-2" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => {
          const digit = value[i];
          const current = focused && i === Math.min(value.length, 5);
          return (
            <span key={i}
              className={`flex h-14 items-center justify-center rounded-xl bg-white font-display text-2xl font-bold text-brand-900 transition ${
                digit ? "border-2 border-brand-700" : current ? "border-2 border-gold-400" : "border border-slate-200"}`}>
              {digit ?? ""}
            </span>
          );
        })}
      </div>
      <input className="absolute inset-0 h-full w-full cursor-text opacity-0" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus={autoFocus}
        aria-label={lang === "en" ? "6-digit code" : "Code à 6 chiffres"} value={value}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} />
    </div>
  );
}

/** The envelope in its gold ring, on top of every code screen. */
export function CodeBadge() {
  return (
    <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full border-2 border-dashed border-gold-300">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-700 text-gold-300">
        <MailCheck className="h-8 w-8" aria-hidden="true" />
      </span>
    </div>
  );
}

/** awa.kouassi@gmail.com → awa…@gmail.com */
export function maskEmail(email: string) {
  const [name, domain] = email.split("@");
  if (!domain || !name) return email;
  return `${name.slice(0, Math.min(3, Math.max(1, name.length - 1)))}…@${domain}`;
}

/** « Nouveau code dans 0:52 », then the button to send another one. */
export function ResendCountdown({ onResend, busy, restartKey }: { onResend: () => void; busy: boolean; restartKey: number }) {
  const { lang } = useI18n();
  const [left, setLeft] = useState(60);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    setLeft(60);
    window.clearInterval(timer.current);
    timer.current = window.setInterval(() => setLeft((s) => (s <= 1 ? (window.clearInterval(timer.current), 0) : s - 1)), 1000);
    return () => window.clearInterval(timer.current);
  }, [restartKey]);
  if (left > 0) {
    return (
      <p className="text-center text-sm text-slate-600">
        {lang === "en" ? "New code in " : "Nouveau code dans "}
        <span className="font-semibold text-gold-700">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
      </p>
    );
  }
  return (
    <p className="text-center text-sm">
      <button type="button" className="font-semibold text-gold-700" disabled={busy} onClick={onResend}>{lang === "en" ? "Send a new code" : "Recevoir un nouveau code"}</button>
    </p>
  );
}

export function SpamHint() {
  const { lang } = useI18n();
  return (
    <p className="rounded-xl border border-gold-200 bg-gold-50 px-3 py-2 text-center text-sm text-amber-900">
      {lang === "en" ? "Nothing received? Look in your junk mail (spam)." : "Rien reçu ? Regardez dans les courriers indésirables (spam)."}
    </p>
  );
}
