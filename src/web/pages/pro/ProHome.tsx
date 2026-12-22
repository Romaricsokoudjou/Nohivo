import { useCallback, useEffect, useState } from "react";
import { Link, Navigate } from "react-router";
import { ArrowRight, BadgeCheck, Ban, Check, ClipboardList, Eye, FileWarning, MessageCircle, ShieldAlert, Star, Wallet, Wrench } from "lucide-react";
import { Alert, Spinner, VerifiedBadge } from "../../components/ui";
import { LogoMark } from "../../components/Logo";
import { ProSignupOnWeb } from "../../components/ProSignupOnWeb";
import { CallRingingCard } from "../../components/CallRingingCard";
import { MissionAlerts } from "../../components/MissionAlerts";
import { TrainingVideo } from "../../components/TrainingVideo";
import { CaseExplanation } from "../../components/CaseExplanation";
import { api, ApiRequestError, fileUrl, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { PRO_SIGNUP_PATH } from "../../lib/platform";
import { isClientApp } from "../../lib/space";
import { ITEM_STEP, itemLabel, type ProFileChecklist } from "../../lib/proFile";
import { businessSpace, isBusinessKind } from "../../lib/business";
import { DOCUMENT_LABELS, PRO_ACCOUNT_PATH, proAccountLabel, proAccountTone, type ProAccountStatus } from "../../lib/proAccount";

interface HomeData {
  profile: null | { id: string; slug: string; displayName: string; kind: string; published: boolean; ratingAvg: number; ratingCount: number };
  memberId?: string | null;
  avatarKey?: string | null;
  accountStatus?: ProAccountStatus;
  submittedAt?: string | null;
  verifiedAt?: string | null;
  rejectionReason?: string | null;
  infoRequest?: { message: string; documents: string[]; requestedAt: string | null } | null;
  file?: ProFileChecklist;
  counts?: { newRequests: number; activeJobs: number; doneJobs: number; unreadMessages: number };
  month?: { revenueMinor: number; jobs: number; currency: string | null };
  wallet?: { currency: string; balanceMinor: number } | null;
}

/** NOHIVO PRO welcome screen for a visitor who is not signed in yet. */
function ProWelcome() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const points = [
    l("Votre profil, vos prestations et vos tarifs, dans votre devise", "Your profile, services and prices, in your currency"),
    l("Les commandes des clients NOHIVO, avec devis et rendez-vous", "Orders from NOHIVO clients, with quotes and appointments"),
    l("Messagerie, appels et paiements sécurisés par NOHIVO", "Messaging, calls and payments secured by NOHIVO"),
    l("Un compte vérifié par NOHIVO avant d'être visible des clients", "An account verified by NOHIVO before clients can see it"),
  ];
  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#070a09] text-white">
      <div className="mx-auto flex max-w-xl flex-col items-center px-6 py-14 text-center">
        <LogoMark className="h-20 w-20" />
        <p className="mt-6 font-display text-4xl font-extrabold tracking-tight">
          nohivo<span className="text-gold-400">.</span> <span className="text-gold-300">WORKERS</span>
        </p>
        <p className="mt-3 text-lg text-white/75">{l("Le bon professionnel, partout dans le monde.", "The right professional, anywhere in the world.")}</p>
        <ul className="mt-10 w-full space-y-3 text-left">
          {points.map((p) => (
            <li key={p} className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-[15px]">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gold-400 text-[#070a09]"><Check className="h-4 w-4" aria-hidden="true" /></span>
              {p}
            </li>
          ))}
        </ul>
        <div className="mt-10 flex w-full flex-col gap-3">
          <Link to={PRO_SIGNUP_PATH} className="btn-gold w-full py-3 text-base">{l("Créer mon compte professionnel", "Create my professional account")}</Link>
          <Link to="/connexion?next=/pro" className="btn w-full border border-white/25 py-3 text-base text-white hover:bg-white/10">{l("J'ai déjà un compte", "I already have an account")}</Link>
          {/* HOME SERVICES applications are made in NOHIVO WORKERS (Romaric, 2026-12-22). */}
          <Link to="/pro/home-services" className="mt-2 text-sm font-semibold text-gold-300 hover:underline">{l("Travailler à domicile avec HOME SERVICES", "Work in homes with HOME SERVICES")}</Link>
        </div>
      </div>
    </div>
  );
}

