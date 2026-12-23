import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import {
  ArrowLeft, BadgeCheck, BarChart3, BedDouble, Box, Car, CheckCircle2, ChevronRight, Clock, CreditCard, GraduationCap, HandCoins, Landmark,
  MessageSquareWarning, Settings, Share2, ShieldCheck, Star, Store, Truck, Undo2, UserRound, Users, Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { BlueCheck, GoldCrown, VerifiedBadge } from "../components/ui";
import { MyReferrals } from "../components/MyReferrals";
import { useProChrome } from "../lib/proApp";
import { useRideChrome } from "../lib/rideApp";
import { PRO_SIGNUP_PATH } from "../lib/platform";
import { ITEM_STEP, type ProFileChecklist } from "../lib/proFile";
import { api, fileUrl, formatMoney } from "../lib/api";
import { useNameRules } from "../lib/names";
import { Avatar } from "../components/ProCard";
import { useAuth } from "../lib/auth";
import { appBase } from "../lib/appBase";
import { useI18n } from "../lib/i18n";
import type { User } from "../lib/types";

/** The member identifier, to give to the people one invites, and whether the account is active yet. */
function MemberIdCard({ user }: { user: User }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const active = !!user.activatedAt;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/inscription?parrain=${user.memberId}`;
  const until = user.partnerUntil ? new Date(user.partnerUntil) : null;
  const untilText = until ? until.toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "";

  const share = async () => {
    const text = l(`Rejoins NOHIVO avec mon identifiant ${user.memberId}`, `Join NOHIVO with my identifier ${user.memberId}`);
    try {
      if (navigator.share) return await navigator.share({ title: "NOHIVO", text, url: link });
      await navigator.clipboard.writeText(`${text} : ${link}`);
      setCopied(true);
    } catch {
      /* sharing cancelled */
    }
  };

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-slate-600">{l("Votre identifiant NOHIVO", "Your NOHIVO identifier")}</p>
          <p className="select-all font-mono text-2xl font-bold tracking-widest text-brand-900">{user.memberId}</p>
        </div>
        {active ? (
          <button type="button" className="btn-gold" onClick={share}>
            <Share2 className="h-4 w-4" aria-hidden="true" />{copied ? l("Lien copié", "Link copied") : l("Partager", "Share")}
          </button>
        ) : (
          <button type="button" className="btn-gold" aria-expanded={open} aria-controls="partner-steps" onClick={() => setOpen((o) => !o)}>
            <HandCoins className="h-4 w-4" aria-hidden="true" />{l("Parrainer", "Refer")}
          </button>
        )}
      </div>
      {active && (
        <p className="mt-3 text-sm text-slate-600">
          {l("Parrain : vous gagnez 3,5 % sur chaque course GO et livraison des chauffeurs et livreurs que vous avez invités, et sur les paiements des professionnels WORKERS que vous avez recommandés.", "Referrer: you earn 3.5% on every GO ride and delivery made by the drivers and couriers you invited, and on the payments of the WORKERS professionals you recommended.")}
        </p>
      )}
      {active && !user.partnerExempt && until && (
        until > new Date()
          ? <p className="mt-2 rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-900">
              {l(`Partenariat actif jusqu'au ${untilText}. Chaque course, achat ou commande ajoute 30 jours.`, `Partnership active until ${untilText}. Each ride, purchase or order adds 30 days.`)}
            </p>
          : <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
              {l(`Partenariat en pause depuis le ${untilText} : vous gardez votre équipe. Votre prochaine course, achat ou commande le relance.`, `Partnership on hold since ${untilText}: you keep your team. Your next ride, purchase or order brings it back.`)}
            </p>
      )}
      {!active && open && (
        <div id="partner-steps" className="mt-4 border-t border-slate-100 pt-4">
          <ol className="space-y-2 text-sm text-slate-700">
            <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-800 text-xs font-bold text-gold-300">1</span>{l("Faites votre première commande, par exemple une course NOHIVO GO.", "Place your first order, for example a NOHIVO GO ride.")}</li>
            <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-800 text-xs font-bold text-gold-300">2</span>{l("Votre identifiant devient actif : partagez-le avec vos amis.", "Your identifier becomes active: share it with your friends.")}</li>
            <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-800 text-xs font-bold text-gold-300">3</span>{l("Invitez des chauffeurs et des livreurs : gagnez 3,5 % sur chaque course GO et livraison qu'ils font.", "Invite drivers and couriers: earn 3.5% on every GO ride and delivery they make.")}</li>
          </ol>
          <Link to="/go" className="btn-primary mt-4 w-full sm:w-auto">{l("Commander une course GO", "Order a GO ride")}</Link>
        </div>
      )}
    </div>
  );
}

