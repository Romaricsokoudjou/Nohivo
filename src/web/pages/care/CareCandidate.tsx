import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Check, Circle, Upload, X } from "lucide-react";
import { Avatar } from "../../components/ProCard";
import { TrainingVideo } from "../../components/TrainingVideo";
import { CaseExplanation } from "../../components/CaseExplanation";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, fileUrl } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { formatDate, formatDateTime, L, useAction } from "../../lib/jobs";
import { useCities } from "../../lib/ref";
import {
  AVAILABILITIES, availabilityLabel, careStatusColor, careStatusLabel, DOC_KINDS, docKindLabel, placementStatusLabel, stepLabel, tradeName, useCareTrades,
  type CareAvailability, type CareStatus,
} from "../../lib/care";
import { ReportButton } from "./Care";

interface MyCandidate {
  id: string; status: CareStatus; statusReason: string | null; cityId: string; city: string; countryCode: string; district: string | null; headline: string | null;
  bio: string | null; experienceYears: number; skills: string[]; languages: string[]; availability: CareAvailability[]; photoKey: string | null;
  submittedAt: string | null; validatedAt: string | null; trades: string[];
  documents: { id: string; kind: string; fileName: string; status: string; reviewNote: string | null }[];
  references: { id: string; kind: string; name: string; phone: string; relation: string; childCare: boolean; status: string }[];
  interviews: { id: string; scheduledAt: string; mode: string; place: string | null; status: string }[];
  trainings: { id: string; module: string; startsOn: string | null; endsOn: string | null; status: string }[];
  placements: { id: string; status: string; startsOn: string | null; city: string; district: string | null; clientFirstName: string; clientPhone: string | null; address: string | null; tasks: string }[];
  steps: { step: string; result: "passed" | "failed" | null }[];
}