/** Where the account stands, from sign-up to approval, and what to do next. */
function AccountCard({ data, onChanged }: { data: HomeData; onChanged: () => void }) {
  const { lang, errorText } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const status = data.accountStatus!;
  const missing = data.file?.missing ?? [];
  const blocked = status === "suspended" || status === "disabled";
  const index = PRO_ACCOUNT_PATH.indexOf(status);
  const canSend = (status === "incomplete" || status === "documents_submitted" || status === "rejected") && missing.length === 0;

  const send = async () => {
    setError("");
    setBusy(true);
    try {
      await api.post("/me/pro/submit-verification");
      onChanged();
    } catch (e) {
      setError(errorText((e as ApiRequestError).code));
    } finally {
      setBusy(false);
    }
  };

  const explanation: Record<ProAccountStatus, string> = {
    incomplete: l("Complétez votre dossier pour l'envoyer en vérification.", "Complete your file to send it for verification."),
    documents_submitted: l("Vos documents sont enregistrés. Terminez votre dossier pour l'envoyer en vérification.", "Your documents are saved. Finish your file to send it for verification."),
    pending_review: l("Votre dossier est complet. Il attend l'examen d'un membre de l'équipe NOHIVO.", "Your file is complete. It is waiting for a NOHIVO team member."),
    in_review: l("Un membre de l'équipe NOHIVO examine votre dossier en ce moment.", "A NOHIVO team member is reviewing your file right now."),
    approved: l("Votre profil est visible des clients NOHIVO, avec le badge vert Vérifié.", "Your profile is visible to NOHIVO clients, with the green Verified badge."),
    rejected: l("Votre dossier a été refusé. Corrigez-le puis renvoyez-le.", "Your file was rejected. Correct it, then send it again."),
    suspended: l("Votre compte est suspendu : il n'est plus visible des clients. Contactez le support NOHIVO.", "Your account is suspended: clients can no longer see it. Contact NOHIVO support."),
    disabled: l("Votre compte est désactivé. Contactez le support NOHIVO.", "Your account is disabled. Contact NOHIVO support."),
  };

  return (
    <section className="card space-y-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{l("Statut du compte", "Account status")}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-3 py-1 text-sm font-bold ring-1 ${proAccountTone(status)}`}>{proAccountLabel(status, lang)}</span>
            {status === "approved" && <VerifiedBadge />}
          </p>
        </div>
        {status === "approved" ? <BadgeCheck className="h-8 w-8 text-emerald-600" aria-hidden="true" />
          : blocked ? <Ban className="h-8 w-8 text-red-600" aria-hidden="true" />
          : status === "rejected" ? <ShieldAlert className="h-8 w-8 text-red-600" aria-hidden="true" />
          : null}
      </div>

      {!blocked && status !== "rejected" && (
        <ol className="grid grid-cols-5 gap-1.5" aria-label={l("Étapes de validation", "Approval steps")}>
          {PRO_ACCOUNT_PATH.map((s, i) => (
            <li key={s} className="space-y-1.5">
              <span className={`block h-1.5 rounded-full ${i <= index ? (index === PRO_ACCOUNT_PATH.length - 1 ? "bg-emerald-600" : "bg-gold-500") : "bg-slate-200"}`} />
              <span className={`block text-[11px] leading-tight ${i === index ? "font-bold text-ink" : "text-slate-500"}`}>{proAccountLabel(s, lang)}</span>
            </li>
          ))}
        </ol>
      )}

      <p className="text-sm text-slate-700">{explanation[status]}</p>

      {data.infoRequest && (
        <div className="rounded-2xl border border-gold-300 bg-gold-50 p-4 text-sm">
          <p className="flex items-center gap-2 font-bold text-gold-700"><FileWarning className="h-4 w-4" aria-hidden="true" />{l("NOHIVO vous demande des documents supplémentaires", "NOHIVO asks for additional documents")}</p>
          <p className="mt-2 whitespace-pre-line text-slate-800">{data.infoRequest.message}</p>
          {data.infoRequest.documents.length > 0 && (
            <ul className="mt-2 list-inside list-disc text-slate-700">
              {data.infoRequest.documents.map((d) => <li key={d}>{DOCUMENT_LABELS[d]?.[lang === "en" ? 1 : 0] ?? d}</li>)}
            </ul>
          )}
          <Link to={`${PRO_SIGNUP_PATH}?etape=documents`} className="mt-3 inline-flex font-semibold text-brand-700 hover:underline">{l("Ajouter mes documents", "Add my documents")}</Link>
        </div>
      )}

      {status === "rejected" && data.rejectionReason && <Alert>{data.rejectionReason}</Alert>}

      {!blocked && status !== "approved" && missing.length > 0 && (
        <div className="text-sm">
          <p className="font-semibold text-ink">{l("Il reste à compléter :", "Still to complete:")}</p>
          <ul className="mt-2 divide-y divide-slate-100 rounded-2xl border border-slate-200">
            {missing.map((k) => (
              <li key={k}>
                <Link to={`${PRO_SIGNUP_PATH}?etape=${ITEM_STEP[k]}`} className="flex items-center justify-between gap-3 px-4 py-3 font-medium text-brand-700 hover:bg-slate-50">
                  {itemLabel(k, lang)}<ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && <Alert>{error}</Alert>}
      {canSend && (
        <button type="button" className="btn-gold w-full sm:w-auto" disabled={busy} onClick={send}>
          {status === "rejected" || data.infoRequest ? l("Renvoyer mon dossier", "Send my file again") : l("Envoyer mon dossier en vérification", "Send my file for verification")}
        </button>
      )}
    </section>
  );
}

function Figure({ icon: Icon, label, value }: { icon: typeof Star; label: string; value: string }) {
  return (
    <div className="card p-4">
      <Icon className="h-5 w-5 text-gold-600" aria-hidden="true" />
      <p className="mt-2 font-display text-2xl font-extrabold text-ink">{value}</p>
      <p className="text-xs text-slate-500">{label}</p>
    </div>
  );
}

/**
 * A signed-in account with no professional profile: a HOME SERVICES candidate goes back to their file; anyone else
 * chooses between the WORKERS sign-up and the HOME SERVICES application (both in NOHIVO WORKERS, Romaric 2026-12-22).
 */
function ChooseProPath() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [candidate, setCandidate] = useState<boolean | null>(null);
  useEffect(() => {
    api.get<{ candidate: unknown }>("/care/me/candidate").then((r) => setCandidate(!!r.candidate)).catch(() => setCandidate(false));
  }, []);
  if (candidate === null) return <Spinner />;
  if (candidate) return <Navigate to="/pro/home-services" replace />;
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-3 px-4 py-10">
      <Link to={PRO_SIGNUP_PATH} className="card flex items-center justify-between gap-3 p-5 hover:border-brand-700">
        <span><span className="block font-display text-lg font-bold text-ink">{l("Professionnel WORKERS", "WORKERS professional")}</span>
          <span className="block text-sm text-slate-600">{l("Artisans, techniciens, indépendants", "Craftspeople, technicians, freelancers")}</span></span>
        <ArrowRight className="h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
      </Link>
      <Link to="/pro/home-services" className="card flex items-center justify-between gap-3 p-5 hover:border-brand-700">
        <span><span className="block font-display text-lg font-bold text-ink">HOME SERVICES</span>
          <span className="block text-sm text-slate-600">{l("Ménage, garde d'enfants, cuisine, jardin", "Housekeeping, childcare, cooking, garden")}</span></span>
        <ArrowRight className="h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
      </Link>
    </div>
  );
}

/** Home screen of NOHIVO PRO. */
export function ProHomePage() {
  const { user, loading } = useAuth();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [data, setData] = useState<HomeData | null>(null);
  const load = useCallback(() => api.get<HomeData>("/me/pro/home").then(setData).catch(() => setData({ profile: null })), []);
  useEffect(() => { if (user) load(); }, [user, load]);

  if (loading) return <Spinner />;
  if (!user) return <ProWelcome />;
  if (!data) return <Spinner />;
  if (!data.profile) {
    // The clients' app never creates professional accounts; everywhere else, NOHIVO WORKERS included, the guided sign-up opens.
    if (isClientApp()) return <div className="mx-auto max-w-2xl px-4 py-10"><ProSignupOnWeb /></div>;
    return <ChooseProPath />;
  }

  const p = data.profile;
  const c = data.counts!;
  const currency = data.month?.currency ?? data.wallet?.currency ?? "XAF";
  const initials = `${user.firstName[0] ?? ""}${user.lastName?.[0] ?? ""}`.toUpperCase();

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:py-10">
      <section className="flex items-center gap-4 rounded-3xl bg-gradient-to-br from-[#0b1d17] via-[#070a09] to-[#070a09] p-5 text-white ring-1 ring-gold-500/30">
        {data.avatarKey
          ? <img src={fileUrl(data.avatarKey)!} alt="" className="h-16 w-16 rounded-full object-cover ring-2 ring-gold-400" />
          : <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-800 font-bold text-gold-300 ring-2 ring-gold-400">{initials}</span>}
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-xl font-bold">{p.displayName}</p>
          <p className="mt-0.5 text-sm text-white/70">
            {l("Identifiant", "ID")} <span className="font-mono font-semibold text-gold-300">{data.memberId}</span>
          </p>
          {p.ratingCount > 0 && (
            <p className="mt-1 flex items-center gap-1 text-sm text-white/80">
              <Star className="h-4 w-4 fill-gold-400 text-gold-400" aria-hidden="true" />{p.ratingAvg.toFixed(1)} ({p.ratingCount})
            </p>
          )}
        </div>
        <Link to={`/p/${p.slug}`} className="rounded-full p-2 text-white/80 hover:bg-white/10 hover:text-gold-300" aria-label={l("Voir ma page publique", "View my public page")} title={l("Voir ma page publique", "View my public page")}>
          <Eye className="h-5 w-5" aria-hidden="true" />
        </Link>
      </section>

      <CallRingingCard compact />
      {!isBusinessKind(p.kind) && <MissionAlerts />}
      <AccountCard data={data} onChanged={load} />
      <CaseExplanation subject="pro" />
      {data.accountStatus === "approved" && <TrainingVideo kind="pro" />}

      <section aria-label={l("Mon activité", "My activity")} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Figure icon={ClipboardList} label={l("Nouvelles demandes", "New requests")} value={String(c.newRequests)} />
        <Figure icon={Wrench} label={l("Interventions en cours", "Jobs in progress")} value={String(c.activeJobs)} />
        <Figure icon={MessageCircle} label={l("Messages non lus", "Unread messages")} value={String(c.unreadMessages)} />
        <Figure icon={Wallet} label={l("Revenus du mois", "This month's earnings")} value={formatMoney(data.month?.revenueMinor ?? 0, currency, lang)} />
      </section>

      {isBusinessKind(p.kind) && (
        <Link to={businessSpace(p.kind)} className="card flex items-center justify-between border-gold-400 bg-gold-50 p-4 font-semibold text-brand-900 hover:border-gold-500">
          {p.kind === "restaurant" ? l("Commandes et menu", "Orders and menu") : l("Annonces et demandes", "Listings and requests")}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
