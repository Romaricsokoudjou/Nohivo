import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ArrowLeft, CalendarDays, Navigation, CheckCircle2, House, MapPin, MessageCircle, Phone, ShieldCheck, Star, Wallet as WalletIcon, Wrench, GraduationCap, Monitor } from "lucide-react";
import { Alert, Field, Spinner, Stars } from "../../components/ui";
import { RideMap } from "../../components/RideMap";
import { PayChoice, payReady, useMomoPay, usePayState, useWalletInfo } from "../../components/PayChoice";
import { api, formatMoney, toMinor } from "../../lib/api";
import { startOfferRing } from "../../lib/calls";
import { useI18n } from "../../lib/i18n";
import { lessonLabel } from "../../lib/lessons";
import { defaultLocalInput, formatDate, formatDateTime, L, localInputToIso, statusColor, statusLabel, useAction } from "../../lib/jobs";

interface Detail {
  role: "client" | "pro";
  currency: string;
  conversationId: string | null;
  /** Writing and calling in NOHIVO: only while the professional has accepted the mission and it is not over (2026-12-21). */
  chatOpen?: boolean;
  team: { id: string; name: string }[];
  request: {
    id: string; title: string; description: string; status: string; location: "at_home" | "at_workshop" | "online"; address: string | null;
    wantsQuote: boolean; preferredDate: string | null; preferredTime: string | null; createdAt: string; trade: string; city: string;
    proSlug: string; proName: string; proPhone: string | null; workshopAddress: string | null; clientName: string; clientPhone: string | null;
    declineReason: string | null; clientLat: number | null; clientLng: number | null; proLat: number | null; proLng: number | null; distanceKm: number | null;
    /** A WORKERS mission (2026-12-22): price fixed when ordered, travel included, paid at the end. */
    dispatch?: boolean; baseMinor?: number | null; travelMinor?: number | null; travelKm?: number | null;
  };
  photos: { id: string }[];
  lesson: null | {
    language: string; format: "online" | "at_student" | "at_teacher"; hours: number; hourlyRateMinor: number; totalMinor: number;
    currency: string; learnerLevel: string; isNative: boolean; level: string; onlineMode: "video" | "audio" | null;
    motivations: string[]; availability: string[];
  };
  quotes: { id: string; amountMinor: number; currency: string; message: string | null; validUntil: string | null; status: string; createdAt: string }[];
  booking: null | {
    id: string; status: string; scheduledAt: string; priceMinor: number | null; currency: string; cancelReason: string | null; assignedMemberId: string | null;
    completedAt: string | null; confirmedAt: string | null; paidMinor: number | null;
    etaMinutes: number | null; onTheWayAt: string | null; arrivedAt: string | null; paymentState: "unpaid" | "held" | "released" | "refunded";
    /** WORKERS « Devis à refaire »: a new price waiting for the client's answer, and the client's tip. */
    proposedPriceMinor?: number | null; proposedNote?: string | null; tipMinor?: number | null;
    history: { from: string | null; to: string; note: string | null; createdAt: string }[];
    review: { id: string; rating: number; comment: string | null; proReply: string | null } | null;
    dispute: { id: string; reason: string; description: string; status: string; resolution: string | null } | null;
    commission: { amountMinor: number; currency: string; status: string } | null;
  };
}

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card space-y-3 p-6">
      <h2 className="font-display font-bold text-lg text-ink">{title}</h2>
      {children}
    </section>
  );
}

