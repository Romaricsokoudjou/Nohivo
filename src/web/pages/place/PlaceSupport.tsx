import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { AlertTriangle, ArrowLeft, Camera, MessageCircle, Send, Star } from "lucide-react";
import { Alert, PageTitle, Spinner, Stars } from "../../components/ui";
import { api, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { shrinkImage } from "../../lib/images";
import { SCORE_KEYS, tx, usePlaceAction, type PlaceBooking } from "../../lib/place";
import { StayPage } from "./Place";

/** NOHIVO PLACE: reports and complaints, reviews and stay follow-up, for clients, owners and NOHIVO ADMIN. */

type T = { fr: string; en: string };

export const CATEGORIES: Record<string, T> = {
  welcome: { fr: "Qualité de l'accueil", en: "Welcome" },
  cleanliness: { fr: "Propreté", en: "Cleanliness" },
  comfort: { fr: "Confort", en: "Comfort" },
  safety: { fr: "Sécurité", en: "Safety" },
  prices: { fr: "Respect des tarifs", en: "Prices respected" },
  equipment: { fr: "Qualité des équipements", en: "Equipment" },
  photos: { fr: "Conformité des photos", en: "Photos match" },
  staff: { fr: "Comportement du personnel", en: "Staff behaviour" },
  overall: { fr: "Qualité générale du séjour", en: "Overall stay" },
  fake_listing: { fr: "Fausse annonce", en: "Fake listing" },
  not_existing: { fr: "Établissement inexistant", en: "Property does not exist" },
  fraud: { fr: "Pratique frauduleuse", en: "Fraud" },
  other: { fr: "Autre", en: "Other" },
};
const STAY_CATEGORIES = ["welcome", "cleanliness", "comfort", "safety", "prices", "equipment", "photos", "staff", "overall"];
const LISTING_CATEGORIES = ["fake_listing", "not_existing", "fraud", "other"];

export const QUICK: Record<string, T> = {
  all_good: { fr: "Tout se passe bien", en: "All is well" },
  matches_photos: { fr: "Le logement est conforme aux photos", en: "The room matches the photos" },
  friendly_staff: { fr: "Le personnel est accueillant", en: "The staff is friendly" },
  not_clean: { fr: "Le logement manque de propreté", en: "The room is not clean" },
  not_as_described: { fr: "Le logement ne correspond pas à la description", en: "The room is not as described" },
  safety_problem: { fr: "Je rencontre un problème de sécurité", en: "I have a safety problem" },
  equipment_broken: { fr: "Un équipement annoncé ne fonctionne pas", en: "An advertised item does not work" },
  conditions_not_respected: { fr: "Le propriétaire ne respecte pas les conditions convenues", en: "The owner does not respect the agreed conditions" },
  urgent_help: { fr: "J'ai besoin d'une assistance urgente", en: "I need urgent help" },
};

export const PRIORITY: Record<string, { t: T; tone: string }> = {
  normal: { t: { fr: "Normal", en: "Normal" }, tone: "bg-slate-100 text-slate-700" },
  important: { t: { fr: "Important", en: "Important" }, tone: "bg-amber-100 text-amber-800" },
  urgent: { t: { fr: "Urgent", en: "Urgent" }, tone: "bg-orange-100 text-orange-800" },
  critical: { t: { fr: "Critique", en: "Critical" }, tone: "bg-red-600 text-white" },
};
export const REPORT_STATUS: Record<string, T> = {
  open: { fr: "Ouvert", en: "Open" }, in_progress: { fr: "En cours", en: "In progress" }, resolved: { fr: "Résolu", en: "Resolved" }, closed: { fr: "Clos", en: "Closed" },
};

export interface Report {
  id: string; number: string; kind: string; category: string; rating: number | null; quickAnswer: string | null; comment: string | null; priority: string; status: string;
  source: string; resolution: string | null; createdAt: string; updatedAt: string; bookingId: string | null; establishmentId: string; establishmentName: string;
  bookingReference?: string | null; clientName?: string; clientMemberId?: string; messages?: number;
}
interface Detail { report: Report; messages: { id: string; role: string; body: string; internal: boolean; createdAt: string; authorName: string }[]; photos: { id: string }[] }

/* ------------------------------------------------------------------ */
/* Report form (stay or listing)                                       */
/* ------------------------------------------------------------------ */

export function ReportForm({ bookingId, establishmentCode, onDone }: { bookingId?: string; establishmentCode?: string; onDone: (id: string) => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const listing = !bookingId;
  const [category, setCategory] = useState(listing ? "fake_listing" : "overall");
  const [rating, setRating] = useState(0);
  const [quick, setQuick] = useState("");
  const [comment, setComment] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const { msg, busy, run } = usePlaceAction();
  const send = () => run(async () => {
    const fd = new FormData();
    if (bookingId) fd.set("bookingId", bookingId);
    if (establishmentCode) fd.set("establishmentCode", establishmentCode);
    fd.set("category", category);
    if (rating) fd.set("rating", String(rating));
    if (quick) fd.set("quickAnswer", quick);
    if (comment.trim()) fd.set("comment", comment.trim());
    for (const p of photos) fd.append("photos", await shrinkImage(p, 1800, 1800));
    const r = await api.post<{ id: string }>("/me/place/support/reports", fd);
    onDone(r.id);
  });
  return (
    <div className="space-y-3">
      <select className="input" value={category} onChange={(e) => setCategory(e.target.value)} aria-label={l("Catégorie", "Category")}>
        {(listing ? LISTING_CATEGORIES : STAY_CATEGORIES).map((k) => <option key={k} value={k}>{tx(lang, CATEGORIES[k])}</option>)}
      </select>
      {!listing && (
        <>
          <div className="flex items-center gap-1" role="radiogroup" aria-label={l("Note", "Rating")}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rating === n} onClick={() => setRating(n)} aria-label={`${n}/5`}>
                <Star className={`h-8 w-8 ${n <= rating ? "fill-gold-400 text-gold-500" : "text-slate-300"}`} aria-hidden="true" />
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(QUICK).map(([k, t]) => (
              <button key={k} type="button" onClick={() => setQuick(quick === k ? "" : k)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${quick === k ? (k === "urgent_help" || k === "safety_problem" ? "border-red-600 bg-red-600 text-white" : "border-brand-700 bg-brand-700 text-white") : "border-slate-300 bg-white"}`}>
                {tx(lang, t)}
              </button>
            ))}
          </div>
        </>
      )}
      <textarea className="input min-h-24" placeholder={l("Votre commentaire", "Your comment")} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={4000} />
      <label className="btn-outline inline-flex cursor-pointer"><Camera className="h-4 w-4" aria-hidden="true" />{photos.length ? l(`${photos.length} photo(s)`, `${photos.length} photo(s)`) : l("Joindre des photos", "Attach photos")}
        <input type="file" hidden multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhotos(Array.from(e.target.files ?? []).slice(0, 4))} /></label>
      {(quick === "urgent_help" || quick === "safety_problem" || category === "safety") && (
        <Alert>{l("En cas de danger immédiat, appelez d'abord les secours de votre pays. NOHIVO est prévenu dès l'envoi.", "If you are in immediate danger, call your country's emergency number first. NOHIVO is alerted as soon as you send this.")}</Alert>
      )}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <button type="button" className="btn-primary w-full" disabled={busy || (!listing && !quick && !rating && comment.trim().length < 2) || (listing && comment.trim().length < 2)} onClick={send}>
        <Send className="h-4 w-4" aria-hidden="true" />{l("Envoyer", "Send")}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Thread of a report                                                  */
/* ------------------------------------------------------------------ */

export function ReportThread({ base, viewer }: { base: string; viewer: "client" | "owner" | "admin" }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [d, setD] = useState<Detail | null>(null);
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const { msg, busy, run } = usePlaceAction();
  const load = () => api.get<Detail>(base).then(setD);
  useEffect(() => { run(load); }, [base]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return msg ? <Alert>{msg.text}</Alert> : <Spinner />;
  const r = d.report;
  const send = () => run(async () => { await api.post(`${base}/messages`, viewer === "admin" ? { body, internal } : { body }); setBody(""); await load(); });
  const who: Record<string, string> = { client: l("Client", "Guest"), owner: l("Établissement", "Property"), admin: "NOHIVO", system: "NOHIVO" };
  const prio = PRIORITY[r.priority] ?? PRIORITY.normal;
  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <b>{r.number}</b>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${prio.tone}`}>{tx(lang, prio.t)}</span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold">{tx(lang, REPORT_STATUS[r.status] ?? REPORT_STATUS.open)}</span>
          {r.source === "followup" && <span className="text-xs text-slate-500">{l("depuis le suivi du séjour", "from the stay follow-up")}</span>}
        </div>
        <p className="text-sm"><b>{tx(lang, CATEGORIES[r.category] ?? CATEGORIES.other)}</b> · {r.establishmentName}{r.bookingReference ? ` · ${r.bookingReference}` : ""}</p>
        {r.clientName && viewer !== "client" && <p className="text-sm text-slate-600">{r.clientName}{r.clientMemberId ? ` · ${r.clientMemberId}` : ""}</p>}
        {r.rating && <Stars value={r.rating} />}
        {r.quickAnswer && <p className="text-sm">« {tx(lang, QUICK[r.quickAnswer] ?? { fr: r.quickAnswer, en: r.quickAnswer })} »</p>}
        {d.photos.length > 0 && <div className="flex flex-wrap gap-2">{d.photos.map((p) => (
          <a key={p.id} href={`/api/v1${base}/photos/${p.id}`} target="_blank" rel="noreferrer"><img src={`/api/v1${base}/photos/${p.id}`} alt="" className="h-20 w-20 rounded-lg object-cover" /></a>
        ))}</div>}
        {r.resolution && <p className="rounded-xl bg-emerald-50 p-3 text-sm"><b>{l("Décision de NOHIVO", "NOHIVO's decision")} : </b>{r.resolution}</p>}
      </div>
      <ul className="space-y-2">
        {d.messages.map((m) => (
          <li key={m.id} className={`rounded-2xl p-3 text-sm ${m.internal ? "border border-dashed border-amber-300 bg-amber-50" : m.role === viewer ? "ml-8 bg-brand-50" : "mr-8 bg-white border border-slate-200"}`}>
            <p className="mb-1 text-xs font-bold text-slate-500">{who[m.role]}{m.internal ? ` · ${l("note interne", "internal note")}` : ""} · {new Date(m.createdAt).toLocaleString(lang === "en" ? "en-GB" : "fr-FR", { dateStyle: "short", timeStyle: "short" })}</p>
            <p className="whitespace-pre-line">{m.body}</p>
          </li>
        ))}
      </ul>
      {(r.status !== "closed" || viewer === "admin") && (
        <div className="space-y-2">
          <textarea className="input min-h-20" placeholder={viewer === "owner" ? l("Votre réponse au client", "Your reply to the guest") : l("Votre message", "Your message")} value={body} onChange={(e) => setBody(e.target.value)} />
          {viewer === "admin" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />Note interne (non visible par le client ni le propriétaire)</label>}
          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
          <button type="button" className="btn-primary" disabled={busy || body.trim().length < 2} onClick={send}><MessageCircle className="h-4 w-4" aria-hidden="true" />{l("Envoyer", "Send")}</button>
        </div>
      )}
      {viewer === "admin" && <AdminReportActions report={r} reload={load} />}
    </div>
  );
}

function AdminReportActions({ report: r, reload }: { report: Report; reload: () => void }) {
  const { user } = useAuth();
  const [resolution, setResolution] = useState("");
  const { msg, busy, run } = usePlaceAction();
  if (!user?.permissions.includes("place.support")) return null;
  const update = (body: object, ok: string) => run(async () => { await api.post(`/admin/place/support/reports/${r.id}`, body); setResolution(""); reload(); }, ok);
  return (
    <div className="card space-y-3 p-4">
      <h2 className="font-display text-lg font-extrabold">Traitement</h2>
      <div className="flex flex-wrap gap-2">
        {Object.entries(PRIORITY).map(([k, p]) => <button key={k} className={`rounded-full px-3 py-1 text-xs font-bold ${r.priority === k ? p.tone : "border border-slate-300"}`}
          disabled={busy || r.priority === k} onClick={() => update({ priority: k }, "Priorité changée.")}>{p.t.fr}</button>)}
      </div>
      {r.status === "open" && <button className="btn-outline" disabled={busy} onClick={() => update({ status: "in_progress" }, "Pris en charge.")}>Prendre en charge</button>}
      <textarea className="input min-h-20" placeholder="Décision (envoyée au client)" value={resolution} onChange={(e) => setResolution(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={busy || resolution.length < 3} onClick={() => update({ status: "resolved", resolution }, "Marqué résolu.")}>Résolu</button>
        <button className="btn-outline" disabled={busy || resolution.length < 3} onClick={() => update({ status: "closed", resolution }, "Clos.")}>Clore sans suite</button>
        {r.status !== "open" && <button className="btn-outline" disabled={busy} onClick={() => update({ status: "open" }, "Rouvert.")}>Rouvrir</button>}
      </div>
      {r.bookingId && <p className="text-xs text-slate-500">Remboursement ou annulation : <Link className="font-semibold text-brand-700" to={`/admin/place/reservations?q=${r.bookingReference ?? ""}`}>réservation {r.bookingReference}</Link>. Un signalement urgent ou critique ouvert bloque le versement au propriétaire.</p>}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Client: stay follow-up, report, review                              */
/* ------------------------------------------------------------------ */

const QUESTIONS: Record<string, { q: T; answers: Record<string, T> }> = {
  welcome: { q: { fr: "Comment trouvez-vous votre logement ?", en: "How do you find your room?" }, answers: { great: { fr: "Très bien", en: "Great" }, ok: { fr: "Correct", en: "OK" }, problem: { fr: "J'ai un problème", en: "I have a problem" } } },
  reception: { q: { fr: "Comment avez-vous été accueilli par le personnel ?", en: "How did the staff welcome you?" }, answers: { great: { fr: "Très bien", en: "Very well" }, ok: { fr: "Correctement", en: "Fine" }, bad: { fr: "Mal", en: "Badly" } } },
  room: { q: { fr: "Votre chambre correspond-elle à vos attentes ?", en: "Does your room meet your expectations?" }, answers: { yes: { fr: "Oui", en: "Yes" }, partly: { fr: "En partie", en: "Partly" }, no: { fr: "Non", en: "No" } } },
  safety: { q: { fr: "Vous sentez-vous en sécurité dans votre logement et son environnement ?", en: "Do you feel safe in your room and its surroundings?" },
    answers: { fine: { fr: "Oui, tout va bien", en: "Yes, all is well" }, concerns: { fr: "J'ai quelques inquiétudes", en: "I have some concerns" }, help: { fr: "J'ai besoin d'une assistance", en: "I need help" } } },
  cleanliness: { q: { fr: "Comment évaluez-vous la propreté de votre logement ?", en: "How clean is your room?" },
    answers: { excellent: { fr: "Excellente", en: "Excellent" }, good: { fr: "Bonne", en: "Good" }, average: { fr: "Moyenne", en: "Average" }, poor: { fr: "Insatisfaisante", en: "Poor" } } },
  equipment: { q: { fr: "Tous les équipements annoncés sont-ils disponibles et fonctionnels ?", en: "Are all advertised amenities available and working?" }, answers: { yes: { fr: "Oui", en: "Yes" }, no: { fr: "Non", en: "No" } } },
  overall: { q: { fr: "Votre séjour se déroule-t-il comme prévu ?", en: "Is your stay going as planned?" }, answers: { yes: { fr: "Oui", en: "Yes" }, no: { fr: "Non", en: "No" } } },
  assistance: { q: { fr: "Avez-vous besoin d'une intervention ou d'une assistance particulière ?", en: "Do you need any help or assistance?" }, answers: { no: { fr: "Non, merci", en: "No, thanks" }, yes: { fr: "Oui", en: "Yes" } } },
  discover: { q: { fr: "Souhaitez-vous découvrir les restaurants, activités et services à proximité ?", en: "Would you like to discover nearby restaurants, activities and services?" }, answers: { yes: { fr: "Oui", en: "Yes" }, no: { fr: "Non", en: "No" } } },
  departure: { q: { fr: "Avez-vous besoin d'une assistance pour organiser votre départ ?", en: "Do you need help to organise your departure?" }, answers: { no: { fr: "Non, merci", en: "No, thanks" }, yes: { fr: "Oui", en: "Yes" } } },
};

interface Followup { id: string; step: string; answer: string | null }

function ReviewForm({ bookingId, onDone }: { bookingId: string; onDone: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [rating, setRating] = useState(0);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [comment, setComment] = useState("");
  const { msg, busy, run } = usePlaceAction();
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1">{[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" onClick={() => setRating(n)} aria-label={`${n}/5`}><Star className={`h-8 w-8 ${n <= rating ? "fill-gold-400 text-gold-500" : "text-slate-300"}`} aria-hidden="true" /></button>
      ))}</div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
        {Object.entries(SCORE_KEYS).filter(([k]) => k !== "overall").map(([k, t]) => (
          <label key={k} className="flex items-center justify-between gap-2"><span className="text-slate-600">{tx(lang, t)}</span>
            <select className="rounded border border-slate-300 bg-white px-1 py-0.5" value={scores[k] ?? ""} onChange={(e) => setScores({ ...scores, [k]: Number(e.target.value) })}>
              <option value="">–</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
            </select></label>
        ))}
      </div>
      <textarea className="input min-h-20" placeholder={l("Votre avis (public)", "Your review (public)")} value={comment} onChange={(e) => setComment(e.target.value)} />
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <button type="button" className="btn-primary" disabled={busy || !rating}
        onClick={() => run(async () => { await api.post("/me/place/support/reviews", { bookingId, rating, scores: Object.fromEntries(Object.entries(scores).filter(([, v]) => v)), comment: comment || null }); onDone(); })}>
        {l("Publier mon avis", "Post my review")}</button>
    </div>
  );
}

export function StaySupport({ booking: b, reload }: { booking: PlaceBooking; reload: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [followups, setFollowups] = useState<Followup[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [prefs, setPrefs] = useState<string>("all");
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState("");
  const { msg, run } = usePlaceAction();
  const load = () => {
    api.get<{ followups: Followup[] }>(`/me/place/support/followups?bookingId=${b.id}`).then((r) => setFollowups(r.followups)).catch(() => undefined);
    api.get<{ reports: Report[] }>(`/me/place/support/reports?bookingId=${b.id}`).then((r) => setReports(r.reports)).catch(() => undefined);
  };
  useEffect(() => { load(); api.get<{ followups: string }>("/me/place/support/preferences").then((r) => setPrefs(r.followups)).catch(() => undefined); }, [b.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const answer = (f: Followup, a: string) => run(async () => {
    const r = await api.post<{ report: { number: string } | null }>(`/me/place/support/followups/${f.id}`, { answer: a });
    load();
    if (r.report) setNote(l(`NOHIVO a ouvert le dossier ${r.report.number} et vous répond rapidement.`, `NOHIVO opened case ${r.report.number} and will answer you soon.`));
    else if (f.step === "discover" && a === "yes") setNote("discover");
    else setNote(l("Merci pour votre réponse.", "Thank you for your answer."));
  });
  const pending = followups.filter((f) => !f.answer && QUESTIONS[f.step]);
  const reviewDue = !b.reviewed && ["in_stay", "departing", "finished"].includes(b.state) && b.status !== "no_show";
  const canReport = !["cancelled"].includes(b.status);
  return (
    <div className="space-y-4">
      {pending.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-gold-300 bg-gold-50 p-4">
          {pending.map((f) => (
            <div key={f.id} className="space-y-2">
              <p className="text-sm font-semibold">{tx(lang, QUESTIONS[f.step].q)}</p>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(QUESTIONS[f.step].answers).map(([k, t]) => (
                  <button key={k} type="button" className="rounded-full border border-brand-700 bg-white px-3 py-1.5 text-xs font-bold text-brand-800" onClick={() => answer(f, k)}>{tx(lang, t)}</button>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
      {note && (note === "discover"
        ? <Alert kind="success">{l("Autour de vous : ", "Around you: ")}<Link className="font-semibold underline" to="/restaurants">RESTAURANTS</Link> · <Link className="font-semibold underline" to="/go">RIDE</Link> · <Link className="font-semibold underline" to="/services">{l("tous les services", "all services")}</Link></Alert>
        : <Alert kind="success">{note}</Alert>)}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {reviewDue && (
        <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-display text-lg font-extrabold">{l("Votre avis", "Your review")}</h2>
          <ReviewForm bookingId={b.id} onDone={() => { reload(); load(); }} />
        </section>
      )}
      {reports.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-display text-lg font-extrabold">{l("Mes signalements", "My reports")}</h2>
          {reports.map((r) => (
            <Link key={r.id} to={`/hebergement/signalements/${r.id}`} className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-sm">
              <span><b>{r.number}</b> · {tx(lang, CATEGORIES[r.category] ?? CATEGORIES.other)}</span>
              <span className="text-xs">{tx(lang, REPORT_STATUS[r.status] ?? REPORT_STATUS.open)}</span>
            </Link>
          ))}
        </section>
      )}
      {canReport && (reporting ? (
        <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-display text-lg font-extrabold">{l("Signaler un problème", "Report a problem")}</h2>
          <ReportForm bookingId={b.id} onDone={() => { setReporting(false); load(); setNote(l("Signalement envoyé à NOHIVO.", "Report sent to NOHIVO.")); }} />
        </section>
      ) : (
        <button type="button" className="btn-outline w-full" onClick={() => setReporting(true)}><AlertTriangle className="h-4 w-4" aria-hidden="true" />{l("Signaler un problème", "Report a problem")}</button>
      ))}
      <label className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-sm">
        <span>{l("Messages de suivi pendant mes séjours", "Follow-up messages during my stays")}</span>
        <select className="rounded-lg border border-slate-300 bg-white px-2 py-1" value={prefs}
          onChange={(e) => { const v = e.target.value; setPrefs(v); run(() => api.put("/me/place/support/preferences", { followups: v })); }}>
          <option value="all">{l("Tous", "All")}</option>
          <option value="essential">{l("Essentiels seulement", "Essential only")}</option>
        </select>
      </label>
    </div>
  );
}

export function StayWithSupport() {
  return <StayPage extra={(b, reload) => <StaySupport booking={b} reload={reload} />} />;
}

export function ClientReportPage() {
  const { id = "" } = useParams();
  const { lang } = useI18n();
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <Link to="/hebergement/sejours" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{lang === "en" ? "My stays" : "Mes séjours"}</Link>
      <ReportThread base={`/me/place/support/reports/${id}`} viewer="client" />
    </div>
  );
}

export function ListingReportPage() {
  const { code = "" } = useParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [done, setDone] = useState(false);
  return (
    <div className="mx-auto max-w-xl space-y-4 p-4">
      <Link to={`/hebergement/${code}`} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{code}</Link>
      <h1 className="font-display text-2xl font-extrabold">{l("Signaler cette annonce", "Report this listing")}</h1>
      {done ? <Alert kind="success">{l("Merci. NOHIVO vérifie cette annonce.", "Thank you. NOHIVO is checking this listing.")}</Alert>
        : <ReportForm establishmentCode={code} onDone={() => setDone(true)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Owner                                                               */
/* ------------------------------------------------------------------ */

interface OwnerReview { id: string; rating: number; comment: string | null; ownerReply: string | null; hidden: boolean; createdAt: string; firstName: string; establishmentName: string; number: string }

export function OwnerReportsPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [params, setParams] = useSearchParams();
  const view = params.get("vue") ?? "reclamations";
  const [reports, setReports] = useState<Report[] | null>(null);
  const [reviews, setReviews] = useState<OwnerReview[] | null>(null);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const { msg, run } = usePlaceAction();
  const load = () => {
    api.get<{ reports: Report[] }>("/me/place/owner/support/reports").then((r) => setReports(r.reports)).catch(() => setReports([]));
    api.get<{ reviews: OwnerReview[] }>("/me/place/owner/support/reviews").then((r) => setReviews(r.reviews)).catch(() => setReviews([]));
  };
  useEffect(load, []);
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-extrabold">{l("Réclamations et avis", "Complaints and reviews")}</h1>
      <div className="flex gap-2">
        {[["reclamations", l("Réclamations", "Complaints")], ["avis", l("Avis", "Reviews")]].map(([k, label]) => (
          <button key={k} type="button" onClick={() => setParams({ vue: k })} className={`h-9 rounded-full border px-4 text-sm font-semibold ${view === k ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}>{label}</button>
        ))}
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {view === "reclamations" && (!reports ? <Spinner /> : reports.length === 0 ? <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">{l("Aucune réclamation.", "No complaints.")}</p> : (
        <div className="space-y-2">{reports.map((r) => (
          <Link key={r.id} to={`/place/reclamations/${r.id}`} className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 text-sm">
            <span><b>{r.number}</b> · {tx(lang, CATEGORIES[r.category] ?? CATEGORIES.other)}<span className="block text-xs text-slate-500">{r.establishmentName} · {new Date(r.createdAt).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR")}</span></span>
            <span className="flex flex-col items-end gap-1"><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${PRIORITY[r.priority]?.tone}`}>{tx(lang, PRIORITY[r.priority]?.t ?? PRIORITY.normal.t)}</span>
              <span className="text-xs">{tx(lang, REPORT_STATUS[r.status] ?? REPORT_STATUS.open)}</span></span>
          </Link>
        ))}</div>
      ))}
      {view === "avis" && (!reviews ? <Spinner /> : reviews.length === 0 ? <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">{l("Pas encore d'avis.", "No reviews yet.")}</p> : (
        <div className="space-y-2">{reviews.map((r) => (
          <div key={r.id} className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-3.5 text-sm">
            <div className="flex items-center gap-2"><b>{r.firstName}</b><Stars value={r.rating} /><span className="text-xs text-slate-500">{r.establishmentName}{r.hidden ? ` · ${l("masqué par NOHIVO", "hidden by NOHIVO")}` : ""}</span></div>
            {r.comment && <p>{r.comment}</p>}
            {r.ownerReply ? <p className="border-l-2 border-gold-300 pl-3 text-slate-600">{r.ownerReply}</p> : (
              <div className="flex gap-2">
                <input className="input" placeholder={l("Répondre publiquement", "Reply publicly")} value={replies[r.id] ?? ""} onChange={(e) => setReplies({ ...replies, [r.id]: e.target.value })} />
                <button className="btn-primary" disabled={(replies[r.id] ?? "").length < 2} onClick={() => run(async () => { await api.post(`/me/place/owner/support/reviews/${r.id}/reply`, { reply: replies[r.id] }); load(); })}>{l("Envoyer", "Send")}</button>
              </div>
            )}
          </div>
        ))}</div>
      ))}
    </div>
  );
}

export function OwnerReportPage() {
  const { id = "" } = useParams();
  const { lang } = useI18n();
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to="/place/reclamations" className="text-sm font-semibold text-brand-700">← {lang === "en" ? "Complaints" : "Réclamations"}</Link>
      <ReportThread base={`/me/place/owner/support/reports/${id}`} viewer="owner" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* NOHIVO ADMIN                                                        */
/* ------------------------------------------------------------------ */

interface AdminReview { id: string; rating: number; comment: string | null; ownerReply: string | null; hidden: boolean; hiddenReason: string | null; createdAt: string; clientName: string; establishmentName: string }

export function AdminPlaceReports() {
  const [params, setParams] = useSearchParams();
  const status = params.get("vue") ?? "active";
  const [rows, setRows] = useState<Report[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [reviews, setReviews] = useState<AdminReview[] | null>(null);
  const { msg, run } = usePlaceAction();
  useEffect(() => {
    if (status === "avis") { api.get<{ reviews: AdminReview[] }>("/admin/place/support/reviews").then((r) => setReviews(r.reviews)); return; }
    setRows(null);
    api.get<{ reports: Report[]; counts: Record<string, number> }>(`/admin/place/support/reports${qs({ status })}`).then((r) => { setRows(r.reports); setCounts(r.counts); }).catch(() => setRows([]));
  }, [status]);
  const toggle = (r: AdminReview) => {
    const reason = r.hidden ? undefined : prompt("Raison (insultes, données personnelles…)") ?? "";
    if (!r.hidden && !reason) return;
    run(async () => { await api.post(`/admin/place/support/reviews/${r.id}`, { hidden: !r.hidden, reason }); setReviews((await api.get<{ reviews: AdminReview[] }>("/admin/place/support/reviews")).reviews); });
  };
  return (
    <>
      <PageTitle sub="Plaintes des clients, alertes du suivi des séjours, fausses annonces et avis publics. Les signalements critiques concernent la sécurité des personnes.">NOHIVO PLACE · Signalements</PageTitle>
      {(counts.critical > 0 || counts.urgent > 0) && <Alert>{counts.critical} critique(s) et {counts.urgent} urgent(s) ouverts.</Alert>}
      <div className="my-4 flex flex-wrap gap-2">
        {[["active", "À traiter"], ["resolved", "Résolus"], ["closed", "Clos"], ["all", "Tous"], ["avis", "Avis publics"]].map(([k, label]) => (
          <button key={k} onClick={() => setParams({ vue: k })} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${status === k ? "border-brand-800 bg-brand-800 text-gold-100" : "border-slate-200 bg-white text-slate-700"}`}>{label}</button>
        ))}
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {status === "avis" ? (!reviews ? <Spinner /> : (
        <div className="space-y-2">{reviews.map((r) => (
          <div key={r.id} className={`card space-y-1 p-3 text-sm ${r.hidden ? "opacity-60" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2"><span><b>{r.clientName}</b> · {r.establishmentName} · <Stars value={r.rating} /></span>
              <button className="text-xs font-semibold text-brand-700" onClick={() => toggle(r)}>{r.hidden ? "Remettre en ligne" : "Masquer"}</button></div>
            {r.comment && <p>{r.comment}</p>}
            {r.hidden && <p className="text-xs text-red-700">Masqué : {r.hiddenReason}</p>}
          </div>
        ))}</div>
      )) : !rows ? <Spinner /> : rows.length === 0 ? <p className="card p-8 text-center text-slate-600">Aucun signalement.</p> : (
        <div className="space-y-2">{rows.map((r) => (
          <Link key={r.id} to={`/admin/place/signalements/${r.id}`} className={`card flex flex-wrap items-center justify-between gap-2 p-3 text-sm ${r.priority === "critical" ? "border-red-500" : ""}`}>
            <span><b>{r.number}</b> · {CATEGORIES[r.category]?.fr ?? r.category} · {r.establishmentName}{r.bookingReference ? "" : ""}
              <span className="block text-xs text-slate-500">{r.clientName} · {new Date(r.createdAt).toLocaleString("fr-FR")} · {r.kind === "listing" ? "annonce" : "séjour"}{r.source === "followup" ? " · suivi" : ""} · {r.messages} message(s)</span></span>
            <span className="flex items-center gap-2"><span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${PRIORITY[r.priority]?.tone}`}>{PRIORITY[r.priority]?.t.fr}</span><span className="text-xs">{REPORT_STATUS[r.status]?.fr}</span></span>
          </Link>
        ))}</div>
      )}
    </>
  );
}

export function AdminPlaceReport() {
  const { id = "" } = useParams();
  return (
    <>
      <Link to="/admin/place/signalements" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Signalements</Link>
      <ReportThread base={`/admin/place/support/reports/${id}`} viewer="admin" />
    </>
  );
}
