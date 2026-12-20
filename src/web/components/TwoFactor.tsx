import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, KeyRound, LogOut, RefreshCw, ShieldCheck, Smartphone } from "lucide-react";
import { api, ApiRequestError } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Alert } from "./ui";
import { LogoMark } from "./Logo";

function useText() {
  const { lang, errorText } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const err = (e: unknown) => (e instanceof ApiRequestError ? (e.issues?.length ? e.issues.map((i) => i.message).join(" ") : errorText(e.code)) : errorText("unknown"));
  return { l, err };
}

/** Copies text, also inside the Android app's web view where the clipboard API can be missing. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall back below */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Six digits typed in one box; a recovery code (XXXX-XXXX) is also accepted. */
function CodeInput({ value, onChange, recovery }: { value: string; onChange: (v: string) => void; recovery?: boolean }) {
  return (
    <input
      className="input text-center font-mono text-2xl tracking-[0.4em]"
      inputMode={recovery ? "text" : "numeric"}
      autoComplete="one-time-code"
      autoFocus
      maxLength={recovery ? 9 : 6}
      value={value}
      onChange={(e) => onChange(recovery ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, ""))}
      placeholder={recovery ? "XXXX-XXXX" : "000000"}
      aria-label="Code"
    />
  );
}

/**
 * Code of the authentication app, asked after the password (whole screen), or again for an administrator after a few
 * hours of work (inside the ADMIN frame).
 */
export function MfaChallenge({ onDone, onCancel, framed = true }: { onDone: () => void | Promise<void>; onCancel?: () => void | Promise<void>; framed?: boolean }) {
  const { l, err } = useText();
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/auth/2fa/verify", { code });
      await onDone();
    } catch (x) {
      setError(err(x));
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!recovery && code.length === 6 && !busy) void submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const body = (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex items-center gap-3">
        <ShieldCheck className="h-8 w-8 shrink-0 text-gold-500" aria-hidden="true" />
        <h1 className="text-xl font-bold text-ink">{recovery ? l("Code de secours", "Recovery code") : l("Code de vérification", "Verification code")}</h1>
      </div>
      {error && <Alert>{error}</Alert>}
      <CodeInput value={code} onChange={setCode} recovery={recovery} />
      <button className="btn-primary w-full" disabled={busy || code.length < 6}>{l("Valider", "Confirm")}</button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" className="font-semibold text-brand-700" onClick={() => { setRecovery(!recovery); setCode(""); setError(""); }}>
          {recovery ? l("Code de l'application", "App code") : l("Code de secours", "Recovery code")}
        </button>
        {onCancel && (
          <button type="button" className="inline-flex items-center gap-1 text-slate-500" onClick={() => void onCancel()}>
            <LogOut className="h-4 w-4" aria-hidden="true" />{l("Se déconnecter", "Sign out")}
          </button>
        )}
      </div>
    </form>
  );

  if (!framed) return body;
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-brand-950 px-4 py-10">
      <LogoMark className="mb-6 h-12 w-12" />
      <div className="card w-full max-w-sm p-6">{body}</div>
    </div>
  );
}

/** The ten recovery codes, shown once. */
function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const { l } = useText();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
    } catch {
      /* the codes stay on screen */
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <KeyRound className="h-6 w-6 text-gold-500" aria-hidden="true" />
        <h2 className="text-lg font-bold text-ink">{l("Codes de secours", "Recovery codes")}</h2>
      </div>
      <p className="text-sm text-slate-600">{l("Gardez-les hors du téléphone. Chacun sert une fois.", "Keep them off the phone. Each works once.")}</p>
      <ul className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 font-mono text-sm text-ink">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <button type="button" className="btn-outline w-full" onClick={() => void copy()}>
        <Copy className="h-4 w-4" aria-hidden="true" />{copied ? l("Copiés", "Copied") : l("Copier les codes", "Copy the codes")}
      </button>
      <button type="button" className="btn-primary w-full" onClick={onDone}>{l("J'ai noté mes codes", "I saved my codes")}</button>
    </div>
  );
}

/**
 * Linking an authentication app: QR code (from a computer), or the "Open the app" button (on the phone that has it),
 * or the key typed by hand; then the first code, then the ten recovery codes.
 */
