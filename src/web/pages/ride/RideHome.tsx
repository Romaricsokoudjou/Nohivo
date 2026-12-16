import { DeviceFields, deviceComplete } from "../../components/DeviceFields";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { BadgeCheck, Ban, Camera, Check, FileUp, ShieldAlert } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { LogoMark } from "../../components/Logo";
import { Avatar } from "../../components/ProCard";
import { TrainingVideo } from "../../components/TrainingVideo";
import { api, fileUrl } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { formatDateTime, L, useAction } from "../../lib/jobs";
import { useCities, useCountries, flag } from "../../lib/ref";
import { AVATAR_MAX, shrinkImage } from "../../lib/images";
import { canCarryPassengers, GO_VEHICLES, vehicleHint, vehicleLabel, VEHICLES, type Vehicle } from "../../lib/mobility";
import { clearReferral, storedReferral } from "../../lib/referral";
import { RIDE_HOME } from "../../lib/rideApp";
import {
  DRIVER_DOC_KINDS, RIDE_EXPIRING_DOCS, RIDE_REQUIRED_DOCS, rideAccountLabel, rideAccountTone, rideDocLabel, type RideAccountStatus, type RideDocKind,
} from "../../lib/rideAccount";
import { VehiclesCard, type RideVehicle } from "./RideVehicles";
import { useIntermediary } from "../Auth";
import { CourierDashboard, type Courier } from "../mobility/CourierSpace";

/** What GET /mobility/courier returns to NOHIVO RIDE on top of the partner profile. */
export interface RideCourier extends Courier {
  memberId: string;
  suspendedUntil?: string | null;
  explanationRequest?: string | null;
  explanationReply?: string | null;
  explanationRepliedAt?: string | null;
  avatarKey: string | null;
  accountStatus: RideAccountStatus;
  residenceArea: string | null;
  deviceImei?: string | null; deviceSerial?: string | null;
  statusReason: string | null;
  submittedAt: string | null;
  verifiedAt: string | null;
  infoRequest: string | null;
  infoRequestedAt: string | null;
  infoRequestDocuments: string[];
  recommendedById: string | null;
  recommendedByName: string | null;
  expiredDocuments: string[];
  documents: RideDocument[];
  vehicles: RideVehicle[];
  activeVehicleId: string | null;
  maxVehicles: number;
}

export type RideDocument = Courier["documents"][number] & { expiresAt: string | null; createdAt: string; vehicleId: string | null };

type Loaded = { courier: RideCourier } | { courier: null; memberId: string; suggestedReferral: string | null };

/**
 * NOHIVO RIDE: the drivers' and riders' application, on the same NOHIVO account, wallet and referral system.
 * Visitor: welcome screen. Signed in without a driver profile: registration. Then the account status and the
 * documents, and once the account is verified and active, the dashboard.
 */
export function RideHomePage() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <RideWelcome />;
  return <RideSpace />;
}