export function RequestDetailPage() {
  const { id } = useParams();
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const navigate = useNavigate();
  // In NOHIVO LINGO (the trainers' application) the addresses stay in LINGO.
  const lingo = useLocation().pathname.startsWith("/lingo");
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const action = useAction();

  const load = useCallback(() => {
    api.get<Detail>(`/requests/${id}`).then(setData).catch((e) => setError(errorText(e.code)));
  }, [id, errorText]);
  useEffect(load, [load]);

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (!data) return <Spinner />;

  const { request: r, booking: b, role, currency } = data;
  const money = (v: number | null | undefined, cur = currency) => formatMoney(v ?? null, cur, lang);
  const act = (fn: () => Promise<unknown>, success: string) => action.run(fn, success).then((ok) => ok && load());
  const status = b?.status ?? r.status;
  const requestOpen = ["open", "quoted"].includes(r.status) && !b;

  const openConversation = (call = false) =>
    action.run(async () => {
      const res = await api.post<{ conversation: { id: string } }>("/conversations", { requestId: r.id });
      navigate(`${lingo ? "/lingo" : ""}/messages/${res.conversation.id}${call ? "?appel=audio" : ""}`);
    });

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <Link to={lingo ? "/lingo/cours" : role === "pro" ? "/demandes?vue=pro" : "/demandes"} className="mb-4 inline-flex items-center gap-1 text-sm text-brand-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />{lingo ? l("Cours reçus", "Lessons received") : role === "pro" ? l("Demandes reçues", "Incoming requests") : l("Mes demandes", "My requests")}
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="font-display font-bold text-3xl text-ink">{r.title}</h1>
        <span className={`badge ${statusColor(status)}`}>{statusLabel(status, lang)}</span>
      </div>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="space-y-6">
          <Box title={l("La demande", "The request")}>
            <p className="text-sm text-slate-600">{r.trade} · {l("envoyée le", "sent on")} {formatDate(r.createdAt, lang)}</p>
            <p className="whitespace-pre-line text-sm text-slate-800">{r.description}</p>
            <ul className="space-y-1 text-sm text-slate-700">
              <li className="flex items-center gap-2">
                {r.location === "online" ? <Monitor className="h-4 w-4 text-gold-600" aria-hidden="true" /> : r.location === "at_home" ? <House className="h-4 w-4 text-gold-600" aria-hidden="true" /> : <Wrench className="h-4 w-4 text-gold-600" aria-hidden="true" />}
                {data.lesson ? lessonLabel(data.lesson.onlineMode ?? data.lesson.format, lang) : r.location === "at_home" ? l("À domicile", "At the client's place") : l("À l'atelier", "At the workshop")}
              </li>
              {r.location !== "online" && <li className="flex items-center gap-2"><MapPin className="h-4 w-4 text-gold-600" aria-hidden="true" />
                {r.city}{r.location === "at_home" && r.address ? ` · ${r.address}` : ""}{r.location === "at_workshop" && r.workshopAddress ? ` · ${r.workshopAddress}` : ""}
              </li>}
              {(r.preferredDate || r.preferredTime) && (
                <li className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-gold-600" aria-hidden="true" />
                  {l("Souhaité : ", "Preferred: ")}{r.preferredDate ? formatDate(r.preferredDate, lang) : ""} {r.preferredTime ?? ""}
                </li>
              )}
              {data.lesson && (
                <li className="mt-2 rounded-xl bg-ivory p-3">
                  <p className="flex items-center gap-2 font-medium text-ink"><GraduationCap className="h-4 w-4 text-gold-600" aria-hidden="true" />
                    {l("Cours de", "Lessons:")} {data.lesson.language.toLowerCase()} · {data.lesson.isNative ? l("professeur natif", "native teacher") : `${l("niveau", "level")} ${data.lesson.level}`}
                  </p>
                  <p className="mt-1">{data.lesson.hours} h × {money(data.lesson.hourlyRateMinor, data.lesson.currency)} = <span className="font-semibold text-brand-700">{money(data.lesson.totalMinor, data.lesson.currency)}</span></p>
                  <p className="text-xs text-slate-600">{l("Niveau de l'élève : ", "Learner level: ")}{lessonLabel(data.lesson.learnerLevel, lang)}</p>
                  {data.lesson.motivations.length > 0 && (
                    <p className="text-xs text-slate-600">{l("Motivations : ", "Goals: ")}{data.lesson.motivations.map((m) => lessonLabel(m, lang)).join(", ")}</p>
                  )}
                  {data.lesson.availability.length > 0 && (
                    <p className="text-xs text-slate-600">{l("Disponibilités : ", "Availability: ")}{data.lesson.availability.map((m) => lessonLabel(m, lang)).join(", ")}</p>
                  )}
                  {data.lesson.format === "online" && data.chatOpen && (
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <button type="button" className="btn-primary" onClick={() => openConversation()} disabled={action.busy}>
                        <MessageCircle className="h-4 w-4" aria-hidden="true" />{l("Ouvrir la salle de cours", "Open the classroom")}
                      </button>
                      <span className="text-xs text-slate-600">
                        {data.lesson.onlineMode === "audio"
                          ? l("Le cours se fait en appel audio depuis la messagerie NOHIVO, sans échange de numéro.", "The lesson is an audio call from NOHIVO messages, without exchanging numbers.")
                          : l("Le cours se fait en appel vidéo depuis la messagerie NOHIVO, sans échange de numéro.", "The lesson is a video call from NOHIVO messages, without exchanging numbers.")}
                      </span>
                    </div>
                  )}
                </li>
              )}
              {r.wantsQuote && <li className="text-amber-800">{l("Le client souhaite un devis avant l'intervention.", "The client wants a quote before the job.")}</li>}
            </ul>
            {data.photos.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {data.photos.map((p) => (
                  <a key={p.id} href={`/api/v1/requests/${r.id}/photos/${p.id}`} target="_blank" rel="noreferrer">
                    <img src={`/api/v1/requests/${r.id}/photos/${p.id}`} alt="" className="h-24 w-24 rounded-lg object-cover" loading="lazy" />
                  </a>
                ))}
              </div>
            )}
          </Box>

          {r.declineReason && (
            <Alert>{l(`${r.proName} ne peut pas donner suite. Motif : `, `${r.proName} cannot take this request. Reason: `)}{r.declineReason}</Alert>
          )}

          <PlaceBox data={data} />

          {data.quotes.length > 0 && (
            <Box title={l("Devis", "Quotes")}>
              <ul className="space-y-4">
                {data.quotes.map((q) => (
                  <li key={q.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-lg font-bold text-brand-700">{money(q.amountMinor, q.currency)}</span>
                      <span className={`badge ${q.status === "accepted" ? "bg-brand-50 text-brand-700" : q.status === "sent" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                        {{ sent: l("En attente", "Pending"), accepted: l("Accepté", "Accepted"), declined: l("Refusé", "Declined"), withdrawn: l("Retiré", "Withdrawn") }[q.status] ?? q.status}
                      </span>
                    </div>
                    {q.message && <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{q.message}</p>}
                    {q.validUntil && <p className="mt-1 text-xs text-slate-500">{l("Valable jusqu'au", "Valid until")} {formatDate(q.validUntil, lang)}</p>}
                    {q.status === "sent" && role === "client" && (
                      <AcceptQuote preferredDate={r.preferredDate} busy={action.busy}
                        onAccept={(at) => act(() => api.post(`/quotes/${q.id}/accept`, { scheduledAt: at }), l("Devis accepté : rendez-vous réservé.", "Quote accepted: appointment booked."))}
                        onDecline={() => act(() => api.post(`/quotes/${q.id}/decline`), l("Devis refusé.", "Quote declined."))} />
                    )}
                    {q.status === "sent" && role === "pro" && (
                      <button className="btn-outline mt-3" disabled={action.busy} onClick={() => act(() => api.post(`/quotes/${q.id}/withdraw`), l("Devis retiré.", "Quote withdrawn."))}>
                        {l("Retirer ce devis", "Withdraw this quote")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </Box>
          )}

          {requestOpen && role === "pro" && <ProResponse data={data} busy={action.busy} act={act} />}

          {b && (
            <Box title={l("Rendez-vous", "Appointment")}>
              <p className="flex items-center gap-2 text-sm"><CalendarDays className="h-4 w-4 text-gold-600" aria-hidden="true" />{formatDateTime(b.scheduledAt, lang)}</p>
              {b.priceMinor != null && <p className="text-sm">{l("Prix : ", "Price: ")}<strong>{money(b.priceMinor, b.currency)}</strong>
                {r.dispatch && !!r.travelMinor && <span className="text-slate-500"> · {l("dont déplacement", "travel included")} {money(r.travelMinor, b.currency)}</span>}</p>}
              <PaymentBlock data={data} busy={action.busy} act={act} />
              {b.status === "on_the_way" && b.onTheWayAt && (
                <p className="flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                  <Navigation className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {b.etaMinutes
                    ? l(`En route depuis ${new Date(b.onTheWayAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}, arrivée estimée vers ${new Date(new Date(b.onTheWayAt).getTime() + b.etaMinutes * 60000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.`,
                        `On the way since ${new Date(b.onTheWayAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}, estimated arrival around ${new Date(new Date(b.onTheWayAt).getTime() + b.etaMinutes * 60000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}.`)
                    : l("Le professionnel est en route.", "The professional is on the way.")}
                </p>
              )}
              {b.cancelReason && <p className="text-sm text-slate-600">{l("Motif d'annulation : ", "Cancellation reason: ")}{b.cancelReason}</p>}
              {data.team.length > 0 && ["accepted", "on_the_way", "arrived", "in_progress"].includes(b.status) && (
                <Field label={l("Affecter à un membre de l'équipe", "Assign to a team member")}>
                  <select className="input" disabled={action.busy} value={b.assignedMemberId ?? ""}
                    onChange={(e) => act(() => api.post(`/me/company/bookings/${b.id}/assign`, { memberId: e.target.value || null }), l("Affectation enregistrée.", "Assignment saved."))}>
                    <option value="">{l("Non affectée", "Unassigned")}</option>
                    {data.team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </Field>
              )}
              <BookingActions data={data} busy={action.busy} act={act} />
              <ol className="mt-4 space-y-2 border-l-2 border-brand-100 pl-4 text-xs text-slate-600">
                {b.history.map((h, i) => (
                  <li key={i}>
                    <span className="font-semibold text-slate-800">
                      {h.note?.startsWith("reschedule:") ? l("Rendez-vous déplacé", "Appointment moved") : statusLabel(h.to, lang)}
                    </span>{" "}
                    · {formatDateTime(h.createdAt, lang)}
                    {h.note?.startsWith("eta:") && <span className="block text-slate-500">{l(`Arrivée estimée : ${h.note.slice(4)} min`, `Estimated arrival: ${h.note.slice(4)} min`)}</span>}
                    {h.note && !h.note.startsWith("reschedule:") && !h.note.startsWith("eta:") && <span className="block text-slate-500">{h.note}</span>}
                  </li>
                ))}
              </ol>
            </Box>
          )}

          {b?.dispute && (
            <Box title={l("Réclamation", "Complaint")}>
              <p className="text-sm"><span className={`badge ${b.dispute.status === "resolved" ? "bg-brand-50 text-brand-700" : "bg-red-50 text-red-700"}`}>
                {{ open: l("Ouverte", "Open"), investigating: l("En cours d'examen", "Under review"), resolved: l("Traitée", "Resolved"), rejected: l("Rejetée", "Rejected") }[b.dispute.status]}
              </span></p>
              <p className="whitespace-pre-line text-sm text-slate-700">{b.dispute.description}</p>
              {b.dispute.resolution && <p className="rounded-lg bg-brand-50 p-3 text-sm text-brand-800">{l("Décision de NOHIVO : ", "NOHIVO decision: ")}{b.dispute.resolution}</p>}
            </Box>
          )}

          {b && <ReviewBox data={data} busy={action.busy} act={act} />}
        </div>

        <aside className="space-y-6">
          <section className="card space-y-3 p-6 text-sm">
            <h2 className="font-display font-bold text-lg text-ink">{role === "client" ? l("Professionnel", "Professional") : l("Client", "Client")}</h2>
            {role === "client" ? <Link to={`/p/${r.proSlug}`} className="font-semibold text-brand-700 underline">{r.proName}</Link> : <p className="font-semibold">{r.clientName}</p>}
            {data.lesson ? null : data.chatOpen ? (
              <div className="grid grid-cols-2 gap-2">
                <button className="btn-outline" onClick={() => openConversation()} disabled={action.busy}>
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />{l("Écrire", "Write")}
                </button>
                <button className="btn-primary" onClick={() => openConversation(true)} disabled={action.busy}>
                  <Phone className="h-4 w-4" aria-hidden="true" />{l("Appeler", "Call")}
                </button>
              </div>
            ) : data.conversationId && (
              <button className="btn-outline w-full" onClick={() => openConversation()} disabled={action.busy}>
                <MessageCircle className="h-4 w-4" aria-hidden="true" />{l("Voir la discussion", "See the conversation")}
              </button>
            )}
            {requestOpen && role === "client" && (
              <button className="btn-danger w-full" disabled={action.busy}
                onClick={() => act(() => api.post(`/requests/${r.id}/cancel`), l("Demande annulée.", "Request cancelled."))}>
                {l("Annuler la demande", "Cancel the request")}
              </button>
            )}
          </section>
          {role === "pro" && b?.commission && (
            <section className="card space-y-2 p-6 text-sm">
              <h2 className="font-display font-bold text-lg text-ink">{l("Commission NOHIVO", "NOHIVO commission")}</h2>
              <p><strong>{money(b.commission.amountMinor, b.commission.currency)}</strong> · {b.commission.status === "paid" ? l("réglée", "paid") : b.commission.status === "waived" ? l("offerte", "waived") : l("à régler", "due")}</p>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

type Act = (fn: () => Promise<unknown>, success: string) => Promise<unknown>;

/** Where the job happens: the client's shared position on a map, the distance and a route for the professional. */
function PlaceBox({ data }: { data: Detail }) {
  const { lang } = useI18n();
  const l = L(lang);
  const r = data.request;
  // At the workshop, once the job is accepted: the client sees the way to the Workers' workshop.
  if (r.location === "at_workshop" && data.role === "client" && data.booking && r.proLat != null && r.proLng != null) {
    const shop = { lat: r.proLat, lng: r.proLng };
    return (
      <Box title={l("Lieu de l'intervention", "Job location")}>
        <RideMap center={shop} pickup={r.clientLat != null && r.clientLng != null ? { lat: r.clientLat, lng: r.clientLng } : null} dropoff={shop} className="h-64" />
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-700">
          <span>{r.workshopAddress}</span>
          <a className="btn-outline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${shop.lat},${shop.lng}`}>
            <Navigation className="h-4 w-4" aria-hidden="true" />{l("Itinéraire", "Directions")}
          </a>
        </div>
      </Box>
    );
  }
  if (r.location !== "at_home" || r.clientLat == null || r.clientLng == null) return null;
  const client = { lat: r.clientLat, lng: r.clientLng };
  const pro = data.role === "pro" && r.proLat != null && r.proLng != null ? { lat: r.proLat, lng: r.proLng } : null;
  return (
    <Box title={l("Lieu de l'intervention", "Job location")}>
      <RideMap center={client} pickup={pro} dropoff={client} className="h-64" />
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-700">
        <span>
          {r.address}
          {data.role === "pro" && r.distanceKm != null && ` · ${l(`à ${r.distanceKm} km de votre adresse`, `${r.distanceKm} km from your address`)}`}
        </span>
        {data.role === "pro" && (
          <a className="btn-outline" target="_blank" rel="noreferrer"
            href={`https://www.google.com/maps/dir/?api=1&destination=${client.lat},${client.lng}`}>
            <Navigation className="h-4 w-4" aria-hidden="true" />{l("Itinéraire", "Directions")}
          </a>
        )}
      </div>
    </Box>
  );
}

function AcceptQuote({ preferredDate, busy, onAccept, onDecline }: { preferredDate: string | null; busy: boolean; onAccept: (iso: string) => void; onDecline: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [at, setAt] = useState(defaultLocalInput(preferredDate));
  return (
    <div className="mt-3 flex flex-wrap items-end gap-3">
      <Field label={l("Date et heure du rendez-vous", "Appointment date and time")}>
        <input type="datetime-local" className="input" value={at} onChange={(e) => setAt(e.target.value)} />
      </Field>
      <button className="btn-primary" disabled={busy || !at} onClick={() => onAccept(localInputToIso(at))}>{l("Accepter et réserver", "Accept and book")}</button>
      <button className="btn-outline" disabled={busy} onClick={onDecline}>{l("Refuser", "Decline")}</button>
    </div>
  );
}

function ProResponse({ data, busy, act }: { data: Detail; busy: boolean; act: Act }) {
  const { lang } = useI18n();
  const l = L(lang);
  const r = data.request;
  const [mode, setMode] = useState<"accept" | "quote" | "decline">(r.wantsQuote ? "quote" : "accept");
  const [at, setAt] = useState(defaultLocalInput(r.preferredDate));
  const [price, setPrice] = useState(() =>
    data.lesson ? String(data.lesson.totalMinor / 10 ** (["XAF", "XOF", "GNF", "RWF"].includes(data.currency) ? 0 : 2)) : "");
  const [message, setMessage] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [reason, setReason] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (mode === "accept") {
      act(() => api.post(`/requests/${r.id}/accept`, { scheduledAt: localInputToIso(at), priceMinor: price ? toMinor(Number(price), data.currency) : undefined }),
        l("Demande acceptée : le client est prévenu.", "Request accepted: the client has been notified."));
    } else if (mode === "quote") {
      act(() => api.post(`/requests/${r.id}/quotes`, { amountMinor: toMinor(Number(price), data.currency), message: message || undefined, validUntil: validUntil || undefined }),
        l("Devis envoyé.", "Quote sent."));
    } else {
      act(() => api.post(`/requests/${r.id}/decline`, { reason }), l("Demande refusée : le client reçoit votre motif.", "Request declined: the client receives your reason."));
    }
  };

  const tabs = [
    ["accept", l("Accepter", "Accept")],
    ["quote", l("Envoyer un devis", "Send a quote")],
    ["decline", l("Refuser", "Decline")],
  ] as const;

  return (
    <Box title={l("Votre réponse", "Your answer")}>
      <div className="inline-flex flex-wrap rounded-xl border border-slate-200 p-1 text-sm">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" className={`rounded-lg px-3 py-1.5 ${mode === k ? "bg-brand-700 text-white" : ""}`} onClick={() => setMode(k)}>{label}</button>
        ))}
      </div>
      <form onSubmit={submit} className="space-y-4">
        {mode === "accept" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={l("Date et heure du rendez-vous", "Appointment date and time")}>
              <input type="datetime-local" className="input" value={at} onChange={(e) => setAt(e.target.value)} required />
            </Field>
            <Field label={`${l("Prix convenu (facultatif)", "Agreed price (optional)")} · ${data.currency}`}>
              <input type="number" min="0" step="any" className="input" value={price} onChange={(e) => setPrice(e.target.value)} />
            </Field>
          </div>
        )}
        {mode === "quote" && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={`${l("Montant", "Amount")} · ${data.currency}`}>
                <input type="number" min="1" step="any" className="input" value={price} onChange={(e) => setPrice(e.target.value)} required />
              </Field>
              <Field label={l("Valable jusqu'au (facultatif)", "Valid until (optional)")}>
                <input type="date" className="input" value={validUntil} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setValidUntil(e.target.value)} />
              </Field>
            </div>
            <Field label={l("Détail du devis", "Quote details")}>
              <textarea className="input min-h-24" maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)}
                placeholder={l("Pièces, main-d'œuvre, délai...", "Parts, labour, timing...")} />
            </Field>
          </>
        )}
        {mode === "decline" && (
          <Field label={l("Motif du refus (visible par le client)", "Reason for declining (shown to the client)")}>
            <input className="input" minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} required
              placeholder={l("Ex. Pas disponible à cette date, hors de ma zone...", "e.g. Not available on that date, outside my area...")} />
          </Field>
        )}
        <button className={mode === "decline" ? "btn-danger" : "btn-primary"} disabled={busy}>
          {mode === "accept" ? l("Confirmer le rendez-vous", "Confirm the appointment") : mode === "quote" ? l("Envoyer le devis", "Send the quote") : l("Refuser la demande", "Decline the request")}
        </button>
      </form>
    </Box>
  );
}

