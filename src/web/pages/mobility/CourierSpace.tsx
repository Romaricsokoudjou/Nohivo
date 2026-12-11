import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { BadgeCheck, CalendarClock, CircleDot, FileUp, MapPin, Navigation, Power, Star } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { RideMap } from "../../components/RideMap";
import { api, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { formatDateTime, L, useAction } from "../../lib/jobs";
import { useCities } from "../../lib/ref";
import { clearReferral, ShareCode, storedReferral } from "../../lib/referral";
import { formatKm, rideRoute, rideStatusColor, rideStatusLabel, serviceName, vehicleLabel, type Ride, type Service, type Vehicle } from "../../lib/mobility";
import { localeOf, pick } from "../../lib/lang";

interface Courier {
  id: string; cityId: string; cityName: string; countryCode: string; vehicleType: Vehicle; vehicleLabel: string; plate: string;
  offersFlash: boolean; offersGo: boolean; verificationStatus: "draft" | "pending" | "approved" | "rejected"; available: boolean;
  rejectionReason: string | null; ratingAvg: number; ratingCount: number; activeRideId: string | null;
  documents: { id: string; kind: string; fileName: string; status: string; reviewNote: string | null }[];
  stats: { completed: number; earnedMinor: number; feesDueMinor: number; feesPaidMinor: number; currencyCode: string };
  subscription: Subscription;
}

type Plan = "driver_car" | "driver_moto" | "delivery";

interface Subscription {
  plan: Plan; required: boolean; priceMinor: number | null; currencyCode: string | null; durationDays: number;
  active: boolean; paidUntil: string | null; walletBalanceMinor: number; status: "active" | "inactive"; badge: "green" | "red";
  history: { id: string; plan: Plan; priceMinor: number; currencyCode: string; startsAt: string; endsAt: string; method: string }[];
}

function planLabel(plan: Plan, lang: string) {
  const l = L(lang);
  return { driver_car: l("Chauffeur de voiture", "Car driver"), driver_moto: l("Chauffeur de moto", "Motorbike driver"), delivery: l("Livraison", "Delivery") }[plan];
}

interface Offer {
  id: string; service: Service; vehicleType: Vehicle; pickupAddress: string; dropoffAddress: string; distanceM: number;
  priceMinor: number; feeMinor: number; currencyCode: string; scheduledAt: string | null; passengers: number | null;
  packageDescription: string | null; note: string | null; createdAt: string;
  billing?: "distance" | "duration"; hours?: number | null;
  pickupLat: number; pickupLng: number; dropoffLat: number; dropoffLng: number;
}

const DOC_KINDS = ["identity", "driving_license", "vehicle_registration", "insurance", "other"] as const;

function docLabel(kind: string, lang: string) {
  const l = L(lang);
  return ({
    identity: l("Pièce d'identité", "ID document"),
    driving_license: l("Permis de conduire", "Driving licence"),
    vehicle_registration: l("Carte grise", "Vehicle registration"),
    insurance: l("Assurance du véhicule", "Vehicle insurance"),
    other: l("Autre justificatif", "Other document"),
  } as Record<string, string>)[kind] ?? kind;
}

export function CourierSpacePage() {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const [courier, setCourier] = useState<Courier | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);

  const load = useCallback(() => {
    api.get<{ courier: Courier | null }>("/mobility/courier").then((r) => setCourier(r.courier)).catch((e) => setError(errorText(e.code)));
  }, [errorText]);
  useEffect(load, [load]);

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (courier === undefined) return <Spinner />;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <PageTitle sub={l("Livrez avec NOHIVO LIVRAISON et transportez des passagers avec NOHIVO GO.", "Deliver with NOHIVO DELIVERY and carry passengers with NOHIVO GO.")}>
        {l("Espace livreur et chauffeur", "Rider and driver space")}
      </PageTitle>
      {!courier || editing ? (
        <CourierForm courier={courier} countryCode={courier?.countryCode ?? user?.countryCode ?? "CM"} onSaved={() => { setEditing(false); load(); }} onCancel={courier ? () => setEditing(false) : undefined} />
      ) : (
        <CourierDashboard courier={courier} reload={load} onEdit={() => setEditing(true)} />
      )}
    </div>
  );
}

