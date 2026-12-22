import { useCallback, useEffect, useState } from "react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import type { Contacts } from "../../lib/contacts";

type Status = "new" | "in_progress" | "accepted" | "declined";
interface PartnerRequest {
  id: string; companyName: string; sector: string; countryCode: string; country: string | null; city: string; contactName: string;
  email: string; phone: string; website: string | null; message: string; status: Status; adminNote: string | null;
  createdAt: string; updatedAt: string; handledBy: string | null;
}

const STATUS: Record<Status, { label: string; tone: string }> = {
  new: { label: "Nouvelle", tone: "bg-gold-100 text-amber-900" },
  in_progress: { label: "En cours", tone: "bg-sky-100 text-sky-900" },
  accepted: { label: "Acceptée", tone: "bg-emerald-100 text-emerald-900" },
  declined: { label: "Refusée", tone: "bg-slate-200 text-slate-700" },
};

const FIELDS: [keyof Contacts, string, string][] = [
  ["emailContact", "E-mail de contact", "email"],
  ["emailPro", "E-mail des professionnels", "email"],
  ["whatsapp", "WhatsApp officiel", "tel"],
  ["phone", "Téléphone", "tel"],
  ["office", "Adresse du bureau", "text"],
  ["website", "Site officiel", "url"],
  ["facebook", "Facebook", "url"],
  ["tiktok", "TikTok", "url"],
  ["instagram", "Instagram", "url"],
  ["linkedin", "LinkedIn", "url"],
  ["youtube", "YouTube", "url"],
];

/** Coordonnées officielles (empty fields stay hidden on the site). */
function ContactsForm() {
  const { errorText } = useI18n();
  const [form, setForm] = useState<Record<keyof Contacts, string> | null>(null);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get<{ contacts: Contacts }>("/admin/join/contacts")
      .then((r) => setForm(Object.fromEntries(FIELDS.map(([k]) => [k, r.contacts[k] ?? ""])) as Record<keyof Contacts, string>))
      .catch((e: ApiRequestError) => setMsg({ kind: "error", text: errorText(e.code) }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!form) return msg ? <Alert>{msg.text}</Alert> : <Spinner />;
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await api.put("/admin/join/contacts", Object.fromEntries(FIELDS.map(([k]) => [k, form[k].trim() || null])));
      setMsg({ kind: "success", text: "Coordonnées enregistrées." });
    } catch (e) {
      const err = e as ApiRequestError;
      setMsg({ kind: "error", text: err.issues?.length ? "Vérifiez les champs : un lien commence par https://, un e-mail contient @." : errorText(err.code) });
    } finally { setBusy(false); }
  };
  return (
    <section className="card p-5">
      <h2 className="font-display text-xl font-bold text-ink">Coordonnées de NOHIVO</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {FIELDS.map(([k, label, type]) => (
          <Field key={k} label={label}>
            <input className="input" type={type} value={form[k]} placeholder={type === "url" ? "https://" : ""}
              onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          </Field>
        ))}
      </div>
      {msg && <div className="mt-3"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      <button type="button" className="btn-primary mt-4" disabled={busy} onClick={save}>Enregistrer</button>
    </section>
  );
}

function RequestRow({ r, onChanged }: { r: PartnerRequest; onChanged: () => void }) {
  const { errorText } = useI18n();
  const [open, setOpen] = useState(r.status === "new");
  const [note, setNote] = useState(r.adminNote ?? "");
  const [err, setErr] = useState("");
  const update = async (body: { status?: Status; adminNote?: string | null }) => {
    setErr("");
    try { await api.patch(`/admin/join/partner-requests/${r.id}`, body); onChanged(); }
    catch (e) { setErr(errorText((e as ApiRequestError).code)); }
  };
  return (
    <li className="card overflow-hidden">
      <button type="button" className="flex w-full items-center justify-between gap-3 p-4 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="min-w-0">
          <span className="block truncate font-semibold text-ink">{r.companyName}</span>
          <span className="block truncate text-sm text-slate-600">{r.sector} · {r.city}{r.country ? `, ${r.country}` : ""} · {new Date(r.createdAt).toLocaleDateString("fr-FR")}</span>
        </span>
        <span className={`badge shrink-0 ${STATUS[r.status].tone}`}>{STATUS[r.status].label}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-slate-100 p-4 text-sm">
          <p className="whitespace-pre-line text-ink">{r.message}</p>
          <p className="text-slate-700">
            {r.contactName} · <a className="text-brand-700 underline" href={`mailto:${r.email}`}>{r.email}</a> · <a className="text-brand-700 underline" href={`tel:${r.phone.replace(/[^+0-9]/g, "")}`}>{r.phone}</a>
            {r.website && <> · <a className="text-brand-700 underline" href={r.website} target="_blank" rel="noopener noreferrer">{r.website.replace(/^https:\/\//, "")}</a></>}
          </p>
          <Field label="Note de l'équipe">
            <textarea className="input min-h-[70px]" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (r.adminNote ?? "") && update({ adminNote: note || null })} />
          </Field>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(STATUS) as Status[]).filter((s) => s !== r.status && s !== "new").map((s) => (
              <button key={s} type="button" className={s === "declined" ? "btn-outline" : "btn-primary"} onClick={() => update({ status: s })}>{STATUS[s].label}</button>
            ))}
          </div>
          {r.handledBy && <p className="text-xs text-slate-500">Dernière action : {r.handledBy}, {new Date(r.updatedAt).toLocaleString("fr-FR")}</p>}
          {err && <Alert>{err}</Alert>}
        </div>
      )}
    </li>
  );
}

/** ADMIN › Rejoindre NOHIVO : NOHIVO's contacts and the companies' partnership requests. */
export function AdminJoin() {
  const { errorText } = useI18n();
  const [filter, setFilter] = useState<Status | "">("");
  const [data, setData] = useState<{ requests: PartnerRequest[]; counts: Record<string, number> } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    api.get<{ requests: PartnerRequest[]; counts: Record<string, number> }>(`/admin/join/partner-requests${filter ? `?status=${filter}` : ""}`)
      .then(setData).catch((e: ApiRequestError) => setError(errorText(e.code)));
  }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  const count = (s: Status) => data?.counts[s === "in_progress" ? "inProgress" : s] ?? 0;
  return (
    <div className="space-y-6">
      <PageTitle>Rejoindre NOHIVO</PageTitle>
      <ContactsForm />
      <section>
        <h2 className="font-display text-xl font-bold text-ink">Demandes de partenariat</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={filter === "" ? "btn-primary" : "btn-outline"} onClick={() => setFilter("")}>Toutes</button>
          {(Object.keys(STATUS) as Status[]).map((s) => (
            <button key={s} type="button" className={filter === s ? "btn-primary" : "btn-outline"} onClick={() => setFilter(s)}>{STATUS[s].label} ({count(s)})</button>
          ))}
        </div>
        {error && <div className="mt-3"><Alert>{error}</Alert></div>}
        {!data ? <Spinner /> : data.requests.length === 0 ? (
          <p className="mt-4 text-slate-600">Aucune demande.</p>
        ) : (
          <ul className="mt-4 space-y-3">{data.requests.map((r) => <RequestRow key={r.id} r={r} onChanged={load} />)}</ul>
        )}
      </section>
    </div>
  );
}
