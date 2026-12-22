import { useCallback, useEffect, useState } from "react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import type { Contacts } from "../../lib/contacts";
import { useCountries } from "../../lib/ref";
import { CONTRACT_LABELS, type JobOffer } from "../join/Jobs";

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

type OfferStatus = "draft" | "published" | "suspended" | "closed";
interface AdminOffer extends JobOffer { status: OfferStatus; applications: number; newApplications: number; updatedAt: string }
type AppStatus = "new" | "reviewed" | "interview" | "rejected" | "hired";
interface Application { id: string; fullName: string; email: string; phone: string; message: string | null; cvName: string; status: AppStatus; adminNote: string | null; createdAt: string; handledBy: string | null }

const OFFER_STATUS: Record<OfferStatus, { label: string; tone: string }> = {
  draft: { label: "Brouillon", tone: "bg-slate-200 text-slate-700" },
  published: { label: "Publiée", tone: "bg-emerald-100 text-emerald-900" },
  suspended: { label: "Suspendue", tone: "bg-gold-100 text-amber-900" },
  closed: { label: "Fermée", tone: "bg-slate-200 text-slate-700" },
};
const APP_STATUS: Record<AppStatus, string> = { new: "Nouvelle", reviewed: "Lue", interview: "Entretien", rejected: "Refusée", hired: "Retenue" };
const EMPTY_OFFER = { title: "", description: "", missions: "", skills: "", place: "", countryCode: "CM", contractType: "cdi" as JobOffer["contractType"], conditions: "", howToApply: "", closesOn: "" };

function OfferForm({ offer, onDone }: { offer: AdminOffer | null; onDone: () => void }) {
  const { errorText } = useI18n();
  const countries = useCountries();
  const [f, setF] = useState(offer ? {
    title: offer.title, description: offer.description, missions: offer.missions, skills: offer.skills, place: offer.place,
    countryCode: offer.countryCode ?? "", contractType: offer.contractType, conditions: offer.conditions ?? "", howToApply: offer.howToApply ?? "", closesOn: offer.closesOn ?? "",
  } : EMPTY_OFFER);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    setErr("");
    const body = { ...f, countryCode: f.countryCode || null, conditions: f.conditions.trim() || null, howToApply: f.howToApply.trim() || null, closesOn: f.closesOn || null };
    try {
      if (offer) await api.put(`/admin/join/jobs/${offer.id}`, body); else await api.post("/admin/join/jobs", body);
      onDone();
    } catch (e) {
      const x = e as ApiRequestError;
      setErr(x.issues?.length ? "Remplissez le titre, la description (20 caractères au moins), les missions, les compétences et le lieu." : errorText(x.code));
    }
  };
  return (
    <div className="card space-y-3 p-5">
      <h3 className="font-semibold text-ink">{offer ? "Modifier l'offre" : "Nouvelle offre (brouillon)"}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Titre du poste"><input className="input" value={f.title} onChange={set("title")} /></Field>
        <Field label="Type de contrat">
          <select className="input" value={f.contractType} onChange={set("contractType")}>
            {(Object.keys(CONTRACT_LABELS) as JobOffer["contractType"][]).map((k) => <option key={k} value={k}>{CONTRACT_LABELS[k][0]}</option>)}
          </select>
        </Field>
        <Field label="Lieu (ville ou « à distance »)"><input className="input" value={f.place} onChange={set("place")} /></Field>
        <Field label="Pays">
          <select className="input" value={f.countryCode} onChange={set("countryCode")}>
            <option value="">Aucun</option>
            {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Date limite (facultatif)"><input className="input" type="date" value={f.closesOn} onChange={set("closesOn")} /></Field>
      </div>
      <Field label="Description du poste"><textarea className="input min-h-[90px]" value={f.description} onChange={set("description")} /></Field>
      <Field label="Missions"><textarea className="input min-h-[90px]" value={f.missions} onChange={set("missions")} /></Field>
      <Field label="Compétences recherchées"><textarea className="input min-h-[70px]" value={f.skills} onChange={set("skills")} /></Field>
      <Field label="Conditions (facultatif)"><textarea className="input min-h-[60px]" value={f.conditions} onChange={set("conditions")} /></Field>
      <Field label="Comment postuler (facultatif)"><textarea className="input min-h-[60px]" value={f.howToApply} onChange={set("howToApply")} /></Field>
      {err && <Alert>{err}</Alert>}
      <div className="flex gap-2">
        <button type="button" className="btn-primary" onClick={save}>Enregistrer</button>
        <button type="button" className="btn-outline" onClick={onDone}>Annuler</button>
      </div>
    </div>
  );
}