function PaymentBlock({ data, busy, act }: { data: Detail; busy: boolean; act: Act }) {
  const { lang } = useI18n();
  const l = L(lang);
  const b = data.booking!;
  const client = data.role === "client";
  const money = (v: number | null) => formatMoney(v, b.currency, lang);
  if (b.paymentState === "held") {
    return (
      <p className="flex items-start gap-2 rounded-xl bg-brand-50 p-3 text-sm text-brand-800">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {client
          ? l(`Payé ${money(b.paidMinor)} avec votre portefeuille. NOHIVO conserve ce montant et ne le verse au professionnel qu'après votre confirmation.`,
              `Paid ${money(b.paidMinor)} with your wallet. NOHIVO holds it and only pays the professional after you confirm.`)
          : l(`Le client a payé ${money(b.paidMinor)}. Le montant sera versé sur votre portefeuille dès qu'il confirmera la fin de l'intervention.`,
              `The client paid ${money(b.paidMinor)}. It will reach your wallet as soon as the client confirms the job is finished.`)}
      </p>
    );
  }
  if (b.paymentState === "released" && b.tipMinor) {
    return <p className="text-sm text-brand-700">{client ? l(`Payé ${money(b.paidMinor)} et ${money(b.tipMinor)} de pourboire.`, `Paid ${money(b.paidMinor)} and a ${money(b.tipMinor)} tip.`) : l(`${money(b.paidMinor)} et ${money(b.tipMinor)} de pourboire versés sur votre portefeuille.`, `${money(b.paidMinor)} and a ${money(b.tipMinor)} tip sent to your wallet.`)} <Link className="underline" to="/portefeuille">{l("Voir le portefeuille", "View wallet")}</Link></p>;
  }
  if (b.paymentState === "released") {
    return <p className="text-sm text-brand-700">{client ? l(`Payé ${money(b.paidMinor)}, versé au professionnel.`, `Paid ${money(b.paidMinor)}, sent to the professional.`) : l(`${money(b.paidMinor)} versés sur votre portefeuille.`, `${money(b.paidMinor)} sent to your wallet.`)} <Link className="underline" to="/portefeuille">{l("Voir le portefeuille", "View wallet")}</Link></p>;
  }
  if (b.paymentState === "refunded") {
    return <p className="text-sm text-slate-600">{l(`${money(b.paidMinor)} remboursés sur le portefeuille du client.`, `${money(b.paidMinor)} refunded to the client's wallet.`)}</p>;
  }
  // A WORKERS mission is paid at the end, once the Workers has finished; paying also confirms the job.
  if (data.request.dispatch) {
    if (client && b.priceMinor && b.status === "completed") return <MissionPay bookingId={b.id} priceMinor={b.priceMinor} currency={b.currency} busy={busy} act={act} />;
    if (b.proposedPriceMinor) return <Requote data={data} busy={busy} act={act} />;
    return null;
  }
  if (client && b.priceMinor && ["accepted", "on_the_way", "arrived", "in_progress", "completed"].includes(b.status)) {
    return <BookingPay bookingId={b.id} amountMinor={b.priceMinor} label={l(`Payer ${money(b.priceMinor)}`, `Pay ${money(b.priceMinor)}`)} busy={busy} act={act} />;
  }
  return null;
}

