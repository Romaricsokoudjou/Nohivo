import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, BadgeCheck, ChevronRight, KeyRound, MapPin, Navigation, Phone, Star } from "lucide-react";
import { Alert, Field, PageTitle, Spinner, Stars } from "../../components/ui";
import { RideMap } from "../../components/RideMap";
import { api, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { formatDateTime, L, useAction } from "../../lib/jobs";
import {
  directionsUrl, formatKm, isActive, rideStatusColor, rideStatusLabel, serviceName, vehicleLabel, type Ride, type RideDetail,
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
      <PageTitle sub={l("Vos livraisons NOHIVO FLASH et vos trajets NOHIVO GO.", "Your NOHIVO FLASH deliveries and NOHIVO GO rides.")}>{l("Mes courses", "My rides")}</PageTitle>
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
                <p className="mt-1 truncate text-sm text-slate-600">{r.pickupAddress} → {r.dropoffAddress}</p>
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
  const action = useAction();

  const load = useCallback(() => {
    api.get<{ ride: RideDetail }>(`/mobility/rides/${id}`).then((r) => setRide(r.ride)).catch((e) => setError(errorText(e.code)));
  }, [id, errorText]);
  useEffect(load, [load]);

  // Follow the ride while it is under way.
  useEffect(() => {
    if (!ride || !isActive(ride.status)) return;
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [ride?.status, load]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (!ride) return <Spinner />;

  const act = (fn: () => Promise<unknown>, ok: string) => action.run(fn, ok).then((done) => done && load());
  const flash = ride.service === "flash";
  const pickup = { lat: ride.pickupLat, lng: ride.pickupLng };
  const dropoff = { lat: ride.dropoffLat, lng: ride.dropoffLng };
  const isClient = ride.role === "client";
  const stepIndex = STEPS.indexOf(ride.status as (typeof STEPS)[number]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <Link to={isClient ? "/courses" : "/partenaire"} className="mb-4 inline-flex items-center gap-1 text-sm text-brand-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />{isClient ? l("Mes courses", "My rides") : l("Espace livreur et chauffeur", "Rider and driver space")}
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="font-display text-3xl font-bold text-ink">{serviceName(ride.service)}</h1>
        <span className={`badge ${rideStatusColor(ride.status)}`}>{rideStatusLabel(ride.status, ride.service, lang)}</span>
      </div>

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
          <RideMap center={pickup} pickup={pickup} dropoff={dropoff} className="h-80" />
          <div className="card space-y-3 p-5 text-sm">
            <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" /><span><b>A</b> · {ride.pickupAddress}</span></p>
            <p className="flex items-start gap-2"><Navigation className="mt-0.5 h-4 w-4 shrink-0 text-gold-600" aria-hidden="true" /><span><b>B</b> · {ride.dropoffAddress}</span></p>
            <p className="text-slate-600">
              {formatKm(ride.distanceM, lang)} · {vehicleLabel(ride.vehicleType, lang)} · {ride.cityName}
              {ride.passengers ? ` · ${ride.passengers} ${l("passager(s)", "passenger(s)")}` : ""}
            </p>
            <p className="text-slate-600">{ride.scheduledAt ? `${l("Prévue le", "Scheduled for")} ${formatDateTime(ride.scheduledAt, lang)}` : `${l("Commandée le", "Ordered on")} ${formatDateTime(ride.createdAt, lang)}`}</p>
            {flash && <p><b>{l("Colis", "Parcel")} :</b> {ride.packageDescription}<br /><b>{l("Destinataire", "Recipient")} :</b> {ride.recipientName} · <a className="text-brand-700 underline" href={`tel:${ride.recipientPhone}`}>{ride.recipientPhone}</a></p>}
            {ride.note && <p className="rounded-lg bg-ivory p-3 text-slate-700">{ride.note}</p>}
            {!isClient && isActive(ride.status) && (
              <a className="btn-outline w-full" href={directionsUrl(ride.status === "in_progress" ? dropoff : pickup)} target="_blank" rel="noopener noreferrer">
                <Navigation className="h-4 w-4" aria-hidden="true" />{ride.status === "in_progress" ? l("Itinéraire vers B", "Directions to B") : l("Itinéraire vers A", "Directions to A")}
              </a>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <section className="card p-5">
            <p className="text-sm text-slate-600">{l("Prix", "Price")}</p>
            <p className="font-display text-3xl font-bold text-brand-800">{formatMoney(ride.priceMinor, ride.currencyCode, lang)}</p>
            {ride.paymentMethod === "wallet" ? (
              <p className="mt-1 text-xs text-slate-500">
                {ride.paymentState === "refunded" ? l("Payé avec le portefeuille, remboursé.", "Paid from the wallet, refunded.")
                  : isClient ? (ride.paymentState === "paid"
                    ? l("Payé avec votre portefeuille. Votre bonus de 5 % est crédité sous 48 h.", "Paid from your wallet. Your 5 % bonus is credited within 48 h.")
                    : l("Payé avec votre portefeuille. NOHIVO le garde jusqu'à la fin de la course ; annulation remboursée.", "Paid from your wallet. NOHIVO holds it until the end; a cancellation is refunded."))
                  : l("Déjà payé par le client : versé sur votre portefeuille à la fin. Rien à encaisser.", "Already paid by the client: credited to your wallet at the end. Nothing to collect.")}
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

          {/* Rider or driver actions */}
          {!isClient && ride.status === "accepted" && (
            <section className="card space-y-2 p-5">
              <button className="btn-primary w-full" disabled={action.busy} onClick={() => act(() => api.post(`/mobility/rides/${ride.id}/start`), flash ? l("Colis récupéré.", "Parcel picked up.") : l("Course démarrée.", "Ride started."))}>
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
          {ride.status === "cancelled" && ride.cancelReason && <Alert kind="info">{ride.cancelReason}</Alert>}
        </div>
      </div>
    </div>
  );
}
