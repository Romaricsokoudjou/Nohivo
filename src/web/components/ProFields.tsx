import { useEffect, useState } from "react";
import { Check, Smartphone } from "lucide-react";
import { api, ApiRequestError } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Alert } from "./ui";

/** Languages a professional can speak with clients: international languages first, then widely spoken African languages. */
export const SPOKEN_LANGUAGES: { code: string; fr: string; en: string }[] = [
  { code: "fr", fr: "Français", en: "French" },
  { code: "en", fr: "Anglais", en: "English" },
  { code: "es", fr: "Espagnol", en: "Spanish" },
  { code: "pt", fr: "Portugais", en: "Portuguese" },
  { code: "de", fr: "Allemand", en: "German" },
  { code: "ar", fr: "Arabe", en: "Arabic" },
  { code: "zh", fr: "Chinois", en: "Chinese" },
  { code: "pcm", fr: "Pidgin", en: "Pidgin" },
  { code: "ewo", fr: "Ewondo", en: "Ewondo" },
  { code: "dua", fr: "Douala", en: "Duala" },
  { code: "bas", fr: "Bassa", en: "Basaa" },
  { code: "ff", fr: "Fulfulde", en: "Fula" },
  { code: "ha", fr: "Haoussa", en: "Hausa" },
  { code: "yo", fr: "Yoruba", en: "Yoruba" },
  { code: "wo", fr: "Wolof", en: "Wolof" },
  { code: "ln", fr: "Lingala", en: "Lingala" },
  { code: "sw", fr: "Swahili", en: "Swahili" },
  { code: "bm", fr: "Bambara", en: "Bambara" },
];

export const spokenLanguageName = (code: string, lang: string) => {
  const l = SPOKEN_LANGUAGES.find((x) => x.code === code);
  return l ? (lang === "en" ? l.en : l.fr) : code;
};

/** Multiple choice of spoken languages, as toggles. */
export function SpokenLanguagesPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { lang } = useI18n();
  const toggle = (code: string) => onChange(value.includes(code) ? value.filter((c) => c !== code) : [...value, code]);
  return (
    <div className="flex flex-wrap gap-2">
      {SPOKEN_LANGUAGES.map((l) => {
        const on = value.includes(l.code);
        return (
          <button
            key={l.code}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(l.code)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition ${on ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 text-slate-700 hover:border-brand-600"}`}
          >
            {on && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            {lang === "en" ? l.en : l.fr}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Confirms the professional's phone number with a code sent by SMS.
 * Without an SMS provider, the box says plainly that confirmation by SMS is awaiting integration.
 */
export function PhoneVerifyBox({ initialPhone }: { initialPhone?: string | null }) {
  const { lang, errorText } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [state, setState] = useState<{ phone: string | null; verified: boolean; smsAvailable: boolean; canVerify: boolean } | null>(null);
  const [phone, setPhone] = useState(initialPhone ?? "");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<{ phone: string | null; verified: boolean; smsAvailable: boolean; canVerify: boolean }>("/me/phone").then((s) => {
      setState(s);
      if (s.phone) setPhone((p) => p || s.phone!);
    }).catch(() => null);
  }, []);

  const call = async (fn: () => Promise<void>) => {
    setError("");
    setBusy(true);
    try { await fn(); } catch (e) { setError(errorText((e as ApiRequestError).code)); } finally { setBusy(false); }
  };

  if (!state) return null;
  if (state.verified && step === "phone" && phone.replace(/\s+/g, "") === state.phone) {
    return (
      <p className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
        <Check className="h-4 w-4" aria-hidden="true" />{l("Téléphone confirmé", "Phone confirmed")} : {state.phone}
      </p>
    );
  }
  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 p-4">
      <p className="flex items-center gap-2 font-semibold text-ink"><Smartphone className="h-4 w-4 text-brand-700" aria-hidden="true" />{l("Confirmer mon téléphone par SMS", "Confirm my phone by SMS")}</p>
      {!state.smsAvailable && (
        <p className="text-xs text-slate-500">{l("Envoi des SMS en attente d'intégration : la confirmation par SMS sera ouverte dès qu'un opérateur SMS sera branché. Votre dossier peut être envoyé sans elle.", "SMS sending awaiting integration: confirmation by SMS opens as soon as an SMS operator is connected. Your file can be sent without it.")}</p>
      )}
      {!state.canVerify ? null : step === "phone" ? (
        <div className="flex flex-wrap gap-2">
          <input className="input max-w-xs" type="tel" placeholder="+237690000000" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label={l("Numéro de téléphone", "Phone number")} />
          <button type="button" className="btn-outline" disabled={busy || !phone.trim()} onClick={() => call(async () => {
            const r = await api.post<{ sent: boolean; devCode?: string }>("/me/phone/verify/request", { phone });
            setDevCode(r.devCode ?? null);
            setStep("code");
          })}>{l("Recevoir un code", "Get a code")}</button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-slate-600">{l("Saisissez le code à 6 chiffres reçu au", "Enter the 6-digit code sent to")} {phone}.</p>
          {devCode && <p className="text-xs text-slate-500">{l("Mode test, code", "Test mode, code")} : <span className="font-mono">{devCode}</span></p>}
          <div className="flex flex-wrap gap-2">
            <input className="input w-36 font-mono tracking-widest" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} aria-label={l("Code reçu", "Code received")} />
            <button type="button" className="btn-primary" disabled={busy || code.length !== 6} onClick={() => call(async () => {
              const r = await api.post<{ phone: string }>("/me/phone/verify/complete", { code });
              setState({ ...state, phone: r.phone, verified: true });
              setPhone(r.phone);
              setStep("phone");
            })}>{l("Confirmer", "Confirm")}</button>
            <button type="button" className="text-sm font-medium text-slate-500 hover:underline" onClick={() => { setStep("phone"); setCode(""); }}>{l("Changer de numéro", "Change number")}</button>
          </div>
        </div>
      )}
      {error && <Alert>{error}</Alert>}
    </div>
  );
}