function BookingActions({ data, busy, act }: { data: Detail; busy: boolean; act: Act }) {
  const { lang } = useI18n();
  const l = L(lang);
  const b = data.booking!;
  const [panel, setPanel] = useState<"" | "complete" | "requote" | "reschedule" | "cancel" | "dispute" | "leave">("");
  const [eta, setEta] = useState("");
  const [price, setPrice] = useState(b.priceMinor != null ? String(b.priceMinor / (["XAF", "XOF", "GNF", "RWF"].includes(b.currency) ? 1 : 100)) : "");
  const [at, setAt] = useState(defaultLocalInput());
  const [text, setText] = useState("");
  const [reason, setReason] = useState("quality");
  const pro = data.role === "pro";
  const travels = data.request.location !== "online";
  const canDispute = ["accepted", "on_the_way", "arrived", "in_progress", "completed", "confirmed"].includes(b.status) && !(b.dispute && ["open", "investigating"].includes(b.dispute.status));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {pro && travels && b.status === "accepted" && (
          <button className="btn-outline" disabled={busy} onClick={() => setPanel("leave")}>
            <Navigation className="h-4 w-4" aria-hidden="true" />{l("Je pars en route", "I'm on my way")}
          </button>
        )}
        {pro && travels && ["accepted", "on_the_way"].includes(b.status) && (
          <button className="btn-outline" disabled={busy} onClick={() => act(() => api.post(`/bookings/${b.id}/arrived`), l("Arrivée signalée au client.", "Arrival sent to the client."))}>
            <MapPin className="h-4 w-4" aria-hidden="true" />{l("Je suis arrivé", "I have arrived")}
          </button>
        )}
        {pro && ["accepted", "on_the_way", "arrived"].includes(b.status) && (
          <button className="btn-primary" disabled={busy} onClick={() => act(() => api.post(`/bookings/${b.id}/start`), l("Intervention commencée.", "Job started."))}>
            {l("Commencer l'intervention", "Start the job")}
          </button>
        )}
        {pro && data.request.dispatch && ["accepted", "on_the_way", "arrived", "in_progress"].includes(b.status) && !b.proposedPriceMinor && (
          <button className="btn-outline" disabled={busy} onClick={() => setPanel("requote")}>{l("Devis à refaire", "Redo the quote")}</button>
        )}
        {pro && ["accepted", "on_the_way", "arrived", "in_progress"].includes(b.status) && (
          <button className="btn-gold" disabled={busy || (data.request.dispatch && !!b.proposedPriceMinor)} onClick={() => (data.request.dispatch
            ? act(() => api.post(`/bookings/${b.id}/complete`, {}), l("Le client a reçu « Payer le Workers ».", "The client got « Pay the Workers »."))
            : setPanel("complete"))}>{data.request.dispatch ? l("Tâche terminée", "Task finished") : l("Marquer comme terminée", "Mark as finished")}</button>
        )}
        {!pro && b.status === "completed" && !data.request.dispatch && (
          <button className="btn-primary" disabled={busy} onClick={() => act(() => api.post(`/bookings/${b.id}/confirm`), l("Merci ! Vous pouvez maintenant laisser un avis.", "Thank you! You can now leave a review."))}>
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />{l("Confirmer que c'est terminé", "Confirm it is finished")}
          </button>
        )}
        {b.status === "accepted" && <button className="btn-outline" disabled={busy} onClick={() => setPanel("reschedule")}>{l("Déplacer", "Reschedule")}</button>}
        {["accepted", "on_the_way", "arrived"].includes(b.status) && <button className="btn-outline" disabled={busy} onClick={() => setPanel("cancel")}>{l("Annuler", "Cancel")}</button>}
        {canDispute && <button className="btn-outline" disabled={busy} onClick={() => setPanel("dispute")}>{l("Signaler un problème", "Report a problem")}</button>}
      </div>

      {panel === "leave" && (
        <form className="flex flex-wrap items-end gap-3 rounded-xl bg-slate-50 p-4" onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/bookings/${b.id}/on-the-way`, { etaMinutes: eta ? Number(eta) : undefined }), l("Le client sait que vous êtes en route.", "The client knows you are on the way.")).then(() => setPanel("")); }}>
          <Field label={l("Temps de trajet estimé, en minutes (facultatif)", "Estimated travel time, in minutes (optional)")}>
            <input type="number" min="1" max="600" className="input" value={eta} onChange={(e) => setEta(e.target.value)} />
          </Field>
          <button className="btn-primary" disabled={busy}>{l("Prévenir le client", "Tell the client")}</button>
        </form>
      )}
      {panel === "requote" && (
        <form className="space-y-3 rounded-xl bg-slate-50 p-4" onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/bookings/${b.id}/requote`, { priceMinor: toMinor(Number(price.replace(",", ".")), b.currency), note: text.trim() || undefined }), l("Nouveau devis envoyé au client.", "New quote sent to the client.")).then(() => setPanel("")); }}>
          <Field label={`${l("Prix arrêté avec le client", "Price agreed with the client")} · ${b.currency === "XAF" || b.currency === "XOF" ? "FCFA" : b.currency}`}>
            <input type="number" min="1" step="any" className="input" value={price} onChange={(e) => setPrice(e.target.value)} required />
          </Field>
          <textarea className="input min-h-16" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder={l("Détail (facultatif)", "Details (optional)")} />
          <button className="btn-primary w-full" disabled={busy}>{l("Valider", "Confirm")}</button>
        </form>
      )}
      {pro && b.proposedPriceMinor && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{l(`Nouveau devis envoyé : ${formatMoney(b.proposedPriceMinor, b.currency, lang)}, en attente du client.`, `New quote sent: ${formatMoney(b.proposedPriceMinor, b.currency, lang)}, waiting for the client.`)}</p>
      )}
      {panel === "complete" && (
        <form className="flex flex-wrap items-end gap-3 rounded-xl bg-slate-50 p-4" onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/bookings/${b.id}/complete`, { priceMinor: toMinor(Number(price), b.currency) }), l("Intervention terminée : le client doit confirmer.", "Job finished: the client must confirm.")).then(() => setPanel("")); }}>
          <Field label={`${l("Prix final", "Final price")} · ${b.currency}`}>
            <input type="number" min="1" step="any" className="input" value={price} onChange={(e) => setPrice(e.target.value)} required readOnly={b.paymentState === "held"} />
          </Field>
          <button className="btn-primary" disabled={busy}>{l("Valider", "Confirm")}</button>
        </form>
      )}
      {panel === "reschedule" && (
        <form className="flex flex-wrap items-end gap-3 rounded-xl bg-slate-50 p-4" onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/bookings/${b.id}/reschedule`, { scheduledAt: localInputToIso(at) }), l("Rendez-vous déplacé.", "Appointment moved.")).then(() => setPanel("")); }}>
          <Field label={l("Nouvelle date", "New date")}>
            <input type="datetime-local" className="input" value={at} onChange={(e) => setAt(e.target.value)} required />
          </Field>
          <button className="btn-primary" disabled={busy}>{l("Déplacer", "Reschedule")}</button>
        </form>
      )}
      {panel === "cancel" && (
        <form className="space-y-3 rounded-xl bg-slate-50 p-4" onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/bookings/${b.id}/cancel`, { reason: text }), l("Rendez-vous annulé.", "Appointment cancelled.")).then(() => setPanel("")); }}>
          <Field label={l("Motif de l'annulation", "Reason for cancelling")}>
            <input className="input" minLength={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} required />
          </Field>
          <button className="btn-danger" disabled={busy}>{l("Annuler le rendez-vous", "Cancel the appointment")}</button>
        </form>
      )}
      {panel === "dispute" && (
        <form className="space-y-3 rounded-xl bg-slate-50 p-4" onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/bookings/${b.id}/dispute`, { reason, description: text }), l("Réclamation envoyée à l'équipe NOHIVO.", "Complaint sent to the NOHIVO team.")).then(() => setPanel("")); }}>
          <Field label={l("Problème", "Problem")}>
            <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="no_show">{l("Absence au rendez-vous", "No-show")}</option>
              <option value="quality">{l("Qualité du travail", "Quality of work")}</option>
              <option value="price">{l("Prix ou paiement", "Price or payment")}</option>
              <option value="damage">{l("Dégâts", "Damage")}</option>
              <option value="behaviour">{l("Comportement", "Behaviour")}</option>
              <option value="other">{l("Autre", "Other")}</option>
            </select>
          </Field>
          <Field label={l("Décrivez ce qui s'est passé", "Describe what happened")}>
            <textarea className="input min-h-24" minLength={10} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} required />
          </Field>
          <button className="btn-danger" disabled={busy}>{l("Envoyer la réclamation", "Send the complaint")}</button>
        </form>
      )}
    </div>
  );
}