export function TwoFactorSetup({ onDone }: { onDone: () => void | Promise<void> }) {
  const { l, err } = useText();
  const [setup, setSetup] = useState<{ secret: string; uri: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  // A new key can be asked for as long as the first code has not been confirmed (the server keeps a confirmed key).
  const [round, setRound] = useState(0);

  useEffect(() => {
    let live = true;
    setSetup(null);
    setCopied(false);
    setCode("");
    api
      .post<{ secret: string; uri: string }>("/auth/2fa/setup")
      .then(async (s) => {
        const qr = await QRCode.toDataURL(s.uri, { margin: 1, width: 220 });
        if (live) setSetup({ ...s, qr });
      })
      .catch((x) => live && setError(err(x)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  const copyKey = async () => {
    if (!setup) return;
    // The key alone, without the spaces shown for reading: the apps take it as it is.
    if (await copyText(setup.secret)) setCopied(true);
  };

  const enable = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api.post<{ recoveryCodes: string[] }>("/auth/2fa/enable", { code });
      setCodes(r.recoveryCodes);
    } catch (x) {
      setError(err(x));
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  if (codes) return <RecoveryCodes codes={codes} onDone={() => void onDone()} />;

  return (
    <form onSubmit={enable} className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <ol className="space-y-1 text-sm text-slate-700">
        <li>1. {l("Installez Google Authenticator ou Microsoft Authenticator.", "Install Google Authenticator or Microsoft Authenticator.")}</li>
        <li>2. {l("Ajoutez NOHIVO : touchez « Ajouter à mon appli d'authentification », ou copiez la clé, ou scannez le code.", "Add NOHIVO: tap “Add to my authentication app”, or copy the key, or scan the code.")}</li>
        <li>3. {l("Tapez le code à 6 chiffres affiché.", "Type the 6-digit code shown.")}</li>
      </ol>
      {setup ? (
        <div className="flex flex-col items-center gap-3">
          <img src={setup.qr} alt={l("Code QR à scanner", "QR code to scan")} className="h-44 w-44 rounded-lg border border-slate-200" />
          <a href={setup.uri} className="btn-outline w-full">
            <Smartphone className="h-4 w-4" aria-hidden="true" />{l("Ajouter à mon appli d'authentification", "Add to my authentication app")}
          </a>
          <div className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
            <p className="min-w-0 flex-1 break-all text-center font-mono text-sm tracking-wide text-ink" aria-label={l("Clé", "Key")}>
              {setup.secret.replace(/(.{4})/g, "$1 ").trim()}
            </p>
            <button
              type="button"
              onClick={() => void copyKey()}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-white text-brand-700 shadow-sm ring-1 ring-slate-200"
              aria-label={copied ? l("Clé copiée", "Key copied") : l("Copier la clé", "Copy the key")}
              title={copied ? l("Clé copiée", "Key copied") : l("Copier la clé", "Copy the key")}
            >
              {copied ? <Check className="h-5 w-5 text-emerald-600" aria-hidden="true" /> : <Copy className="h-5 w-5" aria-hidden="true" />}
            </button>
          </div>
          {copied && <p className="text-sm font-semibold text-emerald-700" role="status">{l("Clé copiée", "Key copied")}</p>}
          <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700" onClick={() => { setError(""); setRound((r) => r + 1); }}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />{l("Nouvelle clé", "New key")}
          </button>
        </div>
      ) : (
        !error && <p className="text-center text-sm text-slate-500">…</p>
      )}
      <CodeInput value={code} onChange={setCode} />
      <button className="btn-primary w-full" disabled={busy || code.length !== 6 || !setup}>{l("Activer", "Turn on")}</button>
    </form>
  );
}

/** Paramètres › Double vérification. */
export function TwoFactorSettings() {
  const { l, err } = useText();
  const [status, setStatus] = useState<{ enabled: boolean; recoveryLeft: number; required: boolean } | null>(null);
  const [mode, setMode] = useState<"idle" | "setup" | "codes" | "disable">("idle");
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState("");

  const load = () => api.get<{ enabled: boolean; recoveryLeft: number; required: boolean }>("/auth/2fa/status").then(setStatus).catch((x) => setError(err(x)));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!status) return error ? <Alert>{error}</Alert> : null;
  if (codes) return <RecoveryCodes codes={codes} onDone={() => { setCodes(null); setMode("idle"); void load(); }} />;
  if (mode === "setup") return <TwoFactorSetup onDone={() => { setMode("idle"); void load(); }} />;

  const act = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      if (mode === "codes") {
        const r = await api.post<{ recoveryCodes: string[] }>("/auth/2fa/recovery-codes", { code });
        setCodes(r.recoveryCodes);
      } else {
        await api.post("/auth/2fa/disable", { code });
        setMode("idle");
        await load();
      }
      setCode("");
    } catch (x) {
      setError(err(x));
      setCode("");
    }
  };

  if (!status.enabled) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-slate-700">
          <ShieldCheck className="h-5 w-5 text-slate-400" aria-hidden="true" />
          <span className="font-semibold">{l("Désactivée", "Off")}</span>
        </div>
        <button className="btn-primary w-full" onClick={() => setMode("setup")}>{l("Activer la double vérification", "Turn on double verification")}</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <div className="flex items-center gap-2 text-brand-700">
        <ShieldCheck className="h-5 w-5" aria-hidden="true" />
        <span className="font-semibold">{l("Activée", "On")}</span>
      </div>
      <p className="text-sm text-slate-600">{l(`Codes de secours restants : ${status.recoveryLeft}`, `Recovery codes left: ${status.recoveryLeft}`)}</p>
      {mode === "idle" ? (
        <div className="space-y-2">
          <button className="btn-outline w-full" onClick={() => setMode("codes")}>{l("Nouveaux codes de secours", "New recovery codes")}</button>
          {!status.required && (
            <button className="w-full py-2 text-sm font-semibold text-red-700" onClick={() => setMode("disable")}>{l("Désactiver", "Turn off")}</button>
          )}
        </div>
      ) : (
        <form onSubmit={act} className="space-y-3">
          <CodeInput value={code} onChange={setCode} />
          <button className={mode === "disable" ? "btn-danger w-full" : "btn-primary w-full"} disabled={code.length !== 6}>
            {mode === "disable" ? l("Désactiver", "Turn off") : l("Créer 10 nouveaux codes", "Create 10 new codes")}
          </button>
          <button type="button" className="w-full py-2 text-sm text-slate-500" onClick={() => { setMode("idle"); setCode(""); setError(""); }}>{l("Annuler", "Cancel")}</button>
        </form>
      )}
    </div>
  );
}