function CourierForm({ courier, countryCode, onSaved, onCancel }: { courier: Courier | null; countryCode: string; onSaved: () => void; onCancel?: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const cities = useCities(countryCode);
  const { user } = useAuth();
  const action = useAction();
  const [form, setForm] = useState({
    cityId: courier?.cityId ?? user?.cityId ?? "",
    vehicleType: (courier?.vehicleType ?? "moto") as Vehicle,
    vehicleLabel: courier?.vehicleLabel ?? "",
    plate: courier?.plate ?? "",
    offersFlash: courier?.offersFlash ?? true,
    offersGo: courier?.offersGo ?? false,
  });
  // Sign-up through a sponsor's link: the sponsor's driver code is mandatory.
  const viaReferral = !courier && !!storedReferral();
  const [referralCode, setReferralCode] = useState(courier ? "" : storedReferral());
  useEffect(() => {
    if (!form.cityId && cities.length) setForm((f) => ({ ...f, cityId: cities.find((c) => c.slug === "douala")?.id ?? cities[0].id }));
  }, [cities]); // eslint-disable-line react-hooks/exhaustive-deps
  const goAllowed = form.vehicleType === "moto" || form.vehicleType === "car";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await action.run(() => api.put("/mobility/courier", {
      ...form, offersGo: goAllowed && form.offersGo,
      ...(courier ? {} : { referralCode: referralCode.trim() || undefined, viaReferral }),
    }));
    if (ok) {
      if (!courier) clearReferral();
      onSaved();
    }
  };

  return (
    <form onSubmit={submit} className="card max-w-2xl space-y-4 p-6">
      {!courier && (
        <p className="text-slate-700">
          {l("Inscrivez votre véhicule, envoyez vos documents et commencez à recevoir des courses dès que notre équipe a vérifié votre dossier.",
            "Register your vehicle, upload your documents and start receiving rides as soon as our team has checked your file.")}
        </p>
      )}
      {courier?.verificationStatus === "approved" && (
        <Alert kind="info">{l("Un changement de véhicule ou de plaque nécessite une nouvelle vérification.", "Changing the vehicle or plate requires a new check.")}</Alert>
      )}
      <Field label={l("Ville d'activité", "City")}>
        <select className="input" value={form.cityId} onChange={(e) => setForm({ ...form, cityId: e.target.value })} required>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={l("Véhicule", "Vehicle")}>
          <select className="input" value={form.vehicleType} onChange={(e) => setForm({ ...form, vehicleType: e.target.value as Vehicle })}>
            {(["moto", "car", "tricycle", "van"] as const).map((v) => <option key={v} value={v}>{vehicleLabel(v, lang)}</option>)}
          </select>
        </Field>
        <Field label={l("Immatriculation", "Licence plate")}>
          <input className="input uppercase" required minLength={2} maxLength={20} value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value })} />
        </Field>
      </div>
      <Field label={l("Marque, modèle et couleur", "Make, model and colour")}>
        <input className="input" required minLength={2} maxLength={120} value={form.vehicleLabel} onChange={(e) => setForm({ ...form, vehicleLabel: e.target.value })} placeholder={l("Ex. Moto Nanfang rouge", "e.g. Red Nanfang motorbike")} />
      </Field>
      <fieldset className="space-y-2">
        <legend className="label">{l("Services proposés", "Services offered")}</legend>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.offersFlash} onChange={(e) => setForm({ ...form, offersFlash: e.target.checked })} /> {l("NOHIVO LIVRAISON", "NOHIVO DELIVERY")} · {l("colis", "parcel delivery")}</label>
        <label className={`flex items-center gap-2 text-sm ${goAllowed ? "" : "text-slate-400"}`}>
          <input type="checkbox" disabled={!goAllowed} checked={goAllowed && form.offersGo} onChange={(e) => setForm({ ...form, offersGo: e.target.checked })} /> NOHIVO GO · {l("transport de passagers (moto ou voiture)", "passenger transport (motorbike or car)")}
        </label>
      </fieldset>
      {!courier && (
        <Field label={viaReferral ? l("Code de parrainage du chauffeur qui vous a recommandé", "Code of the driver who referred you") : l("Code de parrainage d'un chauffeur (facultatif)", "Referral code of a driver (optional)")}
          hint={l("Le chauffeur qui vous a fait connaître NOHIVO touchera 5 % de vos abonnements.", "The driver who introduced you to NOHIVO earns 5 % of your subscriptions.")}>
          <input className="input uppercase" required={viaReferral} maxLength={20} value={referralCode} onChange={(e) => setReferralCode(e.target.value.toUpperCase())} placeholder="NV..." />
        </Field>
      )}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={action.busy || (!form.offersFlash && !(goAllowed && form.offersGo))}>{courier ? l("Enregistrer", "Save") : l("Créer mon compte partenaire", "Create my partner account")}</button>
        {onCancel && <button type="button" className="btn-outline" onClick={onCancel}>{l("Annuler", "Cancel")}</button>}
      </div>
    </form>
  );
}