/** Verification state of the professional profile, with the green badge once approved. */
function ProVerificationStatus() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [c, setC] = useState<ProFileChecklist | null>(null);
  useEffect(() => { api.get<ProFileChecklist>("/me/pro/checklist").then(setC).catch(() => setC(null)); }, []);
  if (!c?.status) return null;
  if (c.status === "approved") {
    return (
      <div className="card flex flex-wrap items-center gap-3 border-emerald-300 p-5">
        <VerifiedBadge large />
        <span className="text-sm text-slate-600">{l("Votre profil professionnel est vérifié par NOHIVO.", "Your professional profile is verified by NOHIVO.")}</span>
      </div>
    );
  }
  const text = c.status === "pending"
    ? l("Dossier complet : vérification en cours par notre équipe.", "File complete: our team is reviewing it.")
    : c.missing.length
      ? l("Profil professionnel non vérifié : votre dossier est incomplet.", "Professional profile not verified: your file is incomplete.")
      : l("Profil professionnel non vérifié : envoyez votre dossier depuis votre espace pro.", "Professional profile not verified: send your file from your pro space.");
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
      <span className="flex items-center gap-2 text-slate-700"><BadgeCheck className="h-5 w-5 text-slate-300" aria-hidden="true" />{text}</span>
      {c.status !== "pending" && (
        <Link to={c.missing.length ? `${PRO_SIGNUP_PATH}?etape=${ITEM_STEP[c.missing[0]]}` : "/pro"} className="btn-gold">{l("Compléter mon dossier", "Complete my file")}</Link>
      )}
    </div>
  );
}


type AppKind = "nohivo" | "pro" | "ride" | "store" | "place" | "lingo" | "lingerie";
type Tile = { to: string; label: string; icon: LucideIcon; badge?: number };

/** One round icon with its name under it (Mon compte, Romaric 2026-12-20, in NOHIVO's green and gold). */
function TileLink({ tile, plain = false }: { tile: Tile; plain?: boolean }) {
  const Icon = tile.icon;
  return (
    <Link to={tile.to} className="flex flex-col items-center gap-1.5 rounded-xl px-1 py-2 text-center text-xs leading-tight text-ink hover:bg-brand-50">
      <span className={`relative flex h-12 w-12 items-center justify-center rounded-full ${plain ? "" : "bg-brand-50"} text-brand-700`}>
        <Icon className={plain ? "h-7 w-7" : "h-6 w-6"} aria-hidden="true" />
        {!!tile.badge && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-gold-400 px-1 text-[11px] font-bold text-brand-900">{tile.badge}</span>
        )}
      </span>
      <span>{tile.label}</span>
    </Link>
  );
}

function Block({ title, link, children, cols = 3 }: { title: string; link?: { to: string; label: string }; children: ReactNode; cols?: 3 | 4 }) {
  return (
    <section className="card p-3">
      <div className="mb-2 flex items-center justify-between border-b border-slate-100 px-1 pb-2">
        <h2 className="font-display text-base font-bold text-brand-900">{title}</h2>
        {link && <Link to={link.to} className="text-xs text-slate-500">{link.label} ›</Link>}
      </div>
      <div className={`grid gap-1 ${cols === 4 ? "grid-cols-4" : "grid-cols-3"}`}>{children}</div>
    </section>
  );
}

/** Counts of the client's NOHIVO STORE orders by step, and delivery prices waiting for payment. */
function useOrderSteps(enabled: boolean) {
  const [steps, setSteps] = useState({ toPay: 0, preparing: 0, shipping: 0, received: 0 });
  useEffect(() => {
    if (!enabled) return;
    Promise.all([
      api.get<{ orders: { status: string }[] }>("/store/orders").catch(() => ({ orders: [] })),
      api.get<{ quotes: { state: string }[] }>("/store/orders/delivery-quotes").catch(() => ({ quotes: [] })),
    ]).then(([o, q]) => {
      const n = (list: string[]) => o.orders.filter((x) => list.includes(x.status)).length;
      setSteps({
        toPay: q.quotes.filter((x) => x.state === "quoted").length,
        preparing: n(["paid", "confirmed", "prepared", "invoiced"]),
        shipping: n(["shipping"]),
        received: n(["delivered", "received"]),
      });
    });
  }, [enabled]);
  return steps;
}

/**
 * Mon compte (Romaric, 2026-12-20): what the person has (wallet, member card, orders, referees, earnings) as round icons,
 * in NOHIVO's green and gold. Who they are (name, photo) and every setting stay in Paramètres.
 */