function ReviewBox({ data, busy, act }: { data: Detail; busy: boolean; act: Act }) {
  const { lang } = useI18n();
  const l = L(lang);
  const b = data.booking!;
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [reply, setReply] = useState("");

  if (b.review) {
    return (
      <Box title={data.role === "client" ? l("Votre avis", "Your review") : l("Avis du client", "Client review")}>
        <Stars value={b.review.rating} size="h-5 w-5" />
        {b.review.comment && <p className="text-sm text-slate-700">{b.review.comment}</p>}
        {b.review.proReply && <p className="rounded-lg bg-brand-50 p-3 text-sm text-brand-800">{b.review.proReply}</p>}
        {data.role === "pro" && !b.review.proReply && (
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/reviews/${b.review!.id}/reply`, { reply }), l("Réponse publiée.", "Reply published.")); }}>
            <textarea className="input min-h-20" minLength={2} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder={l("Répondre publiquement à cet avis", "Reply publicly to this review")} required />
            <button className="btn-outline" disabled={busy}>{l("Publier la réponse", "Publish the reply")}</button>
          </form>
        )}
      </Box>
    );
  }
  if (data.role !== "client" || b.status !== "confirmed") return null;
  return (
    <Box title={l("Votre avis", "Your review")}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/bookings/${b.id}/review`, { rating, comment: comment || undefined }), l("Merci pour votre avis.", "Thank you for your review.")); }}>
        <div className="flex gap-1" role="radiogroup" aria-label={l("Note", "Rating")}>
          {[1, 2, 3, 4, 5].map((i) => (
            <button key={i} type="button" role="radio" aria-checked={rating === i} aria-label={`${i}/5`} onClick={() => setRating(i)}>
              <Star className={`h-8 w-8 ${i <= rating ? "fill-gold-500 text-gold-500" : "text-slate-300"}`} aria-hidden="true" />
            </button>
          ))}
        </div>
        <textarea className="input min-h-24" maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={l("Racontez votre expérience (facultatif)", "Tell us about your experience (optional)")} />
        <button className="btn-primary" disabled={busy || rating === 0}>{l("Publier mon avis", "Publish my review")}</button>
      </form>
    </Box>
  );
}