function RideWelcome() {
  const { lang } = useI18n();
  const l = L(lang);
  const points = [
    l("Transportez des passagers avec NOHIVO GO", "Carry passengers with NOHIVO GO"),
    l("Livrez des colis avec NOHIVO DELIVERY", "Deliver parcels with NOHIVO DELIVERY"),
    l("Vos revenus et vos retraits dans votre portefeuille NOHIVO", "Your earnings and withdrawals in your NOHIVO wallet"),
    l("Un compte vérifié par NOHIVO avant toute mission", "An account verified by NOHIVO before any mission"),
  ];
  return (
    <div className="min-h-[calc(100vh-4rem)] bg-anthracite text-white">
      <div className="mx-auto flex max-w-xl flex-col items-center px-6 py-14 text-center">
        <LogoMark className="h-20 w-20" />
        <p className="mt-6 font-display text-4xl font-extrabold tracking-tight">
          nohivo<span className="text-ride-400">.</span> <span className="text-ride-300">RIDE</span>
        </p>
        <p className="mt-3 text-lg text-white/75">{l("Votre activité, votre liberté.", "Your business, your freedom.")}</p>
        <ul className="mt-10 w-full space-y-3 text-left">
          {points.map((p) => (
            <li key={p} className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-[15px]">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ride-400 text-anthracite"><Check className="h-4 w-4" aria-hidden="true" /></span>
              {p}
            </li>
          ))}
        </ul>
        <div className="mt-10 flex w-full flex-col gap-3">
          <Link to={`/inscription?type=driver&next=${RIDE_HOME}`} className="btn w-full bg-ride-400 py-3 text-base font-semibold text-anthracite hover:bg-ride-300">
            {l("Devenir chauffeur ou livreur", "Become a driver or rider")}
          </Link>
          <Link to={`/connexion?next=${RIDE_HOME}`} className="btn w-full border border-white/25 py-3 text-base text-white hover:bg-white/10">
            {l("J'ai déjà un compte NOHIVO", "I already have a NOHIVO account")}
          </Link>
        </div>
        <p className="mt-6 text-sm text-white/55">{l("Déjà client NOHIVO ? Connectez-vous avec le même compte : aucun nouveau compte n'est créé.", "Already a NOHIVO client? Sign in with the same account: no new account is created.")}</p>
      </div>
    </div>
  );
}

function RideSpace() {
  const { errorText, lang } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const load = useCallback(() => {
    api.get<Loaded>("/mobility/courier").then(setData).catch((e) => setError(errorText(e.code)));
  }, [errorText]);
  useEffect(load, [load]);

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (!data) return <Spinner />;
  if (!data.courier) return <RideRegistration memberId={data.memberId} suggested={data.suggestedReferral} onDone={load} />;
  const courier = data.courier;
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <RideHeader courier={courier} />
      <AccountCard courier={courier} />
      {courier.explanationRequest && <ExplanationCard courier={courier} reload={load} />}
      {courier.accountStatus === "active" && <TrainingVideo kind="ride" />}
      {editing ? (
        <ProfileForm courier={courier} onSaved={() => { setEditing(false); load(); }} onCancel={() => setEditing(false)} />
      ) : null}
      {/* Active driver: the dashboard first, the documents (renewals, expiry dates) after it. */}
      {courier.accountStatus === "active" && !editing && (
        <CourierDashboard courier={courier} reload={load} onEdit={() => setEditing(true)} hideDocuments />
      )}
      {courier.accountStatus !== "disabled" && <DocumentsCard courier={courier} reload={load} />}
      {courier.accountStatus !== "disabled" && <VehiclesCard courier={courier} reload={load} />}
      {courier.accountStatus !== "active" && !editing && courier.accountStatus !== "disabled" && (
        <button className="btn-outline" onClick={() => setEditing(true)}>{l("Modifier ma ville et mes services", "Edit my city and services")}</button>
      )}
    </div>
  );
}