function Applications({ offerId }: { offerId: string }) {
  const { errorText } = useI18n();
  const [apps, setApps] = useState<Application[] | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    api.get<{ applications: Application[] }>(`/admin/join/jobs/${offerId}/applications`).then((r) => setApps(r.applications))
      .catch((e: ApiRequestError) => setErr(errorText(e.code)));
  }, [offerId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  const update = async (id: string, body: { status?: AppStatus; adminNote?: string | null }) => {
    try { await api.patch(`/admin/join/applications/${id}`, body); load(); } catch (e) { setErr(errorText((e as ApiRequestError).code)); }
  };
  if (err) return <Alert>{err}</Alert>;
  if (!apps) return <Spinner />;
  if (!apps.length) return <p className="text-sm text-slate-600">Aucune candidature.</p>;
  return (
    <ul className="space-y-2">
      {apps.map((a) => (
        <li key={a.id} className="rounded-xl border border-slate-200 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-ink">{a.fullName}</span>
            <select className="input w-auto py-1" aria-label="Statut de la candidature" value={a.status} onChange={(e) => update(a.id, { status: e.target.value as AppStatus })}>
              {(Object.keys(APP_STATUS) as AppStatus[]).map((s) => <option key={s} value={s}>{APP_STATUS[s]}</option>)}
            </select>
          </div>
          <p className="mt-1 text-slate-700">
            <a className="text-brand-700 underline" href={`mailto:${a.email}`}>{a.email}</a> · <a className="text-brand-700 underline" href={`tel:${a.phone.replace(/[^+0-9]/g, "")}`}>{a.phone}</a> · {new Date(a.createdAt).toLocaleDateString("fr-FR")}
          </p>
          {a.message && <p className="mt-1 whitespace-pre-line text-slate-700">{a.message}</p>}
          <a className="mt-2 inline-flex font-semibold text-brand-700 underline" href={`/api/v1/admin/join/applications/${a.id}/cv`} target="_blank" rel="noopener noreferrer">Ouvrir le CV ({a.cvName})</a>
          <textarea className="input mt-2 min-h-[50px]" aria-label="Note de l'équipe" placeholder="Note de l'équipe" defaultValue={a.adminNote ?? ""}
            onBlur={(e) => e.target.value !== (a.adminNote ?? "") && update(a.id, { adminNote: e.target.value || null })} />
        </li>
      ))}
    </ul>
  );
}

function OfferRow({ o, onChanged, onEdit }: { o: AdminOffer; onChanged: () => void; onEdit: () => void }) {
  const { errorText } = useI18n();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const setStatus = async (status: Exclude<OfferStatus, "draft">) => {
    setErr("");
    try { await api.post(`/admin/join/jobs/${o.id}/status`, { status }); onChanged(); } catch (e) { setErr(errorText((e as ApiRequestError).code)); }
  };
  const actions: [Exclude<OfferStatus, "draft">, string][] = o.status === "published"
    ? [["suspended", "Suspendre"], ["closed", "Fermer"]]
    : o.status === "closed" ? [["published", "Republier"]] : [["published", "Publier"], ["closed", "Fermer"]];
  return (
    <li className="card overflow-hidden">
      <button type="button" className="flex w-full items-center justify-between gap-3 p-4 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="min-w-0">
          <span className="block truncate font-semibold text-ink">{o.title}</span>
          <span className="block truncate text-sm text-slate-600">{CONTRACT_LABELS[o.contractType][0]} · {o.place} · {o.applications} candidature{o.applications > 1 ? "s" : ""}{o.newApplications ? `, ${o.newApplications} nouvelle${o.newApplications > 1 ? "s" : ""}` : ""}</span>
        </span>
        <span className={`badge shrink-0 ${OFFER_STATUS[o.status].tone}`}>{OFFER_STATUS[o.status].label}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-slate-100 p-4">
          <div className="flex flex-wrap gap-2">
            {actions.map(([s, label]) => <button key={s} type="button" className={s === "published" ? "btn-primary" : "btn-outline"} onClick={() => setStatus(s)}>{label}</button>)}
            <button type="button" className="btn-outline" onClick={onEdit}>Modifier</button>
          </div>
          {err && <Alert>{err}</Alert>}
          <Applications offerId={o.id} />
        </div>
      )}
    </li>
  );
}

function JobOffers() {
  const { errorText } = useI18n();
  const [offers, setOffers] = useState<AdminOffer[] | null>(null);
  const [editing, setEditing] = useState<AdminOffer | "new" | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    api.get<{ offers: AdminOffer[] }>("/admin/join/jobs").then((r) => setOffers(r.offers)).catch((e: ApiRequestError) => setErr(errorText(e.code)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  return (
    <section id="emplois" className="scroll-mt-24">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold text-ink">Offres d'emploi NOHIVO</h2>
        {!editing && <button type="button" className="btn-primary" onClick={() => setEditing("new")}>Nouvelle offre</button>}
      </div>
      {editing && <div className="mt-3"><OfferForm offer={editing === "new" ? null : editing} onDone={() => { setEditing(null); load(); }} /></div>}
      {err && <div className="mt-3"><Alert>{err}</Alert></div>}
      {!offers ? <Spinner /> : offers.length === 0 ? <p className="mt-3 text-slate-600">Aucune offre.</p> : (
        <ul className="mt-3 space-y-3">{offers.map((o) => <OfferRow key={o.id} o={o} onChanged={load} onEdit={() => setEditing(o)} />)}</ul>
      )}
    </section>
  );
}

/** ADMIN › Rejoindre NOHIVO : NOHIVO's contacts, its job offers and the companies' partnership requests. */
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
      <JobOffers />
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