/**
 * The client pays the agreed price (Romaric, 2026-12-20): Mobile Money first, or the wallet when it holds enough. Mobile
 * Money arrives on the wallet, then NOHIVO holds the payment until the client confirms the job, as before.
 */
function BookingPay({ bookingId, amountMinor, label, busy, act }: { bookingId: string; amountMinor: number; label: string; busy: boolean; act: Act }) {
  const { lang } = useI18n();
  const l = L(lang);
  const pay = usePayState("momo");
  const { info, reload } = useWalletInfo();
  const momo = useMomoPay();
  const payNow = async () => { await api.post(`/bookings/${bookingId}/pay`); };
  return (
    <div className="space-y-3 rounded-xl border border-gold-300 bg-amber-50 p-3 text-sm">
      {momo.element}
      <PayChoice methods={["momo", "wallet"]} method={pay.method} onMethod={pay.setMethod} momo={pay.momo} onMomo={pay.setMomo} amountMinor={amountMinor} wallet={info} />
      <button className="btn-gold w-full" disabled={busy || momo.waiting || !payReady(pay.method, pay.momo, amountMinor, info)}
        onClick={() => act(async () => { if (pay.method === "momo") await momo.run(amountMinor, pay.momo, payNow); else await payNow(); reload(); }, l("Paiement effectué.", "Payment done."))}>
        <WalletIcon className="h-4 w-4" aria-hidden="true" />{label}
      </button>
    </div>
  );
}

