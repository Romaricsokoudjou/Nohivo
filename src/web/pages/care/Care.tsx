import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowRight, BadgeCheck, ClipboardCheck, GraduationCap, HeartHandshake, MapPin, ShieldCheck, UserCheck } from "lucide-react";
import { Avatar } from "../../components/ProCard";
import { Alert, Field, PageTitle, Rating, Spinner, Stars } from "../../components/ui";
import { api, fileUrl, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { formatDate, L, useAction } from "../../lib/jobs";
import { useCities, useSearchCountry } from "../../lib/ref";
import {
  AVAILABILITIES, availabilityLabel, placementStatusLabel, requestStatusLabel, tradeName, useCareTerms, useCareTrades, type CarePro,
} from "../../lib/care";

/** Badge shown on professionals who passed every NOHIVO HOME SERVICES check. */
export function CareBadge({ child = false }: { child?: boolean }) {
  const { lang } = useI18n();
  const l = L(lang);
  return (
    <span className="inline-flex flex-wrap gap-1">
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">
        <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />{l("Vérifié et formé par NOHIVO", "Checked and trained by NOHIVO")}
      </span>
      {child && (
        <span className="inline-flex items-center gap-1 rounded-full bg-gold-100 px-2 py-0.5 text-xs font-semibold text-gold-700 ring-1 ring-gold-300">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />{l("Contrôles renforcés enfance", "Reinforced childcare checks")}
        </span>
      )}
    </span>
  );
}

function ProTile({ pro }: { pro: CarePro }) {
  const { lang } = useI18n();
  const l = L(lang);
  return (
    <Link to={`/care/profil/${pro.id}`} className="card flex flex-col gap-3 p-5 transition hover:-translate-y-0.5 hover:shadow-lg">
      <div className="flex items-center gap-3">
        <Avatar name={pro.displayName} src={fileUrl(pro.photoKey)} />
        <div className="min-w-0">
          <p className="font-display text-lg font-bold">{pro.displayName}</p>
          <p className="flex items-center gap-1 text-sm text-slate-600"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{[pro.district, pro.city].filter(Boolean).join(", ")}</p>
        </div>
      </div>
      <p className="text-sm text-slate-700">{pro.headline}</p>
      <p className="text-xs text-slate-600">{pro.trades.map((t) => tradeName(t, lang)).join(" · ")}</p>
      <p className="text-xs text-slate-600">
        {l(`${pro.experienceYears} an(s) d'expérience`, `${pro.experienceYears} year(s) of experience`)} · {pro.availability.map((a) => availabilityLabel(a, lang)).join(", ")}
      </p>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
        <CareBadge child={pro.childCareChecked} />
        <Rating value={pro.ratingAvg} count={pro.ratingCount} />
      </div>
    </Link>
  );
}

export function CarePage() {
  const { lang } = useI18n();
  const l = L(lang);
  const [params, setParams] = useSearchParams();
  const [country] = useSearchCountry();
  const cities = useCities(country);
  const trades = useCareTrades();
  const [pros, setPros] = useState<CarePro[] | null>(null);
  const trade = params.get("metier") ?? "";
  const city = params.get("ville") ?? "";
  const availability = params.get("dispo") ?? "";
  useEffect(() => {
    setPros(null);
    api.get<{ pros: CarePro[] }>(`/care/pros${qs({ trade, city, availability })}`).then((r) => setPros(r.pros)).catch(() => setPros([]));
  }, [trade, city, availability]);
  const set = (k: string, v: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };

  const steps = [
    { icon: UserCheck, text: l("Identité, justificatifs et références vérifiés", "Identity, documents and references checked") },
    { icon: ClipboardCheck, text: l("Entretien, comportement et compétences évalués", "Interview, behaviour and skills assessed") },
    { icon: GraduationCap, text: l("Formation adaptée au métier", "Trade training") },
    { icon: ShieldCheck, text: l("Contrôles renforcés pour la garde d'enfants", "Reinforced checks for childcare") },
  ];

  return (
    <div>
      <section className="bg-gradient-to-br from-brand-800 to-brand-950 text-white">
        <div className="mx-auto max-w-7xl px-4 py-14">
          <p className="text-xs font-semibold uppercase tracking-wider text-gold-300">{l("Personnel à domicile", "Home staff")}</p>
          <h1 className="mt-1 font-display text-4xl font-bold text-white sm:text-5xl">NOHIVO <span className="text-gold-300">HOME SERVICES</span></h1>
          <p className="mt-3 max-w-2xl text-brand-100">
            {l("Ménagères, baby-sitters, aides à domicile, agents d'entretien, déménageurs : NOHIVO recrute, vérifie et forme chaque professionnel avant de vous le présenter.",
              "Housekeepers, babysitters, home helps, cleaners, movers: NOHIVO recruits, checks and trains every professional before introducing them to you.")}
          </p>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s) => (
              <li key={s.text} className="flex items-start gap-2 rounded-xl bg-white/5 p-3 text-sm text-brand-50">
                <s.icon className="mt-0.5 h-4 w-4 shrink-0 text-gold-300" aria-hidden="true" />{s.text}
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/care/demande" className="inline-flex items-center gap-2 rounded-lg bg-gold-400 px-4 py-2 text-sm font-semibold text-brand-950 hover:bg-gold-300">
              {l("Faire une demande", "Make a request")}<ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link to="/care/demandes" className="inline-flex items-center gap-2 rounded-lg border border-white/30 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10">
              {l("Mes demandes HOME SERVICES", "My HOME SERVICES requests")}
            </Link>
            <Link to="/rejoindre#home-services" className="inline-flex items-center gap-2 rounded-lg border border-white/30 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10">
              {l("Travailler à domicile avec NOHIVO", "Work in homes with NOHIVO")}
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-10">
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          <select className="input" aria-label={l("Métier", "Trade")} value={trade} onChange={(e) => set("metier", e.target.value)}>
            <option value="">{l("Tous les métiers", "All trades")}</option>
            {trades?.map((t) => <option key={t.slug} value={t.slug}>{tradeName(t, lang)}</option>)}
          </select>
          <select className="input" aria-label={l("Ville", "City")} value={city} onChange={(e) => set("ville", e.target.value)}>
            <option value="">{l("Toutes les villes", "All cities")}</option>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="input" aria-label={l("Disponibilité", "Availability")} value={availability} onChange={(e) => set("dispo", e.target.value)}>
            <option value="">{l("Toutes disponibilités", "Any availability")}</option>
            {AVAILABILITIES.map((a) => <option key={a} value={a}>{availabilityLabel(a, lang)}</option>)}
          </select>
        </div>
        {!pros ? <Spinner /> : pros.length === 0 ? (
          <div className="card p-8 text-center text-slate-600">
            {l("Aucun professionnel validé pour ces critères pour le moment. Faites une demande : notre équipe vous trouve la bonne personne.",
              "No validated professional for these criteria yet. Make a request: our team will find the right person for you.")}
            <div className="mt-4"><Link to={`/care/demande${qs({ metier: trade })}`} className="btn-primary">{l("Faire une demande", "Make a request")}</Link></div>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{pros.map((p) => <ProTile key={p.id} pro={p} />)}</div>
        )}
        <p className="mt-8 text-sm text-slate-600">
          <Link className="text-brand-700 underline" to="/care/conditions">{l("Conditions tarifaires et conditions de service", "Pricing and terms of service")}</Link>
        </p>
      </section>
    </div>
  );
}

export function CareProPage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<{ pro: CarePro; reviews: { rating: number; comment: string | null; createdAt: string; clientName: string }[] } | null | undefined>(undefined);
  useEffect(() => { api.get<NonNullable<typeof data>>(`/care/pros/${id}`).then(setData).catch(() => setData(null)); }, [id]);
  if (data === undefined) return <Spinner />;
  if (data === null) return <div className="mx-auto max-w-3xl px-4 py-16 text-center text-slate-600">{l("Ce profil n'est pas disponible.", "This profile is not available.")}</div>;
  const { pro, reviews } = data;
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Link to="/care" className="text-sm text-brand-700 underline">← NOHIVO HOME SERVICES</Link>
      <div className="card mt-4 p-6">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={pro.displayName} src={fileUrl(pro.photoKey)} size="h-20 w-20" />
          <div>
            <h1 className="font-display text-3xl font-bold">{pro.displayName}</h1>
            <p className="text-slate-600">{[pro.district, pro.city].filter(Boolean).join(", ")}</p>
            <div className="mt-2"><CareBadge child={pro.childCareChecked} /></div>
          </div>
        </div>
        <p className="mt-5 font-semibold">{pro.headline}</p>
        {pro.bio && <p className="mt-2 whitespace-pre-line text-slate-700">{pro.bio}</p>}
        <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-slate-500">{l("Métiers", "Trades")}</dt><dd>{pro.trades.map((t) => tradeName(t, lang)).join(", ")}</dd></div>
          <div><dt className="text-slate-500">{l("Expérience", "Experience")}</dt><dd>{l(`${pro.experienceYears} an(s)`, `${pro.experienceYears} year(s)`)}</dd></div>
          <div><dt className="text-slate-500">{l("Disponibilité", "Availability")}</dt><dd>{pro.availability.map((a) => availabilityLabel(a, lang)).join(", ")}</dd></div>
          {pro.languages.length > 0 && <div><dt className="text-slate-500">{l("Langues", "Languages")}</dt><dd>{pro.languages.join(", ")}</dd></div>}
          {pro.skills.length > 0 && <div className="sm:col-span-2"><dt className="text-slate-500">{l("Compétences", "Skills")}</dt><dd>{pro.skills.join(", ")}</dd></div>}
        </dl>
        <p className="mt-5 rounded-xl bg-brand-50 p-3 text-sm text-brand-800">
          {l("Pour protéger chacun, les coordonnées du professionnel vous sont données par NOHIVO une fois le placement confirmé.",
            "To protect everyone, NOHIVO gives you the professional's contact details once the placement is confirmed.")}
        </p>
        <Link to={`/care/demande${qs({ pro: pro.id, metier: pro.trades[0]?.slug })}`} className="btn-primary mt-5 inline-flex">{l("Demander ce profil", "Request this profile")}</Link>
      </div>
      <h2 className="mt-8 font-display text-xl font-bold">{l("Avis des familles", "Reviews from families")}</h2>
      {reviews.length === 0 ? <p className="mt-2 text-sm text-slate-500">{l("Pas encore d'avis.", "No reviews yet.")}</p> : (
        <ul className="mt-3 space-y-3">
          {reviews.map((r, i) => (
            <li key={i} className="card p-4 text-sm">
              <div className="flex items-center justify-between"><b>{r.clientName}</b><Stars value={r.rating} /></div>
              {r.comment && <p className="mt-1 text-slate-700">{r.comment}</p>}
              <p className="mt-1 text-xs text-slate-500">{formatDate(r.createdAt, lang)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CareRequestPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const trades = useCareTrades();
  const cities = useCities(user?.countryCode ?? "CM");
  const terms = useCareTerms(user?.countryCode ?? "CM");
  const action = useAction();
  const preferred = params.get("pro");
  const [form, setForm] = useState({
    tradeSlug: params.get("metier") ?? "", cityId: user?.cityId ?? "", district: "", address: "", schedule: "full_time", startDate: "",
    tasks: "", details: "", childrenCount: "", childrenAges: "",
  });
  useEffect(() => { if (!form.tradeSlug && trades?.length) setForm((f) => ({ ...f, tradeSlug: trades[0].slug })); }, [trades, form.tradeSlug]);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const child = trades?.find((t) => t.slug === form.tradeSlug)?.childCare;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await action.run(() => api.post("/care/requests", {
      tradeSlug: form.tradeSlug, cityId: form.cityId, district: form.district || null, address: form.address || null, preferredCandidateId: preferred || null,
      schedule: form.schedule, startDate: form.startDate || null, tasks: form.tasks, details: form.details || null,
      childrenCount: child ? Number(form.childrenCount) || null : null, childrenAges: child ? form.childrenAges || null : null,
    }));
    if (ok) navigate("/care/demandes?envoyee=1");
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <PageTitle sub={l("Décrivez vos besoins. Notre équipe étudie votre demande et vous propose un professionnel validé.",
        "Describe what you need. Our team reviews your request and proposes a validated professional.")}>{l("Demande NOHIVO HOME SERVICES", "NOHIVO HOME SERVICES request")}</PageTitle>
      {preferred && <Alert kind="info">{l("Le profil que vous avez choisi est joint à votre demande.", "The profile you chose is attached to your request.")}</Alert>}
      <form onSubmit={submit} className="card mt-4 space-y-4 p-6">
        <Field label={l("Métier", "Trade")}>
          <select className="input" value={form.tradeSlug} onChange={set("tradeSlug")} required>
            {trades?.map((t) => <option key={t.slug} value={t.slug}>{tradeName(t, lang)}</option>)}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={l("Ville", "City")}>
            <select className="input" value={form.cityId} onChange={set("cityId")} required>
              <option value="">{l("Choisir", "Choose")}</option>
              {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={l("Quartier", "District")}><input className="input" value={form.district} onChange={set("district")} maxLength={120} /></Field>
        </div>
        <Field label={l("Adresse", "Address")} hint={l("Communiquée au professionnel seulement après confirmation du placement.", "Shared with the professional only once the placement is confirmed.")}>
          <input className="input" value={form.address} onChange={set("address")} maxLength={500} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={l("Horaires", "Hours")}>
            <select className="input" value={form.schedule} onChange={set("schedule")}>
              {AVAILABILITIES.map((a) => <option key={a} value={a}>{availabilityLabel(a, lang)}</option>)}
            </select>
          </Field>
          <Field label={l("Date de début souhaitée", "Preferred start date")}><input type="date" className="input" value={form.startDate} onChange={set("startDate")} /></Field>
        </div>
        {child && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={l("Nombre d'enfants", "Number of children")}><input type="number" min={1} max={20} className="input" value={form.childrenCount} onChange={set("childrenCount")} required /></Field>
            <Field label={l("Âges des enfants", "Children's ages")}><input className="input" value={form.childrenAges} onChange={set("childrenAges")} maxLength={120} /></Field>
          </div>
        )}
        <Field label={l("Tâches attendues", "Expected tasks")}>
          <textarea className="input min-h-28" value={form.tasks} onChange={set("tasks")} minLength={10} maxLength={3000} required />
        </Field>
        <Field label={l("Autres précisions", "Other details")}><textarea className="input min-h-20" value={form.details} onChange={set("details")} maxLength={3000} /></Field>
        {terms?.pricing && <div className="rounded-xl bg-ivory p-3 text-sm text-slate-700"><b>{l("Conditions tarifaires", "Pricing")} : </b>{terms.pricing}</div>}
        {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
        <button className="btn-primary w-full" disabled={action.busy}>{l("Envoyer ma demande", "Send my request")}</button>
      </form>
    </div>
  );
}

interface MyRequest { id: string; tradeFr: string; tradeEn: string; schedule: string; startDate: string | null; tasks: string; district: string | null; city: string; status: string; createdAt: string }
interface MyPlacement {
  id: string; requestId: string; status: string; startsOn: string | null; endsOn: string | null; terms: string | null; candidateId: string; displayName: string;
  photoKey: string | null; phone: string | null; myRating: number | null;
}

export function MyCareRequestsPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const [params] = useSearchParams();
  const [data, setData] = useState<{ requests: MyRequest[]; placements: MyPlacement[] } | null>(null);
  const action = useAction();
  const load = useCallback(() => { api.get<{ requests: MyRequest[]; placements: MyPlacement[] }>("/care/requests").then(setData); }, []);
  useEffect(load, [load]);
  const act = (fn: () => Promise<unknown>, ok: string) => action.run(fn, ok).then((r) => { if (r) load(); });
  if (!data) return <Spinner />;
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <PageTitle sub={<Link className="text-brand-700 underline" to="/care/demande">{l("Nouvelle demande", "New request")}</Link>}>{l("Mes demandes HOME SERVICES", "My HOME SERVICES requests")}</PageTitle>
      {params.get("envoyee") && <Alert kind="success">{l("Demande envoyée. Notre équipe l'étudie et revient vers vous.", "Request sent. Our team is reviewing it and will get back to you.")}</Alert>}
      {action.msg && <div className="mt-3"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {data.requests.length === 0 ? <div className="card mt-4 p-6 text-slate-600">{l("Aucune demande pour le moment.", "No request yet.")}</div> : (
        <ul className="mt-4 space-y-4">
          {data.requests.map((r) => (
            <li key={r.id} className="card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b>{lang === "en" ? r.tradeEn : r.tradeFr}</b>
                <span className="badge bg-brand-50 text-brand-800">{requestStatusLabel(r.status, lang)}</span>
              </div>
              <p className="mt-1 text-sm text-slate-600">{[r.district, r.city].filter(Boolean).join(", ")} · {availabilityLabel(r.schedule, lang)}{r.startDate && ` · ${formatDate(r.startDate, lang)}`}</p>
              <p className="mt-2 whitespace-pre-line text-sm">{r.tasks}</p>
              {data.placements.filter((p) => p.requestId === r.id).map((p) => (
                <PlacementCard key={p.id} p={p} act={act} busy={action.busy} />
              ))}
              <div className="mt-3 flex flex-wrap gap-3 text-sm">
                {["new", "in_review", "proposed"].includes(r.status) && (
                  <button className="text-red-700 underline" onClick={() => { if (window.confirm(l("Annuler cette demande ?", "Cancel this request?"))) act(() => api.post(`/care/requests/${r.id}/cancel`), l("Demande annulée.", "Request cancelled.")); }}>
                    {l("Annuler la demande", "Cancel the request")}
                  </button>
                )}
                {!data.placements.some((p) => p.requestId === r.id) && <ReportButton target={{ requestId: r.id }} onDone={load} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PlacementCard({ p, act, busy }: { p: MyPlacement; act: (fn: () => Promise<unknown>, ok: string) => Promise<void>; busy: boolean }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const confirmed = ["trial", "active", "ended", "interrupted"].includes(p.status);
  return (
    <div className="mt-4 rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={p.displayName} src={fileUrl(p.photoKey)} size="h-10 w-10" />
        <div className="min-w-0 flex-1">
          <Link to={`/care/profil/${p.candidateId}`} className="font-semibold text-brand-700 underline">{p.displayName}</Link>
          <p className="text-xs text-slate-600">{placementStatusLabel(p.status, lang)}{p.startsOn && ` · ${l("début", "start")} ${formatDate(p.startsOn, lang)}`}</p>
        </div>
      </div>
      {p.terms && <p className="mt-2 text-sm text-slate-700">{p.terms}</p>}
      {p.phone && <p className="mt-2 text-sm"><b>{l("Téléphone", "Phone")} :</b> <a className="text-brand-700 underline" href={`tel:${p.phone}`}>{p.phone}</a></p>}
      {p.status === "proposed" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy} onClick={() => act(() => api.post(`/care/placements/${p.id}/answer`, { accept: true }), l("Placement confirmé.", "Placement confirmed."))}>{l("Accepter ce profil", "Accept this profile")}</button>
          <button className="btn-outline" disabled={busy} onClick={() => act(() => api.post(`/care/placements/${p.id}/answer`, { accept: false }), l("Proposition déclinée.", "Proposal declined."))}>{l("Décliner", "Decline")}</button>
        </div>
      )}
      {confirmed && p.myRating == null && (
        <div className="mt-3 space-y-2">
          <p className="text-sm font-semibold">{l("Évaluer le service", "Rate the service")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <select className="input w-28" value={rating} onChange={(e) => setRating(Number(e.target.value))}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} / 5</option>)}</select>
            <input className="input flex-1" placeholder={l("Commentaire (facultatif)", "Comment (optional)")} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} />
            <button className="btn-outline" disabled={busy} onClick={() => act(() => api.post(`/care/placements/${p.id}/review`, { rating, comment: comment || undefined }), l("Merci pour votre avis.", "Thank you for your review."))}>{l("Envoyer", "Send")}</button>
          </div>
        </div>
      )}
      {p.myRating != null && <p className="mt-2 text-sm text-slate-600">{l("Votre note", "Your rating")} : {p.myRating} / 5</p>}
      {confirmed && <div className="mt-3"><ReportButton target={{ placementId: p.id }} /></div>}
    </div>
  );
}

/** Lets a client or a professional report a problem. A safety report suspends the professional at once. */
export function ReportButton({ target, onDone }: { target: { placementId?: string; requestId?: string }; onDone?: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("complaint");
  const [description, setDescription] = useState("");
  const action = useAction();
  if (!open) return <button className="text-sm text-red-700 underline" onClick={() => setOpen(true)}>{l("Signaler un problème", "Report a problem")}</button>;
  return (
    <div className="space-y-2 rounded-xl bg-red-50 p-3">
      <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
        <option value="complaint">{l("Réclamation", "Complaint")}</option>
        <option value="quality">{l("Qualité du service", "Service quality")}</option>
        <option value="incident">{l("Incident", "Incident")}</option>
        <option value="safety">{l("Sécurité (urgent)", "Safety (urgent)")}</option>
      </select>
      {kind === "safety" && (
        <p className="text-xs text-red-800">
          {l("Un signalement de sécurité suspend aussitôt le professionnel pendant l'enquête. En cas de danger immédiat, appelez d'abord les secours.",
            "A safety report suspends the professional at once during the investigation. If anyone is in immediate danger, call emergency services first.")}
        </p>
      )}
      <textarea className="input min-h-20" placeholder={l("Décrivez ce qui s'est passé", "Describe what happened")} value={description} onChange={(e) => setDescription(e.target.value)} minLength={10} maxLength={4000} />
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <div className="flex gap-2">
        <button className="btn-danger" disabled={action.busy || description.trim().length < 10}
          onClick={() => action.run(() => api.post("/care/reports", { ...target, kind, description }), l("Signalement envoyé à l'équipe NOHIVO.", "Report sent to the NOHIVO team.")).then((ok) => { if (ok) { setDescription(""); onDone?.(); } })}>
          {l("Envoyer le signalement", "Send the report")}
        </button>
        <button className="btn-outline" onClick={() => setOpen(false)}>{l("Fermer", "Close")}</button>
      </div>
    </div>
  );
}

export function CareTermsPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const [searchCountry] = useSearchCountry();
  const terms = useCareTerms(user?.countryCode ?? searchCountry);
  if (terms === undefined) return <Spinner />;
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <PageTitle>{l("Conditions NOHIVO HOME SERVICES", "NOHIVO HOME SERVICES terms")}</PageTitle>
      {!terms ? <div className="card p-6 text-slate-600">{l("Les conditions de ce pays vous sont communiquées par notre équipe.", "The terms for this country are given by our team.")}</div> : (
        <div className="space-y-6">
          <section className="card p-6">
            <h2 className="flex items-center gap-2 font-display text-xl font-bold"><HeartHandshake className="h-5 w-5 text-gold-600" aria-hidden="true" />{l("Conditions tarifaires", "Pricing")}</h2>
            <p className="mt-2 whitespace-pre-line text-slate-700">{terms.pricing ?? l("Communiquées par notre équipe.", "Given by our team.")}</p>
          </section>
          {terms.contract && !/^\s*(BROUILLON|DRAFT)/.test(terms.contract) && (
            <section className="card p-6">
              <h2 className="font-display text-xl font-bold">{l("Conditions de service", "Terms of service")}</h2>
              <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{terms.contract}</p>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