const listOf = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export function CareCandidatePage() {
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const [cand, setCand] = useState<MyCandidate | null | undefined>(undefined);
  const action = useAction();
  const load = useCallback(() => { api.get<{ candidate: MyCandidate | null }>("/care/me/candidate").then((r) => setCand(r.candidate)); }, []);
  useEffect(load, [load]);
  const act = (fn: () => Promise<unknown>, ok: string) => action.run(fn, ok).then((r) => { if (r) load(); return r; });
  if (cand === undefined) return <Spinner />;

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <PageTitle sub={l("NOHIVO recrute, vérifie et forme ses professionnels à domicile. Votre profil n'est visible des familles qu'après la validation finale.",
        "NOHIVO recruits, checks and trains its home professionals. Your profile is shown to families only after final validation.")}>
        {l("Devenir professionnel NOHIVO HOME SERVICES", "Become a NOHIVO HOME SERVICES professional")}
      </PageTitle>
      {cand && (
        <div className="card mb-6 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">{l("Statut de votre dossier", "Your file status")}</span>
            <span className={`badge ${careStatusColor(cand.status)}`}>{careStatusLabel(cand.status, lang)}</span>
          </div>
          {cand.statusReason && <p className="mt-2 text-sm text-slate-700">{cand.statusReason}</p>}
          {cand.status !== "candidate" && (
            <ul className="mt-4 space-y-1 text-sm">
              {cand.steps.map((s) => (
                <li key={s.step} className="flex items-center gap-2">
                  {s.result === "passed" ? <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" /> : s.result === "failed" ? <X className="h-4 w-4 text-red-600" aria-hidden="true" /> : <Circle className="h-4 w-4 text-slate-300" aria-hidden="true" />}
                  {stepLabel(s.step, lang)}
                </li>
              ))}
              <li className="flex items-center gap-2">
                {cand.status === "validated" ? <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" /> : <Circle className="h-4 w-4 text-slate-300" aria-hidden="true" />}
                {stepLabel("final", lang)}
              </li>
            </ul>
          )}
        </div>
      )}
      {cand && <CaseExplanation subject="care" className="mb-6" />}
      {cand?.status === "validated" && <div className="mb-6"><TrainingVideo kind="care" /></div>}
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {cand?.status !== "rejected" && <ProfileForm cand={cand} countryCode={cand?.countryCode ?? user?.countryCode ?? "CM"} act={act} busy={action.busy} />}
      {cand && cand.status !== "rejected" && (
        <>
          <PhotoBlock cand={cand} act={act} />
          <DocumentsBlock cand={cand} act={act} />
          <ReferencesBlock cand={cand} act={act} busy={action.busy} />
          {cand.status === "candidate" && (
            <div className="card mt-6 p-5">
              <p className="text-sm text-slate-700">
                {l("Pour envoyer votre dossier : pièce d'identité, justificatif de domicile, au moins 2 références, et pour la garde d'enfants un extrait de casier judiciaire et 2 références en garde d'enfants.",
                  "To send your file: ID, proof of address, at least 2 references, and for childcare a criminal record extract and 2 childcare references.")}
              </p>
              <button className="btn-primary mt-3" disabled={action.busy} onClick={() => act(() => api.post("/care/me/candidate/submit"), l("Dossier envoyé à l'équipe NOHIVO.", "File sent to the NOHIVO team."))}>
                {l("Envoyer mon dossier", "Send my file")}
              </button>
            </div>
          )}
        </>
      )}
      {cand && cand.interviews.length > 0 && (
        <section className="card mt-6 p-5">
          <h2 className="font-display text-lg font-bold">{l("Entretiens", "Interviews")}</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {cand.interviews.map((i) => <li key={i.id}>{formatDateTime(i.scheduledAt, lang)} · {i.place ?? i.mode} · {i.status === "done" ? l("fait", "done") : i.status === "missed" ? l("manqué", "missed") : l("prévu", "planned")}</li>)}
          </ul>
        </section>
      )}
      {cand && cand.trainings.length > 0 && (
        <section className="card mt-6 p-5">
          <h2 className="font-display text-lg font-bold">{l("Formations", "Training")}</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {cand.trainings.map((t) => <li key={t.id}>{t.module}{t.startsOn && ` · ${formatDate(t.startsOn, lang)}`} · {({ planned: l("prévue", "planned"), in_progress: l("en cours", "in progress"), passed: l("réussie", "passed"), failed: l("non réussie", "not passed") } as Record<string, string>)[t.status]}</li>)}
          </ul>
        </section>
      )}
      {cand && cand.placements.length > 0 && (
        <section className="card mt-6 p-5">
          <h2 className="font-display text-lg font-bold">{l("Mes placements", "My placements")}</h2>
          <ul className="mt-2 space-y-3 text-sm">
            {cand.placements.map((p) => (
              <li key={p.id} className="rounded-xl border border-slate-200 p-3">
                <b>{p.clientFirstName}</b> · {[p.district, p.city].filter(Boolean).join(", ")} · {placementStatusLabel(p.status, lang)}
                {p.startsOn && ` · ${formatDate(p.startsOn, lang)}`}
                <p className="mt-1 whitespace-pre-line text-slate-700">{p.tasks}</p>
                {p.address && <p className="mt-1"><b>{l("Adresse", "Address")} :</b> {p.address}</p>}
                {p.clientPhone && <p><b>{l("Téléphone", "Phone")} :</b> <a className="text-brand-700 underline" href={`tel:${p.clientPhone}`}>{p.clientPhone}</a></p>}
                {["trial", "active"].includes(p.status) && <div className="mt-2"><ReportButton target={{ placementId: p.id }} /></div>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {/* Inside NOHIVO WORKERS, no link leads to the clients' pages (his rule, 2026-12-16). */}
      {!window.location.pathname.startsWith("/pro") && <p className="mt-8 text-sm text-slate-600"><Link className="text-brand-700 underline" to="/care">← NOHIVO HOME SERVICES</Link></p>}
    </div>
  );
}

type Act = (fn: () => Promise<unknown>, ok: string) => Promise<boolean>;

function ProfileForm({ cand, countryCode, act, busy }: { cand: MyCandidate | null; countryCode: string; act: Act; busy: boolean }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const trades = useCareTrades();
  const cities = useCities(countryCode);
  const [f, setF] = useState({
    cityId: cand?.cityId ?? user?.cityId ?? "", district: cand?.district ?? "", headline: cand?.headline ?? "", bio: cand?.bio ?? "",
    experienceYears: String(cand?.experienceYears ?? 0), skills: (cand?.skills ?? []).join(", "), languages: (cand?.languages ?? []).join(", "),
    availability: cand?.availability ?? (["full_time"] as CareAvailability[]), trades: cand?.trades ?? ([] as string[]),
  });
  const tradesLocked = !!cand && cand.status !== "candidate";
  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    act(() => api.put("/care/me/candidate", {
      cityId: f.cityId, district: f.district || null, headline: f.headline, bio: f.bio || null, experienceYears: Number(f.experienceYears) || 0,
      skills: listOf(f.skills), languages: listOf(f.languages), availability: f.availability, trades: f.trades,
    }), l("Profil enregistré.", "Profile saved."));
  };
  return (
    <form onSubmit={save} className="card space-y-4 p-5">
      <h2 className="font-display text-lg font-bold">{l("Mon profil", "My profile")}</h2>
      <fieldset>
        <legend className="label">{l("Métiers", "Trades")}</legend>
        <div className="flex flex-wrap gap-2">
          {trades?.map((t) => (
            <label key={t.slug} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${f.trades.includes(t.slug) ? "border-brand-600 bg-brand-50" : "border-slate-200"} ${tradesLocked ? "opacity-70" : ""}`}>
              <input type="checkbox" disabled={tradesLocked} checked={f.trades.includes(t.slug)} onChange={() => setF({ ...f, trades: toggle(f.trades, t.slug) })} />
              {tradeName(t, lang)}
            </label>
          ))}
        </div>
        {tradesLocked && <p className="mt-1 text-xs text-slate-500">{l("Les métiers ne changent plus une fois le dossier envoyé. Contactez l'équipe pour en ajouter.", "Trades can't change once the file is sent. Contact the team to add one.")}</p>}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={l("Ville", "City")}>
          <select className="input" value={f.cityId} onChange={(e) => setF({ ...f, cityId: e.target.value })} required>
            <option value="">{l("Choisir", "Choose")}</option>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label={l("Quartier", "District")}><input className="input" value={f.district} onChange={(e) => setF({ ...f, district: e.target.value })} maxLength={120} /></Field>
      </div>
      <Field label={l("Présentation courte", "Short headline")}><input className="input" value={f.headline} onChange={(e) => setF({ ...f, headline: e.target.value })} minLength={3} maxLength={160} required /></Field>
      <Field label={l("Votre parcours", "Your background")}><textarea className="input min-h-24" value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} maxLength={3000} /></Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={l("Années d'expérience", "Years of experience")}><input type="number" min={0} max={60} className="input" value={f.experienceYears} onChange={(e) => setF({ ...f, experienceYears: e.target.value })} /></Field>
        <Field label={l("Compétences (séparées par des virgules)", "Skills (comma separated)")}><input className="input" value={f.skills} onChange={(e) => setF({ ...f, skills: e.target.value })} /></Field>
        <Field label={l("Langues parlées", "Languages spoken")}><input className="input" value={f.languages} onChange={(e) => setF({ ...f, languages: e.target.value })} /></Field>
      </div>
      <fieldset>
        <legend className="label">{l("Disponibilité", "Availability")}</legend>
        <div className="flex flex-wrap gap-2">
          {AVAILABILITIES.map((a) => (
            <label key={a} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm">
              <input type="checkbox" checked={f.availability.includes(a)} onChange={() => setF({ ...f, availability: toggle(f.availability, a) })} />{availabilityLabel(a, lang)}
            </label>
          ))}
        </div>
      </fieldset>
      <button className="btn-primary" disabled={busy || f.trades.length === 0 || f.availability.length === 0}>{cand ? l("Enregistrer", "Save") : l("Créer mon dossier", "Create my file")}</button>
    </form>
  );
}

function PhotoBlock({ cand, act }: { cand: MyCandidate; act: Act }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  // The photo is the account's profile photo, chosen in Paramètres › Profil (Romaric, 2026-12-20); a copy goes for validation.
  const useProfile = () => act(() => api.post("/care/me/candidate/photo/from-profile"), l("Photo envoyée pour validation.", "Photo sent for validation."));
  return (
    <section className="card mt-6 flex flex-wrap items-center gap-4 p-5">
      <Avatar name={user?.firstName ?? "?"} src={fileUrl(cand.photoKey ?? user?.avatarKey)} size="h-16 w-16" />
      <div className="flex-1 text-sm text-slate-700">{l("Photo de profil, visage bien visible. Elle sera montrée aux familles après validation.", "Profile photo with your face clearly visible. Shown to families after validation.")}</div>
      <div className="flex flex-wrap gap-2">
        {user?.avatarKey && (
          <button type="button" className="btn-outline" onClick={useProfile}>
            <Upload className="h-4 w-4" aria-hidden="true" />{l("Utiliser ma photo de profil", "Use my profile photo")}
          </button>
        )}
        <Link to="/parametres#profil" className="btn-outline">{user?.avatarKey ? l("Changer dans Paramètres", "Change in Settings") : l("Ajouter dans Paramètres", "Add in Settings")}</Link>
      </div>
    </section>
  );
}

function DocumentsBlock({ cand, act }: { cand: MyCandidate; act: Act }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [kind, setKind] = useState("identity");
  const upload = (file?: File) => {
    if (!file) return;
    const fd = new FormData();
    fd.set("kind", kind);
    fd.set("file", file);
    act(() => api.post("/care/me/candidate/documents", fd), l("Document envoyé.", "Document uploaded."));
  };
  return (
    <section className="card mt-6 p-5">
      <h2 className="font-display text-lg font-bold">{l("Pièces justificatives", "Supporting documents")}</h2>
      <p className="mt-1 text-xs text-slate-500">{l("Vos pièces ne sont vues que par l'équipe NOHIVO. Elles ne sont jamais montrées aux familles.", "Only the NOHIVO team sees your documents. They are never shown to families.")}</p>
      <ul className="mt-3 space-y-1 text-sm">
        {cand.documents.length === 0 && <li className="text-slate-500">{l("Aucun document envoyé.", "No document uploaded.")}</li>}
        {cand.documents.map((d) => (
          <li key={d.id}>
            {docKindLabel(d.kind, lang)} · {d.fileName} · {d.status === "approved" ? l("validé", "approved") : d.status === "rejected" ? l("refusé", "rejected") : l("en attente", "pending")}
            {d.reviewNote && <span className="text-red-700"> ({d.reviewNote})</span>}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value)}>
          {DOC_KINDS.map((k) => <option key={k} value={k}>{docKindLabel(k, lang)}</option>)}
        </select>
        <label className="btn-outline cursor-pointer">
          <Upload className="h-4 w-4" aria-hidden="true" />{l("Ajouter", "Add")}
          <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </div>
    </section>
  );
}

function ReferencesBlock({ cand, act, busy }: { cand: MyCandidate; act: Act; busy: boolean }) {
  const { lang } = useI18n();
  const l = L(lang);
  const editable = cand.status === "candidate" || cand.status === "verifying";
  const [r, setR] = useState({ kind: "professional", name: "", phone: "", relation: "", childCare: false });
  return (
    <section className="card mt-6 p-5">
      <h2 className="font-display text-lg font-bold">{l("Références", "References")}</h2>
      <p className="mt-1 text-xs text-slate-500">{l("Anciens employeurs ou personnes qui vous connaissent bien. Notre équipe les appelle.", "Former employers or people who know you well. Our team will call them.")}</p>
      <ul className="mt-3 space-y-1 text-sm">
        {cand.references.length === 0 && <li className="text-slate-500">{l("Aucune référence.", "No reference.")}</li>}
        {cand.references.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-2">
            <span>{x.name} · {x.relation} · {x.phone}{x.childCare && ` · ${l("garde d'enfants", "childcare")}`} · {({ pending: l("à contacter", "to contact"), confirmed: l("confirmée", "confirmed"), unreachable: l("injoignable", "unreachable"), negative: l("non concluante", "not conclusive") } as Record<string, string>)[x.status]}</span>
            {cand.status === "candidate" && <button className="text-xs text-red-700 underline" onClick={() => act(() => api.del(`/care/me/candidate/references/${x.id}`), l("Référence retirée.", "Reference removed."))}>{l("Retirer", "Remove")}</button>}
          </li>
        ))}
      </ul>
      {editable && (
        <form className="mt-3 grid gap-2 sm:grid-cols-2" onSubmit={(e) => {
          e.preventDefault();
          act(() => api.post("/care/me/candidate/references", r), l("Référence ajoutée.", "Reference added.")).then((ok) => { if (ok) setR({ ...r, name: "", phone: "", relation: "" }); });
        }}>
          <select className="input" value={r.kind} onChange={(e) => setR({ ...r, kind: e.target.value })}>
            <option value="professional">{l("Professionnelle", "Professional")}</option>
            <option value="personal">{l("Personnelle", "Personal")}</option>
          </select>
          <input className="input" placeholder={l("Nom", "Name")} value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} required minLength={2} />
          <input className="input" placeholder={l("Téléphone", "Phone")} value={r.phone} onChange={(e) => setR({ ...r, phone: e.target.value })} required minLength={6} />
          <input className="input" placeholder={l("Lien (ex. ancienne employeuse)", "Relation (e.g. former employer)")} value={r.relation} onChange={(e) => setR({ ...r, relation: e.target.value })} required minLength={2} />
          <label className="inline-flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={r.childCare} onChange={(e) => setR({ ...r, childCare: e.target.checked })} />{l("Cette personne m'a confié la garde de ses enfants", "This person trusted me with their children")}
          </label>
          <button className="btn-outline sm:col-span-2" disabled={busy}>{l("Ajouter la référence", "Add the reference")}</button>
        </form>
      )}
    </section>
  );
}