/** « Devis à refaire »: the client accepts or declines the price the Workers entered after talking with them. */
function Requote({ data, busy, act }: { data: Detail; busy: boolean; act: Act }) {
  const { lang } = useI18n();
  const l = L(lang);
  const b = data.booking!;
  if (data.role !== "client" || !b.proposedPriceMinor) return null;
  return (
    <div className="space-y-3 rounded-xl border-2 border-gold-400 bg-gold-50 p-4 text-sm">
      <p className="font-display text-lg font-bold text-brand-900">{l("Nouveau devis", "New quote")} : {formatMoney(b.proposedPriceMinor, b.currency, lang)}</p>
      {b.proposedNote && <p className="whitespace-pre-line text-slate-700">{b.proposedNote}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button className="btn-gold" disabled={busy} onClick={() => act(() => api.post(`/bookings/${b.id}/requote/accept`), l("Nouveau prix accepté.", "New price accepted."))}>{l("Accepter", "Accept")}</button>
        <button className="btn-outline" disabled={busy} onClick={() => act(() => api.post(`/bookings/${b.id}/requote/decline`), l("Nouveau prix refusé.", "New price declined."))}>{l("Refuser", "Decline")}</button>
      </div>
    </div>
  );
}

/**
 * « Payer le Workers » (Romaric, 2026-12-22): once the Workers taps « Tâche terminée » it rings loudly until the client
 * touches it; Mobile Money or wallet (no cash), and an optional tip below, entirely for the Workers.
 */
function MissionPay({ bookingId, priceMinor, currency, busy, act }: { bookingId: string; priceMinor: number; currency: string; busy: boolean; act: Act }) {
  const { lang } = useI18n();
  const l = L(lang);
  const pay = usePayState("momo");
  const { info, reload } = useWalletInfo();
  const momo = useMomoPay();
  const [tip, setTip] = useState("");
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => {
    stop.current = startOfferRing(60);
    return () => stop.current?.();
  }, []);
  const silence = () => { stop.current?.(); stop.current = null; };
  const tipMinor = Math.max(0, toMinor(Number(tip.replace(",", ".")) || 0, currency));
  const total = priceMinor + tipMinor;
  const payNow = async () => { await api.post(`/bookings/${bookingId}/pay`, { tipMinor }); };
  return (
    <div className="space-y-3 rounded-2xl border-2 border-gold-400 bg-amber-50 p-4 text-sm" onClick={silence}>
      {momo.element}
      <p className="font-display text-xl font-extrabold text-brand-900">{l("Payer le Workers", "Pay the Workers")}</p>
      <PayChoice methods={["momo", "wallet"]} method={pay.method} onMethod={pay.setMethod} momo={pay.momo} onMomo={pay.setMomo} amountMinor={total} wallet={info} />
      <label className="block">
        <span className="label">{l("Pourboire (facultatif)", "Tip (optional)")}</span>
        <input className="input" inputMode="decimal" value={tip} onChange={(e) => setTip(e.target.value)} placeholder="0" />
      </label>
      <button className="btn-gold w-full py-3 text-base" disabled={busy || momo.waiting || !payReady(pay.method, pay.momo, total, info)}
        onClick={() => act(async () => { silence(); if (pay.method === "momo") await momo.run(total, pay.momo, payNow); else await payNow(); reload(); }, l("Paiement effectué. Merci !", "Payment done. Thank you!"))}>
        <WalletIcon className="h-4 w-4" aria-hidden="true" />{l(`Payer ${formatMoney(total, currency, lang)}`, `Pay ${formatMoney(total, currency, lang)}`)}
      </button>
    </div>
  );
}