/** Explanation asked by NOHIVO after two upheld reports, with the end of the suspension. */
function ExplanationCard({ courier, reload }: { courier: RideCourier; reload: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [text, setText] = useState("");
  const action = useAction();
  return (
    <section className="card space-y-3 border-red-200 p-5">
      <h2 className="font-display text-lg font-bold text-ink">{l("Demande d'explication", "Explanation requested")}</h2>
      <p className="text-sm text-slate-700">{courier.explanationRequest}</p>
      {courier.suspendedUntil && new Date(courier.suspendedUntil) > new Date() && (
        <p className="text-sm font-semibold text-red-700">{l("Suspendu jusqu'au ", "Suspended until ")}{formatDateTime(courier.suspendedUntil, lang)}</p>
      )}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {courier.explanationReply ? (
        <p className="rounded-xl bg-ivory p-3 text-sm text-slate-700">{courier.explanationReply}</p>
      ) : (
        <>
          <textarea className="input" rows={4} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder={l("Votre explication", "Your explanation")} />
          <button className="btn-primary w-full" disabled={action.busy || text.trim().length < 10}
            onClick={() => action.run(() => api.post("/mobility/courier/explanation", { text: text.trim() }), l("Explication envoyée à NOHIVO.", "Explanation sent to NOHIVO.")).then((ok) => { if (ok) reload(); })}>
            {l("Envoyer mon explication", "Send my explanation")}
          </button>
        </>
      )}
    </section>
  );
}

/** "Bonjour", photo, NOHIVO identifier and status pill. */
function RideHeader({ courier }: { courier: RideCourier }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const name = `${user?.firstName ?? ""} ${user?.lastName ?? ""}`.trim();
  return (
    <section className="flex items-center gap-4 rounded-3xl bg-anthracite p-5 text-white">
      <Avatar name={name} src={fileUrl(courier.avatarKey)} size="h-16 w-16" />
      <div className="min-w-0 flex-1">
        <p className="font-display text-2xl font-bold leading-tight">{l("Bonjour", "Hello")} {user?.firstName}</p>
        <p className="mt-1 flex flex-wrap gap-x-2 text-sm text-white/70">
          <span className="font-mono">{courier.memberId}</span>
          <span>{courier.cityName}</span>
          <span>{[courier.offersGo && "GO", courier.offersFlash && "DELIVERY"].filter(Boolean).join(" + ")}</span>
        </p>
        <span className={`mt-2 inline-block rounded-full px-3 py-1 text-xs font-bold ring-1 ${rideAccountTone(courier.accountStatus)}`}>{rideAccountLabel(courier.accountStatus, lang)}</span>
      </div>
    </section>
  );
}

/** The three steps a new driver goes through. */
const STEPS: RideAccountStatus[] = ["documents_incomplete", "pending", "active"];

function AccountCard({ courier }: { courier: RideCourier }) {
  const { lang } = useI18n();
  const l = L(lang);
  const status = courier.accountStatus;
  const blocked = status === "suspended" || status === "disabled";
  const explanation: Record<RideAccountStatus, string> = {
    documents_incomplete: courier.infoRequest
      ? l("L'équipe NOHIVO vous demande des documents avant de valider votre compte.", "The NOHIVO team needs documents before approving your account.")
      : l("Ajoutez vos documents puis envoyez votre dossier en vérification.", "Add your documents, then send your file for verification."),
    pending: l("Votre dossier est complet. L'équipe NOHIVO le vérifie : vous serez prévenu dès la décision.", "Your file is complete. The NOHIVO team is checking it: you will be told as soon as it is decided."),
    active: l("Votre compte est vérifié. Passez en ligne pour recevoir des missions.", "Your account is verified. Go online to receive missions."),
    rejected: l("Votre dossier a été refusé. Corrigez-le puis renvoyez-le.", "Your file was declined. Correct it, then send it again."),
    suspended: l("Votre activité de chauffeur est suspendue : vous ne recevez plus de missions. Votre compte NOHIVO et votre portefeuille restent ouverts.", "Your driving activity is suspended: you no longer receive missions. Your NOHIVO account and wallet stay open."),
    disabled: l("Votre compte chauffeur est désactivé. Contactez l'assistance NOHIVO.", "Your driver account is disabled. Contact NOHIVO support."),
  };
  if (status === "active" && !courier.expiredDocuments.length) return null;
  const index = STEPS.indexOf(status);
  return (
    <section className="card space-y-4 p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <p className="text-slate-700">{explanation[status]}</p>
        {status === "active" ? <BadgeCheck className="h-7 w-7 shrink-0 text-emerald-600" aria-hidden="true" />
          : blocked ? <Ban className="h-7 w-7 shrink-0 text-red-600" aria-hidden="true" />
          : status === "rejected" ? <ShieldAlert className="h-7 w-7 shrink-0 text-red-600" aria-hidden="true" /> : null}
      </div>
      {index >= 0 && (
        <ol className="grid grid-cols-3 gap-1.5" aria-label={l("Étapes de validation", "Approval steps")}>
          {[l("Documents", "Documents"), l("Vérification", "Verification"), l("Compte actif", "Active account")].map((label, i) => (
            <li key={label} className="text-center text-xs font-semibold">
              <span className={`mb-1 block h-1.5 rounded-full ${i <= index ? "bg-ride-500" : "bg-slate-200"}`} />
              <span className={i <= index ? "text-ink" : "text-slate-400"}>{label}</span>
            </li>
          ))}
        </ol>
      )}
      {status === "documents_incomplete" && courier.infoRequest && (
        <Alert kind="info">
          {courier.infoRequest}
          {courier.infoRequestDocuments.length > 0 && <> ({courier.infoRequestDocuments.map((k) => rideDocLabel(k, lang)).join(", ")})</>}
        </Alert>
      )}
      {status === "rejected" && courier.rejectionReason && <Alert>{l("Motif", "Reason")} : {courier.rejectionReason}</Alert>}
      {blocked && courier.statusReason && <Alert>{l("Motif", "Reason")} : {courier.statusReason}</Alert>}
      {status === "active" && courier.expiredDocuments.length > 0 && (
        <Alert>
          {l("Document(s) expiré(s)", "Expired document(s)")} : {courier.expiredDocuments.map((k) => rideDocLabel(k, lang)).join(", ")}.{" "}
          {l("Envoyez une copie valide : vous ne recevez plus de missions en attendant sa validation.", "Upload a valid copy: you receive no missions until it is approved.")}
        </Alert>
      )}
      {courier.submittedAt && status === "pending" && (
        <p className="text-xs text-slate-500">{l("Dossier envoyé le", "File sent on")} {formatDateTime(courier.submittedAt, lang)}</p>
      )}
    </section>
  );
}

/** Each document of the file, its state and expiry, and the upload. */
function DocumentsCard({ courier, reload }: { courier: RideCourier; reload: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const action = useAction();
  const [kind, setKind] = useState<RideDocKind>(() => (RIDE_REQUIRED_DOCS.find((k) => !courier.documents.some((d) => d.kind === k && d.status !== "rejected")) ?? "proof_of_address"));
  const [expiresAt, setExpiresAt] = useState("");
  const latest = (k: string) => courier.documents.find((d) => d.kind === k && !d.vehicleId);
  const missing = RIDE_REQUIRED_DOCS.filter((k) => !courier.documents.some((d) => d.kind === k && d.status !== "rejected"));
  const canSubmit = (courier.verificationStatus === "draft" || courier.verificationStatus === "rejected") && courier.accountStatus !== "suspended";
  const needsExpiry = RIDE_EXPIRING_DOCS.includes(kind);
  const today = new Date().toISOString().slice(0, 10);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("file", file);
    if (needsExpiry && expiresAt) fd.append("expiresAt", expiresAt);
    const ok = await action.run(() => api.post("/mobility/courier/documents", fd), l("Document envoyé.", "Document uploaded."));
    if (ok) { setExpiresAt(""); reload(); }
  };

  return (
    <section className="card space-y-4 p-5 sm:p-6">
      <h2 className="font-display text-lg font-bold">{l("Mes documents", "My documents")}</h2>
      <p className="text-sm text-slate-500">{l("Vos papiers personnels. Ceux de chaque véhicule se trouvent dans « Mes véhicules ».", "Your personal papers. Those of each vehicle are under \"My vehicles\".")}</p>
      <ul className="divide-y divide-slate-100 text-sm">
        {DRIVER_DOC_KINDS.filter((k) => k !== "other" || latest(k)).map((k) => {
          const d = latest(k);
          const required = RIDE_REQUIRED_DOCS.includes(k);
          const expired = !!d?.expiresAt && d.expiresAt < today;
          return (
            <li key={k} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span>
                {rideDocLabel(k, lang)}{required && <span className="ml-1 text-red-600" aria-label={l("obligatoire", "required")}>*</span>}
                {d?.expiresAt && <span className={`ml-2 text-xs ${expired ? "font-semibold text-red-700" : "text-slate-500"}`}>{expired ? l("expiré le", "expired on") : l("expire le", "expires on")} {new Date(d.expiresAt).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR")}</span>}
                {d?.reviewNote && <span className="block text-xs text-slate-500">{d.reviewNote}</span>}
              </span>
              <span className={`badge ${!d ? "bg-slate-100 text-slate-500" : d.status === "approved" ? "bg-emerald-50 text-emerald-700" : d.status === "rejected" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
                {!d ? l("À ajouter", "To add") : d.status === "approved" ? l("Validé", "Approved") : d.status === "rejected" ? l("Refusé", "Rejected") : l("En attente", "Pending")}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-4">
        <Field label={l("Document", "Document")}>
          <select className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value as RideDocKind)}>
            {DRIVER_DOC_KINDS.map((k) => <option key={k} value={k}>{rideDocLabel(k, lang)}</option>)}
          </select>
        </Field>
        {needsExpiry && (
          <Field label={l("Date d'expiration", "Expiry date")}>
            <input type="date" className="input w-auto" min={today} value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
          </Field>
        )}
        <label className={`btn-outline cursor-pointer ${needsExpiry && !expiresAt ? "pointer-events-none opacity-50" : ""}`}>
          <FileUp className="h-4 w-4" aria-hidden="true" />{l("Ajouter", "Add")}
          <input type="file" className="sr-only" disabled={action.busy || (needsExpiry && !expiresAt)} accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </div>
      {needsExpiry && !expiresAt && <p className="text-xs text-slate-500">{l("Indiquez d'abord la date d'expiration inscrite sur le document.", "First enter the expiry date shown on the document.")}</p>}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {canSubmit && (
        <>
          {missing.length > 0 && <p className="text-sm text-slate-600">{l("Encore à ajouter", "Still to add")} : {missing.map((k) => rideDocLabel(k, lang)).join(", ")}.</p>}
          <button className="btn-primary w-full" disabled={action.busy || missing.length > 0}
            onClick={() => action.run(() => api.post("/mobility/courier/submit"), l("Dossier envoyé.", "File sent.")).then((ok) => { if (ok) reload(); })}>
            {l("Envoyer mon dossier en vérification", "Send my file for verification")}
          </button>
        </>
      )}
    </section>
  );
}

/**
 * Registration in NOHIVO RIDE, on the existing NOHIVO account: profile photo,
 * city and area of residence, services and vehicle, and the identifier of the member who recommended the driver.
 */
function RideRegistration({ memberId, suggested, onDone }: { memberId: string; suggested: string | null; onDone: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { user, refresh } = useAuth();
  const countries = useCountries();
  const [countryCode, setCountryCode] = useState(user?.countryCode ?? "CM");
  const cities = useCities(countryCode);
  const action = useAction();
  const photo = useAction();
  const [form, setForm] = useState({
    cityId: user?.cityId ?? "", residenceArea: "", vehicleType: "moto" as Vehicle, vehicleLabel: "", plate: "", offersFlash: true, offersGo: true,
    deviceImei: "", deviceSerial: "",
  });
  const [code, setCode] = useState(() => (storedReferral() || suggested || "").toUpperCase());
  const sponsor = useIntermediary(code);
  useEffect(() => {
    if (cities.length && !cities.some((c) => c.id === form.cityId)) setForm((f) => ({ ...f, cityId: cities[0].id }));
  }, [cities]); // eslint-disable-line react-hooks/exhaustive-deps
  const goAllowed = canCarryPassengers(form.vehicleType);

  const setPhoto = async (file: File | undefined) => {
    if (!file) return;
    await photo.run(async () => {
      const fd = new FormData();
      fd.append("file", await shrinkImage(file, AVATAR_MAX, AVATAR_MAX));
      await api.post("/me/avatar", fd);
      await refresh();
    });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await action.run(() => api.put("/mobility/courier", { ...form, offersGo: goAllowed && form.offersGo, referralCode: code.trim() }));
    if (ok) { clearReferral(); onDone(); }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="font-display text-2xl font-bold text-ink">{l("Devenir chauffeur ou livreur NOHIVO", "Become a NOHIVO driver or rider")}</h1>
      <p className="mt-1 text-slate-600">
        {l("Votre compte NOHIVO", "Your NOHIVO account")} <span className="font-mono font-semibold">{memberId}</span> {l("est utilisé : rien à recréer. Complétez votre profil, puis ajoutez vos documents.", "is used: nothing to create again. Complete your profile, then add your documents.")}
      </p>
      <form onSubmit={submit} className="card mt-6 space-y-5 p-5 sm:p-6">
        <div className="flex items-center gap-4">
          <Avatar name={`${user?.firstName ?? ""} ${user?.lastName ?? ""}`} src={fileUrl(user?.avatarKey)} size="h-16 w-16" />
          <div>
            <p className="font-semibold text-ink">{l("Photo de profil", "Profile photo")}</p>
            <label className="btn-outline mt-1 cursor-pointer">
              <Camera className="h-4 w-4" aria-hidden="true" />{user?.avatarKey ? l("Changer", "Change") : l("Ajouter ma photo", "Add my photo")}
              <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" onChange={(e) => { setPhoto(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          </div>
        </div>
        {photo.msg?.kind === "error" && <Alert>{photo.msg.text}</Alert>}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={l("Pays d'activité", "Country of activity")}>
            <select className="input" value={countryCode} onChange={(e) => { setCountryCode(e.target.value); setForm((f) => ({ ...f, cityId: "" })); }}>
              {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
            </select>
          </Field>
          <Field label={l("Ville d'activité", "City of activity")}>
            <select className="input" required value={form.cityId} onChange={(e) => setForm({ ...form, cityId: e.target.value })}>
              {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </div>
        <Field label={l("Adresse ou zone de résidence", "Address or area of residence")}>
          <input className="input" required minLength={2} maxLength={160} value={form.residenceArea} onChange={(e) => setForm({ ...form, residenceArea: e.target.value })}
            placeholder={l("Ex. Bonamoussadi, Douala", "e.g. Bonamoussadi, Douala")} />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={l("Véhicule", "Vehicle")}>
            <select className="input" value={form.vehicleType} onChange={(e) => setForm({ ...form, vehicleType: e.target.value as Vehicle })}>
              {VEHICLES.map((v) => <option key={v} value={v}>{vehicleLabel(v, lang)}{vehicleHint(v, lang) ? ` (${vehicleHint(v, lang).toLowerCase()})` : ""}</option>)}
            </select>
          </Field>
          <Field label={l("Immatriculation", "Licence plate")}>
            <input className="input uppercase" required minLength={2} maxLength={20} value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value })} />
          </Field>
        </div>
        <Field label={l("Marque, modèle et couleur", "Make, model and colour")} hint={l("Vous pourrez ajouter d'autres véhicules ensuite.", "You can add other vehicles later.")}>
          <input className="input" required minLength={2} maxLength={120} value={form.vehicleLabel} onChange={(e) => setForm({ ...form, vehicleLabel: e.target.value })}
            placeholder={l("Ex. Toyota Yaris grise", "e.g. Grey Toyota Yaris")} />
        </Field>
        <fieldset className="space-y-2">
          <legend className="label">{l("Services", "Services")}</legend>
          <label className={`flex items-center gap-2 text-sm ${goAllowed ? "" : "text-slate-400"}`}>
            <input type="checkbox" disabled={!goAllowed} checked={goAllowed && form.offersGo} onChange={(e) => setForm({ ...form, offersGo: e.target.checked })} />
            NOHIVO GO · {l("transport de passagers", "passenger transport")} ({GO_VEHICLES.map((v) => vehicleLabel(v, lang).toLowerCase()).join(", ")})
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.offersFlash} onChange={(e) => setForm({ ...form, offersFlash: e.target.checked })} />
            NOHIVO DELIVERY · {l("livraison de colis", "parcel delivery")}
          </label>
        </fieldset>

        <DeviceFields imei={form.deviceImei} serial={form.deviceSerial} onChange={(v) => setForm({ ...form, deviceImei: v.imei, deviceSerial: v.serial })} />

        <Field label={l("Code de parrainage (identifiant de la personne qui vous a recommandé)", "Referral code (identifier of the person who recommended you)")}
          hint={l("Si cette personne est chauffeur NOHIVO, elle devient votre parrain.", "If this person is a NOHIVO driver, they become your sponsor.")}>
          <div className="flex items-center gap-3">
            <input className="input w-40 shrink-0 font-mono uppercase" required maxLength={12} autoComplete="off" spellCheck={false}
              value={code} placeholder="PR00001" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, ""))} aria-describedby="ride-sponsor-name" />
            <span id="ride-sponsor-name" aria-live="polite" className={`text-sm font-semibold ${sponsor.state === "found" ? "text-brand-800" : sponsor.state === "none" ? "text-red-700" : "text-slate-400"}`}>
              {sponsor.state === "found" && sponsor.name}
              {sponsor.state === "checking" && "…"}
              {sponsor.state === "none" && l("Aucun membre actif", "No active member")}
              {sponsor.state === "busy" && l("Patientez quelques minutes", "Wait a few minutes")}
            </span>
          </div>
        </Field>

        {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
        <button className="btn-primary w-full" disabled={action.busy || sponsor.state !== "found" || !user?.avatarKey || !deviceComplete(form.deviceImei, form.deviceSerial) || (!form.offersFlash && !(goAllowed && form.offersGo))}>
          {l("Continuer vers mes documents", "Continue to my documents")}
        </button>
        {!user?.avatarKey && <p className="text-center text-xs text-slate-500">{l("Ajoutez votre photo de profil pour continuer.", "Add your profile photo to continue.")}</p>}
      </form>
    </div>
  );
}

/** City, area of residence and services of a driver already registered. Vehicles are managed under "Mes véhicules". */
function ProfileForm({ courier, onSaved, onCancel }: { courier: RideCourier; onSaved: () => void; onCancel: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const cities = useCities(courier.countryCode);
  const action = useAction();
  const [form, setForm] = useState({ cityId: courier.cityId, residenceArea: courier.residenceArea ?? "", offersFlash: courier.offersFlash, offersGo: courier.offersGo,
    deviceImei: courier.deviceImei ?? "", deviceSerial: courier.deviceSerial ?? "" });
  // GO needs a vehicle that carries passengers: the vehicle in use decides.
  const goAllowed = canCarryPassengers(courier.vehicleType);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const device = deviceComplete(form.deviceImei, form.deviceSerial);
    const ok = await action.run(() => api.put("/mobility/courier", { ...form, residenceArea: form.residenceArea.trim() || undefined, offersGo: goAllowed && form.offersGo,
      deviceImei: device ? form.deviceImei : undefined, deviceSerial: device ? form.deviceSerial : undefined }));
    if (ok) onSaved();
  };
  return (
    <form onSubmit={submit} className="card space-y-4 p-5 sm:p-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={l("Ville d'activité", "City of activity")}>
          <select className="input" value={form.cityId} onChange={(e) => setForm({ ...form, cityId: e.target.value })}>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label={l("Adresse ou zone de résidence", "Address or area of residence")}>
          <input className="input" maxLength={160} value={form.residenceArea} onChange={(e) => setForm({ ...form, residenceArea: e.target.value })} />
        </Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="label">{l("Services", "Services")}</legend>
        <label className={`flex items-center gap-2 text-sm ${goAllowed ? "" : "text-slate-400"}`}>
          <input type="checkbox" disabled={!goAllowed} checked={goAllowed && form.offersGo} onChange={(e) => setForm({ ...form, offersGo: e.target.checked })} /> NOHIVO GO
          {!goAllowed && <span className="text-xs">({l("votre véhicule en service ne transporte pas de passagers", "your vehicle in use does not carry passengers")})</span>}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.offersFlash} onChange={(e) => setForm({ ...form, offersFlash: e.target.checked })} /> NOHIVO DELIVERY
        </label>
      </fieldset>
      <DeviceFields imei={form.deviceImei} serial={form.deviceSerial} onChange={(v) => setForm({ ...form, deviceImei: v.imei, deviceSerial: v.serial })} />
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={action.busy}>{l("Enregistrer", "Save")}</button>
        <button type="button" className="btn-outline" onClick={onCancel}>{l("Annuler", "Cancel")}</button>
      </div>
    </form>
  );
}