export function AccountPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user } = useAuth();
  const { rules } = useNameRules();
  const { pathname, hash } = useLocation();
  const base = appBase(pathname);
  const ride = useRideChrome();
  const pro = useProChrome() && !ride;
  const app: AppKind = base === "/lingerie" ? "lingerie" : base === "/store" ? "store" : base === "/place" ? "place" : pathname.startsWith("/lingo") ? "lingo" : ride ? "ride" : pro ? "pro" : "nohivo";
  const root = app === "lingo" ? "/lingo" : base;
  const u = user!;
  const isPro = rules?.rule === "pro";
  const [wallet, setWallet] = useState<{ currency: string; balanceMinor: number; totalMinor?: number } | null>(null);
  const [referees, setReferees] = useState<number | null>(null);
  useEffect(() => {
    api.get<{ wallets: { currency: string; balanceMinor: number; totalMinor?: number }[] }>("/me/wallet").then((r) => setWallet(r.wallets[0] ?? null)).catch(() => setWallet(null));
    api.get<{ referees: unknown[] }>("/me/referrals").then((r) => setReferees(r.referees.length)).catch(() => setReferees(null));
  }, []);
  const steps = useOrderSteps(app === "nohivo");
  const screen = hash.slice(1);
  useEffect(() => { window.scrollTo(0, 0); }, [screen]);
  const name = `${u.firstName} ${u.lastName}`;
  const walletPath = `${root}/portefeuille`;

  // Screens opened from a tile: referees and member card.
  if ((screen === "filleuls" || screen === "carte") && app !== "lingo") {
    return (
      <div className="mx-auto max-w-xl px-4 py-6">
        <div className="mb-5 flex items-center gap-2">
          <Link to={`${root}/compte`} aria-label={l("Retour", "Back")} className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-slate-100">
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
          <h1 className="font-display text-2xl font-bold text-ink">{screen === "filleuls" ? l("Mes filleuls", "My referees") : l("Carte de membre", "Member card")}</h1>
        </div>
        {screen === "filleuls" ? <div className="card p-5"><MyReferrals /></div> : <MemberIdCard user={u} />}
      </div>
    );
  }

  const until = u.partnerUntil ? new Date(u.partnerUntil) : null;
  const orders: Tile[] = [
    { to: "/boutique/commandes", label: l("À payer", "To pay"), icon: Clock, badge: steps.toPay },
    { to: "/boutique/commandes", label: l("En préparation", "Preparing"), icon: Box, badge: steps.preparing },
    { to: "/boutique/commandes", label: l("En livraison", "On the way"), icon: Truck, badge: steps.shipping },
    { to: "/boutique/commandes", label: l("Reçues", "Received"), icon: CheckCircle2, badge: steps.received },
  ];
  const appTiles: Record<AppKind, { title: string; tiles: Tile[] } | null> = {
    nohivo: null,
    pro: { title: l("Mon activité", "My work"), tiles: [
      { to: "/demandes?vue=pro", label: l("Mes interventions", "My jobs"), icon: Box },
      { to: "/pro/revenus", label: l("Revenus", "Earnings"), icon: BarChart3 },
      { to: "/pro/reputation", label: l("Réputation", "Reputation"), icon: Star },
      { to: "/pro/profil", label: l("Profil pro", "Pro profile"), icon: UserRound },
    ] },
    ride: { title: l("Mon activité", "My work"), tiles: [
      { to: "/ride", label: l("Courses, abonnement et documents", "Rides, subscription and documents"), icon: Car },
    ] },
    store: { title: l("Mon activité", "My work"), tiles: [
      { to: "/store", label: l("Commandes à fournir", "Orders to supply"), icon: Store },
      { to: "/store/produits", label: l("Mes produits", "My products"), icon: Box },
    ] },
    lingerie: { title: l("Mon activité", "My work"), tiles: [
      { to: "/lingerie", label: l("Commandes à fournir", "Orders to supply"), icon: Store },
      { to: "/lingerie/publier", label: l("Mes articles", "My articles"), icon: Box },
    ] },
    place: { title: l("Mon activité", "My work"), tiles: [
      { to: "/place/reservations", label: l("Réservations", "Bookings"), icon: BedDouble },
      { to: "/place/finances", label: l("Finances", "Finances"), icon: BarChart3 },
    ] },
    // NOHIVO LINGO is strictly the language teacher's interface (Romaric, 2026-12-21 : « Les termes comme devenu
    // Partenaires et autres ne doivent pas exister, c'est totalement l'interface du professeur »).
    lingo: { title: l("Mon activité", "My work"), tiles: [
      { to: "/lingo/cours", label: l("Cours reçus", "Lessons received"), icon: GraduationCap },
      { to: "/lingo", label: l("Ma fiche", "My profile"), icon: UserRound },
      { to: walletPath, label: l("Mes gains", "My earnings"), icon: BarChart3 },
    ] },
  };
  const network: Tile[] = [
    { to: walletPath, label: l("Mes gains", "My earnings"), icon: BarChart3 },
    { to: `${root}/compte#filleuls`, label: l("Mes filleuls", "My referees"), icon: Users, badge: referees ?? undefined },
    { to: `${root}/compte#carte`, label: l("Partager mon code", "Share my code"), icon: Share2 },
    { to: `${root}/compte#carte`, label: l("Partenariat", "Partnership"), icon: HandCoins },
  ];
  const lingo = app === "lingo";
  const account: Tile[] = [
    { to: walletPath, label: l("Portefeuille", "Wallet"), icon: Wallet },
    ...(lingo ? [] : [{ to: `${root}/compte#carte`, label: l("Carte de membre", "Member card"), icon: CreditCard }]),
    { to: `${root}/parametres#double-verification`, label: l("Sécurité du compte", "Account security"), icon: ShieldCheck },
    { to: walletPath, label: l("Comptes de retrait", "Payout accounts"), icon: Landmark },
    ...(app === "nohivo" ? [
      { to: "/mes-remboursements", label: l("Remboursements", "Refunds"), icon: Undo2 },
      { to: "/courses", label: l("Courses et livraisons", "Rides and deliveries"), icon: Car },
      { to: "/mes-plaintes", label: l("Avis et réclamations", "Reviews and complaints"), icon: MessageSquareWarning },
    ] : []),
  ];
  const extra = appTiles[app];

  return (
    <div className="mx-auto max-w-xl pb-8">
      <div className="bg-brand-800 px-4 pb-12 pt-6 text-white">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="rounded-full ring-2 ring-gold-400"><Avatar name={name} src={fileUrl(u.avatarKey)} size="h-14 w-14 text-lg" /></span>
            <div className="min-w-0">
              <p className="flex items-center gap-1 truncate font-display text-lg font-bold">{name}{u.blueBadge && <BlueCheck />}{u.meritCrown && <GoldCrown />}</p>
              <p className="font-mono text-xs tracking-widest text-gold-300">{u.memberId}</p>
            </div>
          </div>
          <Link to={`${root}/parametres`} aria-label={l("Paramètres", "Settings")} className="flex h-11 w-11 items-center justify-center rounded-full text-gold-300 hover:bg-white/10">
            <Settings className="h-6 w-6" aria-hidden="true" />
          </Link>
        </div>
      </div>
      <div className="-mt-9 space-y-3 px-3">
        <Link to={walletPath} className="flex items-center justify-between gap-3 rounded-2xl bg-gradient-to-br from-gold-300 via-gold-400 to-gold-600 p-4 text-brand-900 shadow-md">
          <span className="min-w-0">
            <span className="block text-[11px] font-semibold uppercase tracking-widest opacity-80">{l("Carte de membre NOHIVO", "NOHIVO member card")}</span>
            <span className="block font-mono text-lg font-bold tracking-wider">{u.memberId}</span>
            {until && !u.partnerExempt && !lingo && (
              <span className="block text-xs">{until > new Date()
                ? l(`Parrain actif jusqu'au ${until.toLocaleDateString("fr-FR")}`, `Referrer until ${until.toLocaleDateString("en-GB")}`)
                : l("Parrainage en pause", "Referrals on hold")}</span>
            )}
          </span>
          <span className="shrink-0 text-right">
            <span className="block text-[11px] font-semibold uppercase tracking-widest opacity-80">{l("Portefeuille", "Wallet")}</span>
            <span className="block text-lg font-bold">{wallet ? formatMoney(wallet.totalMinor ?? wallet.balanceMinor, wallet.currency, lang) : "…"}</span>
          </span>
        </Link>
        {/* NOHIVO is the clients' interface only: the pro file lives in NOHIVO WORKERS (Romaric, 2026-12-22). */}
        {app === "pro" && u.roles.includes("pro") && isPro && <ProVerificationStatus />}
        {app === "nohivo" && (
          <Block title={l("Mes commandes", "My orders")} link={{ to: "/boutique/commandes", label: l("Toutes les commandes", "All orders") }} cols={4}>
            {orders.map((t) => <TileLink key={t.label} tile={t} plain />)}
          </Block>
        )}
        {extra && <Block title={extra.title}>{extra.tiles.map((t) => <TileLink key={t.label} tile={t} />)}</Block>}
        {!lingo && <Block title={l("Mon réseau et mes gains", "My network and earnings")}>{network.map((t) => <TileLink key={t.label} tile={t} />)}</Block>}
        <Block title={l("Mon compte", "My account")}>{account.map((t) => <TileLink key={t.label} tile={t} />)}</Block>
        <Link to={`${root}/parametres`} className="card flex items-center gap-3 p-4 hover:border-brand-300">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-800 text-gold-300"><Settings className="h-5 w-5" aria-hidden="true" /></span>
          <span className="min-w-0 flex-1 font-semibold text-ink">{l("Paramètres", "Settings")}<span className="block text-sm font-normal text-slate-600">{l("Nom, photo, sécurité, langue", "Name, photo, security, language")}</span></span>
          <ChevronRight className="h-5 w-5 text-slate-400" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
