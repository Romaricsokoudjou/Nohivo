import { useI18n } from "../lib/i18n";
import { Field } from "./ui";

/** Answer of a save when the bank or Mobile Money details still need the code sent by e-mail. */
export interface PayoutPending {
  codeRequired: true;
  sent: boolean;
  email: string;
  devCode?: string;
}

export function isPayoutPending(r: unknown): r is PayoutPending {
  return !!r && typeof r === "object" && (r as { codeRequired?: unknown }).codeRequired === true;
}

function maskEmail(email: string) {
  const [name, domain] = email.split("@");
  if (!domain) return email;
  return `${name.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(6, name.length - 2)))}@${domain}`;
}

/** Field for the 6-digit code that confirms bank or Mobile Money details, shown once the code has been sent. */
export function PayoutCodeBox({ pending, code, setCode, onResend, busy }: {
  pending: PayoutPending; code: string; setCode: (v: string) => void; onResend: () => void; busy?: boolean;
}) {
  const { lang } = useI18n();
  const en = lang === "en";
  return (
    <div className="space-y-2 rounded-xl border border-gold-300 bg-gold-50 p-3 text-sm text-ink dark:bg-transparent">
      <p>
        {en ? "To confirm these payment details, enter the 6-digit code sent to " : "Pour confirmer ces coordonnées de paiement, saisissez le code à 6 chiffres envoyé à "}
        <b>{maskEmail(pending.email)}</b>.
      </p>
      <Field label={en ? "Confirmation code" : "Code de confirmation"}>
        <input className="input tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required
          value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} autoFocus />
      </Field>
      {pending.devCode && <p className="text-xs text-slate-500">{en ? "Test code: " : "Code de test : "}{pending.devCode}</p>}
      <button type="button" className="text-xs font-semibold text-brand-700 underline" disabled={busy} onClick={onResend}>
        {en ? "Send the code again" : "Renvoyer le code"}
      </button>
    </div>
  );
}
