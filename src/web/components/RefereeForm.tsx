import { useState, type FormEvent } from "react";
import { api, ApiRequestError } from "../lib/api";
import { useI18n } from "../lib/i18n";

/** Who recommends the professional, reachable by WhatsApp or call, or by e-mail (Romaric, 2026-12-16). */
export function RefereeForm({ initial, onSaved }: {
  initial: { refereeName?: string | null; refereePhone?: string | null; refereeEmail?: string | null } | null;
  onSaved: () => void;
}) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [name, setName] = useState(initial?.refereeName ?? "");
  const [phone, setPhone] = useState(initial?.refereePhone ?? "");
  const [email, setEmail] = useState(initial?.refereeEmail ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const saved = !!initial?.refereeName && (!!initial.refereePhone || !!initial.refereeEmail);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.put("/me/pro/referee", { name, phone, email });
      setMsg({ ok: true, text: l("Contact enregistré.", "Contact saved.") });
      onSaved();
    } catch (err) {
      const bad = err instanceof ApiRequestError && err.code === "validation_failed";
      setMsg({ ok: false, text: bad ? l("Indiquez un nom et un numéro (WhatsApp ou appel) ou un e-mail.", "Enter a name and a number (WhatsApp or call) or an e-mail.") : l("Une erreur est survenue.", "An error occurred.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="mt-3 grid gap-2 sm:grid-cols-3">
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-semibold text-slate-700">{l("Nom de la personne qui vous recommande", "Name of the person recommending you")}</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-semibold text-slate-700">{l("Téléphone (WhatsApp ou appel)", "Phone (WhatsApp or call)")}</span>
        <input className="input" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} placeholder="+237 6…" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-semibold text-slate-700">E-mail</span>
        <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={160} />
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
        <button type="submit" className="btn-outline" disabled={busy || name.trim().length < 2 || (!phone.trim() && !email.trim())}>
          {saved ? l("Mettre à jour le contact", "Update contact") : l("Enregistrer le contact", "Save contact")}
        </button>
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</span>}
      </div>
    </form>
  );
}
