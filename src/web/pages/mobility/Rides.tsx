import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, BadgeCheck, ChevronRight, KeyRound, LocateFixed, MapPin, MapPinCheck, Navigation, Phone, Star } from "lucide-react";
import { Alert, Field, PageTitle, Spinner, Stars } from "../../components/ui";
import { RideMap } from "../../components/RideMap";
import { api, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { formatDateTime, L, useAction } from "../../lib/jobs";
import { realtime } from "../../lib/realtime";
import { useShareLocation } from "../../lib/rideTracking";
import { REPORT_CATEGORIES, REPORT_URGENCIES, reportLabel, urgencyLabel, type ReportUrgency } from "../../lib/reportCatalog";
import {
  directionsUrl, formatKm, wazeUrl, isActive, rideRoute, rideStatusColor, rideStatusLabel, serviceName, vehicleLabel, type Ride, type RideDetail,
} from "../../lib/mobility";

export function MyRidesPage() {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const [rides, setRides] = useState<Ride[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<{ rides: Ride[] }>("/mobility/rides").then((r) => setRides(r.rides)).catch((e) => setError(errorText(e.code)));
  }, [errorText]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <PageTitle sub={l("Vos livraisons et vos trajets NOHIVO.", "Your NOHIVO DELIVERY deliveries and NOHIVO GO rides.")}>{l("Mes courses", "My rides")}</PageTitle>
      <div className="mb-6 flex flex-wrap gap-2">
        <Link to="/flash" className="btn-primary">{l("Nouvelle livraison", "New delivery")}</Link>
        <Link to="/go" className="btn-outline">{l("Nouveau trajet", "New ride")}</Link>
      </div>
      {error && <Alert>{error}</Alert>}
      {!rides && !error && <Spinner />}
      {rides && rides.length === 0 && <div className="card p-8 text-center text-slate-600">{l("Aucune course pour le moment.", "No rides yet.")}</div>}
      <ul className="space-y-3">
        {rides?.map((r) => (
          <li key={r.id}>
            <Link to={`/courses/${r.id}`} className="card flex items-center gap-4 p-4 hover:border-brand-300">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-brand-800">{serviceName(r.service)}</span>
                  <span className={`badge ${rideStatusColor(r.status)}`}>{rideStatusLabel(r.status, r.service, lang)}</span>
                </div>
                <p className="mt-1 truncate text-sm text-slate-600">{rideRoute(r)}</p>
                <p className="mt-1 text-xs text-slate-500">{formatDateTime(r.scheduledAt ?? r.createdAt, lang)} · {formatMoney(r.priceMinor, r.currencyCode, lang)}</p>
              </div>
              <ChevronRight className="h-5 w-5 text-slate-400" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const STEPS = ["requested", "accepted", "in_progress", "completed"] as const;

export function RideDetailPage() {
  const { id } = useParams();
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const [ride, setRide] = useState<RideDetail | null>(null);
  const [error, setError] = useState("");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [code, setCode] = useState("");
  const [driver, setDriver] = useState<{ lat: number; lng: number; at: string } | null>(null);
  const action = useAction();

  const load = useCallback(() => {
    api.get<{ ride: RideDetail }>(`/mobility/rides/${id}`).then((r) => {
      setRide(r.ride);
      setDriver(r.ride.courierLocation ?? null);
    }).catch((e) => setError(errorText(e.code)));
  }, [id, errorText]);
  useEffect(load, [load]);

  // Live: the ride reloads as soon as it changes, and the driver's marker moves with each position received.
  useEffect(() => realtime.subscribe((e) => {
    if (e.type === "ride.update" && e.rideId === id) load();
    if (e.type === "ride.location" && e.rideId === id) setDriver({ lat: e.lat, lng: e.lng, at: e.at });
  }), [id, load]);

  // The driver's phone shares its position during the mission.
  const onMission = !!ride && ride.role === "courier" && (ride.status === "accepted" || ride.status === "in_progress");
  const sharing = useShareLocation(onMission);

  // Follow the ride while it is under way.
  useEffect(() => {
    const awaitingPayment = ride?.status === "completed" && ride.paymentMethod === "wallet" && ride.paymentState === "held";
    if (!ride || !(isActive(ride.status) || awaitingPayment)) return;
    const t = setInterval(load, awaitingPayment ? 8000 : 15000);
    return () => clearInterval(t);
  }, [ride?.status, ride?.paymentState, load]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (!ride) return <Spinner />;

  const act = (fn: () => Promise<unknown>, ok: string) => action.run(fn, ok).then((done) => done && load());
  const flash = ride.service === "flash";
  const pickup = { lat: ride.pickupLat, lng: ride.pickupLng };
  const dropoff = { lat: ride.dropoffLat, lng: ride.dropoffLng };
  const byHours = ride.billing === "duration";
  // By the hour without a destination: no point B.
  const hasDropoff = !byHours || !!ride.dropoffAddress;
  const isClient = ride.role === "client";
  const stepIndex = STEPS.indexOf(ride.status as (typeof STEPS)[number]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <Link to={isClient ? "/courses" : "/ride"} className="mb-4 inline-flex items-center gap-1 text-sm text-brand-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />{isClient ? l("Mes courses", "My rides") : l("Espace livreur et chauffeur", "Rider and driver space")}
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="font-display text-3xl font-bold text-ink">{serviceName(ride.service)}</h1>
        <span className={`badge ${rideStatusColor(ride.status)}`}>{rideStatusLabel(ride.status, ride.service, lang)}</span>
      </div>

      {ride.status === "accepted" && ride.arrivedAt && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-800">
          <MapPinCheck className="h-6 w-6 shrink-0" aria-hidden="true" />
          <p className="font-semibold">
            {isClient
              ? (flash ? l("Votre livreur est arrivé au point de retrait.", "Your rider is at the pickup point.") : l("Votre chauffeur est arrivé. Il vous attend au point de départ.", "Your driver has arrived and is waiting at the pickup point."))
              : l("Le client a été prévenu de votre arrivée.", "The client was told you have arrived.")}
            <span className="ml-2 text-sm font-normal">{new Date(ride.arrivedAt).toLocaleTimeString(lang === "en" ? "en-GB" : "fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
          </p>
        </div>
      )}
      {ride.status !== "cancelled" && (
        <ol className="mb-6 grid grid-cols-4 gap-2">
          {STEPS.map((s, i) => (
            <li key={s} className={`rounded-lg border-t-4 pt-2 text-xs font-medium ${i <= stepIndex ? "border-brand-700 text-brand-800" : "border-slate-200 text-slate-400"}`}>
              {rideStatusLabel(s, ride.service, lang)}
            </li>
          ))}
        </ol>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-3">
          <RideMap center={pickup} pickup={pickup} dropoff={hasDropoff ? dropoff : null} className="h-80"
            driver={isClient && isActive(ride.status) && driver ? driver : null} me={!isClient ? sharing.position : null} />
          {isClient && isActive(ride.status) && ride.status !== "requested" && (
            <p className="flex items-center gap-2 text-xs text-slate-500">
              <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
              {driver
                ? `${flash ? l("Position du livreur en direct", "Rider's live position") : l("Position du chauffeur en direct", "Driver's live position")} · ${new Date(driver.at).toLocaleTimeString(lang === "en" ? "en-GB" : "fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
                : l("La position apparaîtra dès que le téléphone du partenaire la partagera.", "The position will show as soon as the partner's phone shares it.")}
            </p>
          )}
          {onMission && (sharing.state === "denied" || sharing.state === "unavailable") && (
            <Alert>{l("Autorisez la localisation pour que le client vous suive sur la carte.", "Allow location so the client can follow you on the map.")}</Alert>
          )}
          <div className="card space-y-3 p-5 text-sm">
            <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" /><span><b>A</b> · {ride.pickupAddress}</span></p>
            {ride.dropoffAddress && <p className="flex items-start gap-2"><Navigation className="mt-0.5 h-4 w-4 shrink-0 text-gold-600" aria-hidden="true" /><span><b>B</b> · {ride.dropoffAddress}</span></p>}
            <p className="text-slate-600">
              {byHours ? `${l("À la durée", "By the hour")} · ${ride.hours} h` : formatKm(ride.distanceM, lang)} · {vehicleLabel(ride.vehicleType, lang)} · {ride.cityName}
              {ride.passengers ? ` · ${ride.passengers} ${l("passager(s)", "passenger(s)")}` : ""}
            </p>
            <p className="text-slate-600">{ride.scheduledAt ? `${l("Prévue le", "Scheduled for")} ${formatDateTime(ride.scheduledAt, lang)}` : `${l("Commandée le", "Ordered on")} ${formatDateTime(ride.createdAt, lang)}`}</p>
            {!flash && ride.recipientName && <p><b>{l("Passager", "Passenger")} :</b> {ride.recipientName} · <a className="text-brand-700 underline" href={`tel:${ride.recipientPhone}`}>{ride.recipientPhone}</a></p>}
            {flash && <p><b>{l("Colis", "Parcel")} :</b> {ride.packageDescription}<br /><b>{l("Destinataire", "Recipient")} :</b> {ride.recipientName} · <a className="text-brand-700 underline" href={`tel:${ride.recipientPhone}`}>{ride.recipientPhone}</a></p>}
            {ride.note && <p className="rounded-lg bg-ivory p-3 text-slate-700">{ride.note}</p>}
            {!isClient && isActive(ride.status) && (() => {
              const to = ride.status === "in_progress" && hasDropoff ? dropoff : pickup;
              return (
                <div className="grid grid-cols-2 gap-2">
                  <a className="btn-primary" href={directionsUrl(to)} target="_blank" rel="noopener noreferrer">
                    <Navigation className="h-4 w-4" aria-hidden="true" />{ride.status === "in_progress" ? l("Aller à B", "Go to B") : l("Aller au client", "Go to the client")}
                  </a>
                  <a className="btn-outline" href={wazeUrl(to)} target="_blank" rel="noopener noreferrer">Waze</a>
                  <p className="col-span-2 text-xs text-slate-500">GPS : {to.lat.toFixed(5)}, {to.lng.toFixed(5)}</p>
                </div>
              );
            })()}
          </div>
        </div>

        <div className="space-y-4">
          <section className="card p-5">
            <p className="text-sm text-slate-600">{l("Prix", "Price")}</p>
            <p className="font-display text-3xl font-bold text-brand-800">{formatMoney(ride.priceMinor, ride.currencyCode, lang)}</p>
            {ride.paymentMethod === "wallet" ? (
              <p className="mt-1 text-xs text-slate-500">
                {ride.paymentState === "refunded" ? l("Payé avec le portefeuille, remboursé.", "Paid from the wallet, refunded.")
                  : ride.paymentState === "paid" ? l("Payé avec le portefeuille NOHIVO.", "Paid with the NOHIVO wallet.")
                  : isClient ? l("Réservé sur votre portefeuille. Vous confirmerez le paiement à l'arrivée.", "Reserved on your wallet. You confirm the payment on arrival.")
                  : l("Réservé sur le portefeuille du client. Rien à encaisser.", "Reserved on the client's wallet. Nothing to collect.")}
              </p>
            ) : (
              <p className="mt-1 text-xs text-slate-500">{isClient ? (flash ? l("À payer au livreur.", "Paid to the rider.") : l("À payer au chauffeur.", "Paid to the driver.")) : l("À encaisser auprès du client.", "To collect from the client.")}</p>
            )}
            {!isClient && ride.feeMinor != null && ride.feeMinor > 0 && (
              <p className="mt-2 text-xs text-slate-600">{l("Part NOHIVO", "NOHIVO share")} : {formatMoney(ride.feeMinor, ride.currencyCode, lang)}</p>
            )}
          </section>

          {isClient && flash && ride.deliveryCode && isActive(ride.status) && (
            <section className="card border-gold-300 bg-gold-50 p-5">
              <p className="flex items-center gap-2 text-sm font-semibold text-gold-700"><KeyRound className="h-4 w-4" aria-hidden="true" />{l("Code de remise", "Hand-over code")}</p>
              <p className="mt-1 font-display text-4xl font-bold tracking-[0.3em] text-brand-900">{ride.deliveryCode}</p>
              <p className="mt-2 text-xs text-slate-600">{l("Transmettez ce code au destinataire. Le livreur le lui demandera à la remise du colis.", "Give this code to the recipient. The rider will ask for it when handing over the parcel.")}</p>
            </section>
          )}

          {isClient && ride.courier && (
            <section className="card p-5">
              <p className="text-sm text-slate-600">{flash ? l("Votre livreur", "Your rider") : l("Votre chauffeur", "Your driver")}</p>
              <p className="mt-1 flex items-center gap-2 text-lg font-semibold text-ink">
                {ride.courier.firstName} {ride.courier.lastName}
                {ride.courier.verified && <BadgeCheck className="h-5 w-5 text-brand-700" aria-label={l("Vérifié", "Verified")} />}
              </p>
              <p className="text-sm text-slate-700">{vehicleLabel(ride.courier.vehicleType, lang)} · {ride.courier.vehicleLabel} · <b>{ride.courier.plate}</b></p>
              {ride.courier.ratingCount > 0 && <p className="mt-1 inline-flex items-center gap-1 text-sm"><Star className="h-4 w-4 fill-gold-500 text-gold-500" aria-hidden="true" />{ride.courier.ratingAvg.toFixed(1)} ({ride.courier.ratingCount})</p>}
              {ride.courier.phone && isActive(ride.status) && (
                <a href={`tel:${ride.courier.phone}`} className="btn-primary mt-3 w-full"><Phone className="h-4 w-4" aria-hidden="true" />{l("Appeler", "Call")}</a>
              )}
            </section>
          )}

          {!isClient && ride.client && (
            <section className="card p-5">
              <p className="text-sm text-slate-600">{l("Client", "Client")}</p>
              <p className="mt-1 text-lg font-semibold text-ink">{ride.client.firstName} {ride.client.lastName}</p>
              {ride.client.phone && isActive(ride.status) && <a href={`tel:${ride.client.phone}`} className="btn-outline mt-3 w-full"><Phone className="h-4 w-4" aria-hidden="true" />{l("Appeler le client", "Call the client")}</a>}
            </section>
          )}

          {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}

          <PaymentBox ride={ride} busy={action.busy} act={act} />

          {/* Rider or driver actions */}
          {!isClient && ride.status === "accepted" && (
            <section className="card space-y-2 p-5">
              {!ride.arrivedAt && (
                <button className="btn-primary w-full" disabled={action.busy}
                  onClick={() => act(() => api.post(`/mobility/rides/${ride.id}/arrived`), l("Le client est prévenu.", "The client has been told."))}>
                  <MapPinCheck className="h-4 w-4" aria-hidden="true" />{flash ? l("Je suis arrivé au point de retrait", "I am at the pickup point") : l("Je suis arrivé", "I have arrived")}
                </button>
              )}
              <button className={ride.arrivedAt ? "btn-primary w-full" : "btn-outline w-full"} disabled={action.busy} onClick={() => act(() => api.post(`/mobility/rides/${ride.id}/start`), flash ? l("Colis récupéré.", "Parcel picked up.") : l("Course démarrée.", "Ride started."))}>
                {flash ? l("J'ai récupéré le colis", "I picked up the parcel") : l("Le client est à bord", "The client is on board")}
              </button>
              <button className="btn-outline w-full" disabled={action.busy} onClick={() => act(() => api.post(`/mobility/rides/${ride.id}/cancel`, {}), l("Course rendue.", "Ride handed back."))}>
                {l("Je ne peux plus y aller", "I can no longer go")}
              </button>
            </section>
          )}
          {!isClient && ride.status === "in_progress" && (
            <section className="card space-y-3 p-5">
              {flash && (
                <Field label={l("Code donné par le destinataire", "Code from the recipient")}>
                  <input className="input text-center text-2xl tracking-[0.3em]" inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
                </Field>
              )}
              <button className="btn-primary w-full" disabled={action.busy || (flash && code.length !== 4)}
                onClick={() => act(() => api.post(`/mobility/rides/${ride.id}/complete`, { code: flash ? code : undefined }), flash ? l("Livraison terminée.", "Delivery completed.") : l("Course terminée.", "Ride completed."))}>
                {flash ? l("Colis remis", "Parcel delivered") : l("Arrivé à destination", "Arrived at destination")}
              </button>
            </section>
          )}

          {/* Client actions */}
          {isClient && (ride.status === "requested" || ride.status === "accepted") && (
            <button className="btn-outline w-full" disabled={action.busy}
              onClick={() => { if (window.confirm(l("Annuler cette course ?", "Cancel this ride?"))) act(() => api.post(`/mobility/rides/${ride.id}/cancel`, {}), l("Course annulée.", "Ride cancelled.")); }}>
              {l("Annuler la course", "Cancel the ride")}
            </button>
          )}
          {isClient && ride.status === "completed" && ride.rating == null && (
            <section className="card space-y-3 p-5">
              <h2 className="font-display text-lg font-bold">{flash ? l("Notez votre livreur", "Rate your rider") : l("Notez votre chauffeur", "Rate your driver")}</h2>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" onClick={() => setRating(n)} aria-label={`${n}/5`}>
                    <Star className={`h-8 w-8 ${n <= rating ? "fill-gold-500 text-gold-500" : "text-slate-300"}`} aria-hidden="true" />
                  </button>
                ))}
              </div>
              <textarea className="input" rows={2} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={l("Un commentaire (facultatif)", "A comment (optional)")} />
              <button className="btn-primary w-full" disabled={action.busy} onClick={() => act(() => api.post(`/mobility/rides/${ride.id}/rate`, { rating, comment: comment || undefined }), l("Merci pour votre avis.", "Thank you for your feedback."))}>
                {l("Envoyer", "Send")}
              </button>
            </section>
          )}
          {ride.rating != null && (
            <section className="card p-5 text-sm">
              <Stars value={ride.rating} />
              {ride.ratingComment && <p className="mt-2 text-slate-700">{ride.ratingComment}</p>}
            </section>
          )}
          {isClient && <ReviewsAndComplaint ride={ride} busy={action.busy} act={act} />}
          {ride.status === "cancelled" && ride.cancelReason && <Alert kind="info">{ride.cancelReason}</Alert>}
          <DisputeBox ride={ride} busy={action.busy} act={act} />
        </div>
      </div>
    </div>
  );
}

/** Payment of a completed wallet ride: the client confirms, the professional can ask again; either side can report a problem. */
function PaymentBox({ ride, busy, act }: { ride: RideDetail; busy: boolean; act: (fn: () => Promise<unknown>, ok: string) => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const isClient = ride.role === "client";
  const money = (v: number) => formatMoney(v, ride.currencyCode, lang);
  const awaiting = ride.paymentMethod === "wallet" && ride.paymentState === "held" && ride.status === "completed";
  if (ride.settlement) {
    return (
      <section className="card border-emerald-300 bg-emerald-50 p-5 text-sm">
        <p className="font-semibold text-emerald-800">{l("Paiement confirmé", "Payment confirmed")} · {ride.settlement.reference}</p>
        {isClient && ride.settlement.bonusMinor != null && ride.settlement.bonusMinor > 0 && (
          <p className="mt-1 text-emerald-800">+{money(ride.settlement.bonusMinor)} {l("de bonus", "bonus")}</p>
        )}
        {!isClient && ride.settlement.earningMinor != null && <p className="mt-1 text-emerald-800">+{money(ride.settlement.earningMinor)}</p>}
      </section>
    );
  }
  if (!awaiting) return null;
  if (isClient) {
    return (
      <section className="card space-y-3 border-gold-300 bg-gold-50 p-5">
        <p className="text-sm font-semibold text-ink">{l("Confirmez le paiement", "Confirm the payment")}</p>
        <p className="font-display text-3xl font-bold text-brand-800">{money(ride.priceMinor)}</p>
        <button className="btn-primary w-full" disabled={busy} onClick={() => act(() => api.post(`/mobility/rides/${ride.id}/confirm-payment`), l("Paiement confirmé. Merci !", "Payment confirmed. Thank you!"))}>
          {l("Confirmer le paiement", "Confirm the payment")}
        </button>
        {!ride.paymentDeclinedAt && (
          <button className="btn-outline w-full" disabled={busy} onClick={() => act(() => api.post(`/mobility/rides/${ride.id}/decline-payment`, {}), l("Le paiement reste en attente.", "The payment stays pending."))}>
            {l("Pas maintenant", "Not now")}
          </button>
        )}
      </section>
    );
  }
  return (
    <section className="card space-y-3 p-5 text-sm">
      <p className="font-semibold text-ink">{ride.paymentDeclinedAt ? l("Le client n'a pas confirmé le paiement.", "The client did not confirm the payment.") : l("En attente de la confirmation du client.", "Waiting for the client's confirmation.")}</p>
      <button className="btn-primary w-full" disabled={busy} onClick={() => act(() => api.post(`/mobility/rides/${ride.id}/request-payment`), l("Paiement redemandé au client.", "Payment requested again."))}>
        {l("Redemander le paiement", "Request the payment again")}
      </button>
    </section>
  );
}

/** Report a payment problem to NOHIVO, with up to 3 photos or receipts. */
function DisputeBox({ ride, busy, act }: { ride: RideDetail; busy: boolean; act: (fn: () => Promise<unknown>, ok: string) => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [files, setFiles] = useState<FileList | null>(null);
  if (ride.status !== "completed") return null;
  if (ride.dispute?.status === "open") {
    return <Alert kind="info">{l("Litige en cours d'examen", "Dispute under review")} · {ride.dispute.reference}</Alert>;
  }
  if (!open) {
    return <button className="w-full text-center text-sm text-slate-500 underline" onClick={() => setOpen(true)}>{l("Signaler un problème de paiement", "Report a payment problem")}</button>;
  }
  const send = () => {
    const fd = new FormData();
    fd.append("reason", reason.trim());
    if (files) Array.from(files).slice(0, 3).forEach((f) => fd.append("files", f));
    act(() => api.post(`/mobility/rides/${ride.id}/disputes`, fd), l("Signalement envoyé à NOHIVO.", "Report sent to NOHIVO."));
  };
  return (
    <section className="card space-y-3 p-5">
      <textarea className="input" rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)}
        placeholder={l("Que s'est-il passé ?", "What happened?")} />
      <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple onChange={(e) => setFiles(e.target.files)} className="text-sm" />
      <button className="btn-primary w-full" disabled={busy || reason.trim().length < 5} onClick={send}>{l("Envoyer", "Send")}</button>
    </section>
  );
}

export function complaintReasonLabel(r: string, lang: string) {
  const l = L(lang);
  return ({
    behaviour: l("Mauvais comportement", "Bad behaviour"), fraud: l("Arnaque ou tentative de fraude", "Scam or fraud attempt"),
    price: l("Non-respect du prix", "Price not respected"), driving: l("Mauvaise conduite", "Dangerous driving"),
    harassment: l("Harcèlement", "Harassment"), safety: l("Problème de sécurité", "Safety issue"),
    refusal: l("Refus injustifié de prestation", "Unjustified refusal"), other: l("Autre problème", "Other problem"),
  } as Record<string, string>)[r] ?? r;
}
export function complaintStatusLabel(s: string, lang: string) {
  const l = L(lang);
  return ({ received: l("Reçue", "Received"), in_review: l("En cours d'examen", "Under review"), resolved: l("Traitée", "Resolved"), unfounded: l("Non fondée", "Unfounded") } as Record<string, string>)[s] ?? s;
}

/** Previous reviews of the driver, then the NOHIVO RIDE report form. */
function ReviewsAndComplaint({ ride, busy, act }: { ride: RideDetail; busy: boolean; act: (fn: () => Promise<unknown>, ok: string) => Promise<unknown> }) {
  const { lang } = useI18n();
  const l = L(lang);
  const pick = (v: { fr: string; en: string }) => (lang === "en" ? v.en : v.fr);
  const [reviews, setReviews] = useState<{ rating: number; comment: string | null; completedAt: string; author: string }[] | null>(null);
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState(REPORT_CATEGORIES[0].key);
  const [motif, setMotif] = useState(REPORT_CATEGORIES[0].motifs[0].key);
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<FileList | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [urgency, setUrgency] = useState<ReportUrgency>("normal");
  const [anonymous, setAnonymous] = useState(false);
  const [contact, setContact] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  if (!ride.courier || !(ride.status === "completed" || ride.status === "cancelled" || ride.status === "in_progress")) return null;
  const cat = REPORT_CATEGORIES.find((c) => c.key === category) ?? REPORT_CATEGORIES[0];
  const send = async () => {
    const fd = new FormData();
    fd.append("category", category);
    fd.append("motif", motif);
    fd.append("urgency", urgency);
    fd.append("anonymous", String(anonymous));
    fd.append("contact", String(contact));
    fd.append("description", description.trim());
    if (photos) Array.from(photos).slice(0, 3).forEach((f) => fd.append("files", f));
    if (video) fd.append("files", video);
    let ref = "";
    await act(async () => { const r = await api.post<{ complaint: { reference: string } }>(`/mobility/rides/${ride.id}/complaints`, fd); ref = r.complaint.reference; },
      l("Signalement envoyé à NOHIVO.", "Report sent to NOHIVO."));
    if (ref) { setSent(ref); setOpen(false); }
  };
  const urgencyTone: Record<ReportUrgency, string> = { normal: "border-slate-300", important: "border-amber-500", urgent: "border-red-600" };
  return (
    <section className="space-y-3">
      {reviews === null ? (
        <button className="w-full text-center text-sm text-brand-700 underline"
          onClick={() => api.get<{ reviews: { rating: number; comment: string | null; completedAt: string; author: string }[] }>(`/mobility/rides/${ride.id}/reviews`).then((r) => setReviews(r.reviews))}>
          {l("Voir les avis précédents", "See previous reviews")}
        </button>
      ) : (
        <div className="card divide-y divide-slate-100 p-4 text-sm">
          {reviews.length === 0 && <p className="text-slate-500">{l("Aucun avis pour le moment.", "No reviews yet.")}</p>}
          {reviews.map((r, i) => (
            <div key={i} className="py-2"><Stars value={r.rating} /><p className="text-xs text-slate-500">{r.author} · {formatDateTime(r.completedAt, lang)}</p>{r.comment && <p className="mt-1">{r.comment}</p>}</div>
          ))}
        </div>
      )}
      {sent ? <Alert kind="success">{l("Signalement envoyé", "Report sent")} · {sent}. <Link className="underline" to="/mes-plaintes">{l("Suivre", "Follow")}</Link></Alert>
        : !open ? (
          <button className="w-full rounded-xl border-2 border-red-600 px-4 py-3 text-sm font-bold uppercase tracking-wide text-red-700" onClick={() => setOpen(true)}>
            {l("Signaler un problème", "Report a problem")}
          </button>
        ) : (
          <div className="card space-y-3 border-red-200 p-5">
            <Field label={l("Catégorie", "Category")}>
              <select className="input" value={category} onChange={(e) => {
                const next = REPORT_CATEGORIES.find((c) => c.key === e.target.value) ?? REPORT_CATEGORIES[0];
                setCategory(next.key); setMotif(next.motifs[0].key);
              }}>
                {REPORT_CATEGORIES.map((c, i) => <option key={c.key} value={c.key}>{i + 1}. {pick(c)}</option>)}
              </select>
            </Field>
            <Field label={l("Motif", "Reason")}>
              <select className="input" value={motif} onChange={(e) => setMotif(e.target.value)}>
                {cat.motifs.map((m) => <option key={m.key} value={m.key}>{pick(m)}</option>)}
              </select>
            </Field>
            <fieldset>
              <legend className="label">{l("Niveau d'urgence", "Urgency")}</legend>
              <div className="grid grid-cols-3 gap-2">
                {REPORT_URGENCIES.map((u) => (
                  <button key={u} type="button" onClick={() => setUrgency(u)}
                    className={`rounded-xl border-2 px-2 py-2 text-sm font-semibold ${urgency === u ? `${urgencyTone[u]} bg-ivory` : "border-transparent bg-slate-50 text-slate-600"}`}>
                    {urgencyLabel(u, lang)}
                  </button>
                ))}
              </div>
            </fieldset>
            <Field label={l("Commentaire (facultatif)", "Comment (optional)")}>
              <textarea className="input" rows={3} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <Field label={l("Photos (3 au plus)", "Photos (up to 3)")}>
              <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple className="text-sm" onChange={(e) => setPhotos(e.target.files)} />
            </Field>
            <Field label={l("Vidéo (15 Mo au plus)", "Video (up to 15 MB)")}>
              <input type="file" accept="video/mp4,video/quicktime,video/webm,video/3gpp" className="text-sm" onChange={(e) => setVideo(e.target.files?.[0] ?? null)} />
            </Field>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
              {l("Rester anonyme pour le chauffeur (NOHIVO connaît mon identité)", "Stay anonymous to the driver (NOHIVO knows who I am)")}</label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={contact} onChange={(e) => setContact(e.target.checked)} />
              {l("Je veux être contacté par le support", "I want the support team to contact me")}</label>
            <button className="btn-primary w-full" disabled={busy || (video !== null && video.size > 15 * 1024 * 1024)} onClick={send}>{l("Envoyer à NOHIVO", "Send to NOHIVO")}</button>
          </div>
        )}
    </section>
  );
}

/** "Mes plaintes": reference, status and NOHIVO's reply for each complaint sent. */
export function MyComplaintsPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const [rows, setRows] = useState<{ id: string; reference: string; reason: string; category: string | null; motif: string | null; status: string; response: string | null; createdAt: string; rideId: string; proName: string }[] | null>(null);
  useEffect(() => { api.get<{ complaints: NonNullable<typeof rows> }>("/mobility/complaints").then((r) => setRows(r.complaints)); }, []);
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <PageTitle>{l("Mes plaintes", "My complaints")}</PageTitle>
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="text-slate-500">{l("Aucune plainte.", "No complaints.")}</p> : (
        <ul className="space-y-3">
          {rows.map((p) => (
            <li key={p.id} className="card p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b>{p.reference}</b>
                <span className="badge bg-slate-100 text-slate-700">{complaintStatusLabel(p.status, lang)}</span>
              </div>
              <p className="mt-1 text-slate-600">{(p.category && reportLabel(p.category, p.motif, lang)) || complaintReasonLabel(p.reason, lang)} · {p.proName} · {formatDateTime(p.createdAt, lang)} · <Link className="text-brand-700 underline" to={`/courses/${p.rideId}`}>{l("Course", "Ride")}</Link></p>
              {p.response && <p className="mt-2 rounded-lg bg-ivory p-3">{p.response}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