function CourierDashboard({ courier, reload, onEdit }: { courier: Courier; reload: () => void; onEdit: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const action = useAction();
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [mapFor, setMapFor] = useState<string | null>(null);
  const [rides, setRides] = useState<Ride[] | null>(null);
  const [kind, setKind] = useState<string>("identity");
  const approved = courier.verificationStatus === "approved";
  const sub = courier.subscription;
  const canWork = !sub.required || sub.active;
  const money = (v: number) => formatMoney(v, courier.stats.currencyCode ?? "XAF", lang);

  const loadOffers = useCallback(() => {
    if (!approved || !courier.available || courier.activeRideId) return setOffers(null);
    api.get<{ offers: Offer[] }>("/mobility/courier/offers").then((r) => setOffers(r.offers)).catch(() => setOffers([]));
  }, [approved, courier.available, courier.activeRideId]);
  useEffect(() => {
    loadOffers();
    const t = setInterval(loadOffers, 15000);
    return () => clearInterval(t);
  }, [loadOffers]);
  useEffect(() => {
    api.get<{ rides: Ride[] }>("/mobility/courier/rides").then((r) => setRides(r.rides)).catch(() => setRides([]));
  }, [courier]);

  const act = (fn: () => Promise<unknown>, ok?: string) => action.run(fn, ok).then((done) => { if (done) reload(); return done; });

  const upload = async (file: File | undefined) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("file", file);
    await act(() => api.post("/mobility/courier/documents", fd), l("Document envoyé.", "Document uploaded."));
  };

  const statusBox = {
    draft: <Alert kind="info">{l("Ajoutez au moins votre pièce d'identité et votre permis de conduire, puis envoyez votre dossier.", "Add at least your ID and driving licence, then submit your file.")}</Alert>,
    pending: <Alert kind="info">{l("Dossier en cours de vérification par notre équipe. Vous recevrez une notification.", "Your file is being checked by our team. You will be notified.")}</Alert>,
    rejected: <Alert>{l("Dossier refusé", "File declined")}{courier.rejectionReason ? ` : ${courier.rejectionReason}` : "."} {l("Corrigez puis renvoyez-le.", "Fix it and submit again.")}</Alert>,
    approved: null,
  }[courier.verificationStatus];

  return (
    <div className="space-y-6">
      <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <p className="flex items-center gap-2 text-lg font-semibold text-ink">
            {vehicleLabel(courier.vehicleType, lang)} · {courier.vehicleLabel} · {courier.plate}
            {approved && <span className="badge bg-brand-50 text-brand-700 ring-1 ring-brand-200"><BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />{l("Vérifié", "Verified")}</span>}
            {approved && <StatusBadge status={sub.status} />}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            <MapPin className="mr-1 inline h-4 w-4" aria-hidden="true" />{courier.cityName} · {[courier.offersFlash && l("NOHIVO LIVRAISON", "NOHIVO DELIVERY"), courier.offersGo && "NOHIVO GO"].filter(Boolean).join(" · ")}
            {courier.ratingCount > 0 && <> · <Star className="inline h-4 w-4 fill-gold-500 text-gold-500" aria-hidden="true" /> {courier.ratingAvg.toFixed(1)} ({courier.ratingCount})</>}
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn-outline" onClick={onEdit}>{l("Modifier", "Edit")}</button>
          {approved && (
            <button className={courier.available ? "btn-gold" : "btn-primary"} disabled={action.busy || (!courier.available && !canWork)}
              onClick={() => act(() => api.post("/mobility/courier/availability", { available: !courier.available }))}>
              <Power className="h-4 w-4" aria-hidden="true" />{courier.available ? l("En ligne · passer hors ligne", "Online · go offline") : l("Passer en ligne", "Go online")}
            </button>
          )}
        </div>
      </section>

      {statusBox}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}

      {sub.required && <SubscriptionCard sub={sub} approved={approved} busy={action.busy}
        onPay={() => act(() => api.post("/mobility/courier/subscription"), l("Abonnement payé. Vous pouvez passer en ligne.", "Subscription paid. You can go online."))} />}

      {approved && <PerformanceCard />}

      {courier.activeRideId && (
        <Link to={`/courses/${courier.activeRideId}`} className="card flex items-center gap-3 border-brand-300 bg-brand-50 p-5 font-semibold text-brand-800">
          <Navigation className="h-5 w-5" aria-hidden="true" />{l("Course en cours : ouvrir", "Ride in progress: open")}
        </Link>
      )}

      {approved && !courier.activeRideId && (
        <section className="card p-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold">
            <CircleDot className={`h-4 w-4 ${courier.available ? "text-brand-600" : "text-slate-400"}`} aria-hidden="true" />
            {l("Courses disponibles", "Available rides")}
          </h2>
          {!courier.available && <p className="mt-2 text-sm text-slate-600">{l("Passez en ligne pour voir les courses autour de vous.", "Go online to see rides around you.")}</p>}
          {courier.available && !offers && <Spinner />}
          {courier.available && offers?.length === 0 && <p className="mt-2 text-sm text-slate-600">{l("Aucune course pour le moment. La liste se met à jour toutes les 15 secondes.", "No rides right now. The list refreshes every 15 seconds.")}</p>}
          <ul className="mt-3 space-y-3">
            {offers?.map((o) => (
              <li key={o.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-brand-800">{serviceName(o.service, lang)} · {o.billing === "duration" ? `${l("À la durée", "By the hour")} ${o.hours} h` : formatKm(o.distanceM, lang)}</span>
                  <span className="font-display text-xl font-bold text-ink">{formatMoney(o.priceMinor, o.currencyCode, lang)}</span>
                </div>
                <p className="mt-1 text-sm text-slate-700"><b>A</b> {o.pickupAddress}{o.dropoffAddress && <> → <b>B</b> {o.dropoffAddress}</>}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {o.scheduledAt ? `${l("Prévue le", "Scheduled")} ${formatDateTime(o.scheduledAt, lang)}` : l("Dès que possible", "As soon as possible")}
                  {o.packageDescription ? ` · ${o.packageDescription}` : ""}{o.passengers ? ` · ${o.passengers} ${l("passager(s)", "passenger(s)")}` : ""}
                  {o.feeMinor > 0 && ` · ${l("part NOHIVO", "NOHIVO share")} ${formatMoney(o.feeMinor, o.currencyCode, lang)}`}
                </p>
                {o.note && <p className="mt-1 text-xs text-slate-600">{o.note}</p>}
                <button type="button" className="mt-2 text-sm font-medium text-brand-700 underline" onClick={() => setMapFor((id) => (id === o.id ? null : o.id))}>
                  {mapFor === o.id ? l("Masquer la carte", "Hide the map") : l("Voir sur la carte", "See on the map")}
                </button>
                {mapFor === o.id && (
                  <RideMap className="mt-2 h-52" center={{ lat: o.pickupLat, lng: o.pickupLng }} pickup={{ lat: o.pickupLat, lng: o.pickupLng }}
                    dropoff={o.dropoffAddress ? { lat: o.dropoffLat, lng: o.dropoffLng } : null} />
                )}
                <button className="btn-primary mt-3" disabled={action.busy} onClick={() => act(() => api.post(`/mobility/rides/${o.id}/accept`), l("Course acceptée.", "Ride accepted.")).then(loadOffers)}>
                  {l("Accepter", "Accept")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <section className="card space-y-3 p-5">
          <h2 className="font-display text-lg font-bold">{l("Documents", "Documents")}</h2>
          <ul className="space-y-2 text-sm">
            {courier.documents.length === 0 && <li className="text-slate-500">{l("Aucun document envoyé.", "No document uploaded.")}</li>}
            {courier.documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{docLabel(d.kind, lang)} <span className="text-slate-400">· {d.fileName}</span></span>
                <span className={`badge ${d.status === "approved" ? "bg-brand-50 text-brand-700" : d.status === "rejected" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
                  {d.status === "approved" ? l("Validé", "Approved") : d.status === "rejected" ? l("Refusé", "Rejected") : l("En attente", "Pending")}
                </span>
                {d.reviewNote && <span className="w-full text-xs text-slate-500">{d.reviewNote}</span>}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <select className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value)}>
              {DOC_KINDS.map((k) => <option key={k} value={k}>{docLabel(k, lang)}</option>)}
            </select>
            <label className="btn-outline cursor-pointer">
              <FileUp className="h-4 w-4" aria-hidden="true" />{l("Ajouter", "Add")}
              <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          </div>
          {(courier.verificationStatus === "draft" || courier.verificationStatus === "rejected") && (
            <button className="btn-primary w-full" disabled={action.busy} onClick={() => act(() => api.post("/mobility/courier/submit"), l("Dossier envoyé.", "File submitted."))}>
              {l("Envoyer mon dossier pour vérification", "Submit my file for checking")}
            </button>
          )}
        </section>

        <section className="card space-y-2 p-5">
          <h2 className="font-display text-lg font-bold">{l("Revenus", "Earnings")}</h2>
          <p className="text-sm text-slate-600">{l("Courses terminées", "Completed rides")} : <b>{courier.stats.completed}</b></p>
          <p className="text-sm text-slate-600">{l("Montant encaissé auprès des clients", "Collected from clients")} : <b>{money(courier.stats.earnedMinor)}</b></p>
          {courier.stats.feesDueMinor > 0 && <p className="text-sm text-slate-600">{l("Part NOHIVO à régler (anciennes courses)", "NOHIVO share due (earlier rides)")} : <b className="text-gold-700">{money(courier.stats.feesDueMinor)}</b></p>}
        </section>
      </div>

      <DriverReferrals />

      <section className="card p-5">
        <h2 className="font-display text-lg font-bold">{l("Historique", "History")}</h2>
        {!rides ? <Spinner /> : rides.length === 0 ? <p className="mt-2 text-sm text-slate-600">{l("Aucune course.", "No rides.")}</p> : (
          <ul className="mt-3 divide-y divide-slate-100">
            {rides.map((r) => (
              <li key={r.id}>
                <Link to={`/courses/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm hover:text-brand-700">
                  <span>{serviceName(r.service, lang)} · {rideRoute(r)}</span>
                  <span className="flex items-center gap-2">
                    <span className={`badge ${rideStatusColor(r.status)}`}>{rideStatusLabel(r.status, r.service, lang)}</span>
                    <b>{formatMoney(r.priceMinor, r.currencyCode, lang)}</b>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

interface Performance {
  goal: number;
  today: { rank: number | null; of: number; passengers: number; rides: number };
  week: { rank: number | null; of: number; passengers: number; rides: number };
  month: { rank: number | null; of: number; passengers: number; rides: number; qualifyingDays: number };
  history: { day: string; passengers: number; rides: number }[];
  satisfaction: { ratingAvg: number; ratingCount: number };
  complaints: { confirmed: number; total: number };
  awards: { periodStart: string; rank: number; name: string; rewardLabel: string | null; amountMinor: number | null; currency: string | null }[];
}

/** Today's passengers against the daily goal, ranks, satisfaction and rewards. */
function PerformanceCard() {
  const { lang } = useI18n();
  const l = L(lang);
  const [p, setP] = useState<Performance | null>(null);
  useEffect(() => { api.get<Performance>("/me/performance").then(setP).catch(() => setP(null)); }, []);
  if (!p) return null;
  const pct = Math.min(100, Math.round((p.today.passengers / p.goal) * 100));
  const rank = (r: { rank: number | null; of: number }) => (r.rank ? `${r.rank}${lang === "fr" ? (r.rank === 1 ? "er" : "e") : lang === "en" ? (r.rank === 1 ? "st" : "th") : "."} / ${r.of}` : "-");
  return (
    <section className="card space-y-4 p-5">
      <div>
        <div className="flex items-baseline justify-between">
          <p className="font-display text-3xl font-bold text-brand-800">{p.today.passengers}<span className="text-lg text-slate-400"> / {p.goal}</span></p>
          <p className="text-sm text-slate-600">{l("passagers aujourd'hui", "passengers today")} · {p.today.rides} {l("courses", "rides")}</p>
        </div>
        <div className="mt-2 h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-gold-500"}`} style={{ width: `${pct}%` }} /></div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center text-sm">
        {([[l("Jour", "Day"), p.today], [l("Semaine", "Week"), p.week], [l("Mois", "Month"), p.month]] as const).map(([label, r]) => (
          <div key={label} className="rounded-xl bg-ivory p-2"><p className="text-xs text-slate-500">{label}</p><p className="font-semibold text-ink">{rank(r)}</p></div>
        ))}
      </div>
      <p className="text-sm text-slate-600">
        <Star className="inline h-4 w-4 fill-gold-500 text-gold-500" aria-hidden="true" /> {p.satisfaction.ratingCount ? p.satisfaction.ratingAvg.toFixed(1) : "-"} ({p.satisfaction.ratingCount})
        {" · "}{p.month.qualifyingDays} {l("jour(s) à l'objectif ce mois", "day(s) at goal this month")}
      </p>
      {p.awards.length > 0 && (
        <ul className="text-sm text-brand-800">{p.awards.map((a, i) => <li key={i}>🏆 {a.name} · {a.periodStart.slice(0, 7)} · {a.rank}{a.rewardLabel ? ` · ${a.rewardLabel}` : ""}{a.amountMinor && a.currency ? ` · ${formatMoney(a.amountMinor, a.currency, lang)}` : ""}</li>)}</ul>
      )}
    </section>
  );
}

/** Green: receives orders. Red: subscription to pay or renew. */
function StatusBadge({ status }: { status: "active" | "inactive" }) {
  const { lang } = useI18n();
  const l = L(lang);
  return status === "active"
    ? <span className="badge bg-emerald-50 text-emerald-700 ring-1 ring-emerald-300"><span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />{l("ACTIF", "ACTIVE")}</span>
    : <span className="badge bg-red-50 text-red-700 ring-1 ring-red-300"><span className="h-2 w-2 rounded-full bg-red-500" aria-hidden="true" />{l("INACTIF", "INACTIVE")}</span>;
}

function SubscriptionCard({ sub, approved, busy, onPay }: { sub: Subscription; approved: boolean; busy: boolean; onPay: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const currency = sub.currencyCode ?? "XAF";
  const price = formatMoney(sub.priceMinor ?? 0, currency, lang);
  const until = sub.paidUntil ? new Date(sub.paidUntil) : null;
  const daysLeft = until ? Math.ceil((until.getTime() - Date.now()) / 86_400_000) : 0;
  // A partner may pay ahead while at most one period remains: no paid day is lost.
  const canPay = approved && (!sub.active || daysLeft <= sub.durationDays) && sub.priceMinor != null;
  const enough = sub.walletBalanceMinor >= (sub.priceMinor ?? 0);
  return (
    <section className={`card space-y-3 p-5 ${sub.active ? "" : "border-gold-300"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold">
          <CalendarClock className="h-5 w-5 text-brand-700" aria-hidden="true" />{l("Abonnement", "Subscription")} · {planLabel(sub.plan, lang)}
        </h2>
        <StatusBadge status={sub.status} />
      </div>
      <p className="text-sm text-slate-700">
        <b>{sub.priceMinor == null ? "…" : price}</b> {l("pour {0} jours", "for {0} days", [sub.durationDays])}.
      </p>
      {sub.active && until && <p className="text-sm text-slate-600">{l("Valable jusqu'au", "Valid until")} <b>{formatDateTime(until.toISOString(), lang)}</b></p>}
      {!sub.active && (
        <p className="text-sm text-slate-600">
          {approved
            ? (sub.paidUntil
              ? l("Abonnement expiré : vous ne recevez plus de commandes. Votre compte, vos avis et votre portefeuille restent.", "Subscription expired: you no longer receive orders. Your account, reviews and wallet stay.")
              : l("Réglez votre abonnement pour passer en ligne et recevoir des courses.", "Pay your subscription to go online and receive rides."))
            : l("Vous pourrez régler votre abonnement dès que votre dossier sera vérifié.", "You can pay your subscription once your file is verified.")}
        </p>
      )}
      {canPay && (
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
          <button className="btn-primary" disabled={busy || !enough} onClick={onPay}>
            {sub.active ? l("Renouveler · {0}", "Renew · {0}", [price]) : l("Payer {0} avec mon portefeuille", "Pay {0} from my wallet", [price])}
          </button>
          <span className="text-sm text-slate-600">
            {l("Solde du portefeuille", "Wallet balance")} : <b>{formatMoney(sub.walletBalanceMinor, currency, lang)}</b>
            {!enough && <> · <Link to="/portefeuille" className="text-brand-700 underline">{l("Recharger", "Top up")}</Link></>}
          </span>
          <p className="w-full text-xs text-slate-500">{l("Vous pouvez aussi régler en espèces auprès de l'équipe NOHIVO, qui l'enregistre pour vous.", "You can also pay in cash to the NOHIVO team, who will record it for you.")}</p>
        </div>
      )}
      {sub.history.length > 0 && (
        <ul className="divide-y divide-slate-100 border-t border-slate-100 text-xs text-slate-600">
          {sub.history.map((h) => (
            <li key={h.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span>{formatDateTime(h.startsAt, lang)} → {formatDateTime(h.endsAt, lang)}</span>
              <span>{formatMoney(h.priceMinor, h.currencyCode, lang)} · {h.method === "cash" ? l("espèces", "cash") : l("portefeuille", "wallet")}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface Referee {
  id: string; name: string; partnerCode: string | null; partnerId: string | null; joinedAt: string;
  verification: "draft" | "pending" | "approved" | "rejected" | null; activity: "online" | "active" | "inactive" | "suspended";
  earnedMinor: number; pendingMinor: number; currency: string | null;
}

/** "Mes chauffeurs parrainés": the partner's own direct referees only. */
function DriverReferrals() {
  const { lang } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<{ code: string; rateBp: number; currency: string | null; referees: Referee[] } | null>(null);
  useEffect(() => { api.get<typeof data>("/mobility/courier/referrals").then(setData).catch(() => setData(null)); }, []);
  if (!data) return null;
  const currency = data.currency ?? "XAF";
  const total = data.referees.reduce((s, r) => s + r.earnedMinor, 0);
  const verif: Record<string, [string, string]> = {
    approved: [l("Vérifié", "Verified"), "bg-brand-50 text-brand-700"],
    pending: [l("En vérification", "Being checked"), "bg-amber-50 text-amber-800"],
    rejected: [l("Refusé", "Rejected"), "bg-red-50 text-red-700"],
    draft: [l("Dossier incomplet", "Incomplete file"), "bg-slate-100 text-slate-600"],
  };
  const activity: Record<string, [string, string]> = {
    online: [l("En ligne", "Online"), "bg-brand-50 text-brand-700"],
    active: [l("Actif", "Active"), "bg-brand-50 text-brand-700"],
    inactive: [l("Inactif", "Inactive"), "bg-slate-100 text-slate-600"],
    suspended: [l("Suspendu", "Suspended"), "bg-red-50 text-red-700"],
  };
  const badge = ([text, cls]: [string, string]) => <span className={`badge ${cls}`}>{text}</span>;
  return (
    <section className="card p-5" id="parrainage">
      <h2 className="font-display text-lg font-bold">{l("Mes chauffeurs parrainés", "My referred drivers")}</h2>
      <div className="mt-3 grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            {l("Recommandez NOHIVO à d'autres chauffeurs et livreurs : vous touchez {0} % de chaque abonnement payé par vos filleuls directs.", "Recommend NOHIVO to other drivers and riders: you earn {0} % of every subscription paid by your direct referees.", [data.rateBp / 100])}
          </p>
          <ShareCode code={data.code} path="/partenaire" message={l("Deviens chauffeur NOHIVO avec mon code de parrainage.", "Become a NOHIVO driver with my referral code.")} />
        </div>
        <div className="grid grid-cols-2 gap-3 self-start">
          <div className="rounded-xl bg-ivory p-4">
            <p className="text-xs text-slate-500">{l("Chauffeurs parrainés", "Referred drivers")}</p>
            <p className="font-display text-3xl font-bold text-brand-800">{data.referees.length}</p>
          </div>
          <div className="rounded-xl bg-ivory p-4">
            <p className="text-xs text-slate-500">{l("Commissions gagnées", "Commissions earned")}</p>
            <p className="font-display text-2xl font-bold text-brand-800">{formatMoney(total, currency, lang)}</p>
          </div>
        </div>
      </div>
      {data.referees.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600">{l("Aucun filleul pour le moment.", "No referees yet.")}</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-3">{l("Chauffeur", "Driver")}</th>
                <th className="py-2 pr-3">{l("Identifiant", "ID")}</th>
                <th className="py-2 pr-3">{l("Inscription", "Joined")}</th>
                <th className="py-2 pr-3">{l("Vérification", "Verification")}</th>
                <th className="py-2 pr-3">{l("Activité", "Activity")}</th>
                <th className="py-2 text-right">{l("Commissions", "Commissions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.referees.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-3 font-semibold text-ink">{r.name}</td>
                  <td className="py-2 pr-3 font-mono text-xs">{r.partnerCode}</td>
                  <td className="py-2 pr-3">{new Date(r.joinedAt).toLocaleDateString(localeOf(lang))}</td>
                  <td className="py-2 pr-3">{badge(verif[r.verification ?? "draft"] ?? verif.draft)}</td>
                  <td className="py-2 pr-3">{badge(activity[r.activity])}</td>
                  <td className="py-2 text-right">
                    <b>{formatMoney(r.earnedMinor, r.currency ?? currency, lang)}</b>
                    {r.pendingMinor > 0 && <span className="block text-xs text-amber-700">{l("En attente : ", "Pending: ")}{formatMoney(r.pendingMinor, r.currency ?? currency, lang)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">{l("Seuls vos filleuls directs apparaissent ici. Les commissions sont versées dans votre portefeuille.", "Only your direct referees appear here. Commissions go to your wallet.")} <Link to="/portefeuille" className="text-brand-700 underline">{l("Voir mon portefeuille", "See my wallet")}</Link></p>
    </section>
  );
}
