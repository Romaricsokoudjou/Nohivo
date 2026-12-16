import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useNavigate, useParams, useSearchParams } from "react-router";
import { BadgeCheck, BedDouble, Bell, CalendarCheck, Home, Hotel, LayoutDashboard, Menu, MessageSquareWarning, Phone, Users, Wallet } from "lucide-react";
import { Logo } from "../../components/Logo";
import { MobileMenu, type MenuItem } from "../../components/MobileMenu";
import { ScrollToTop } from "../../components/ScrollToTop";
import { InstallHint } from "../../components/InstallHint";
import { Alert, Spinner } from "../../components/ui";
import { isPayoutPending, PayoutCodeBox, type PayoutPending } from "../../components/PayoutCode";
import { CalendarManager, ConditionsForm, PhotosManager, UnitsManager, useManaged } from "../../components/place/ManageEstablishment";
import { api, formatMoney, qs, toMinor } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useAppInstallMetadata } from "../../lib/proApp";
import { ESTABLISHMENT_STATUS, formatDay, tx, usePlaceAction, type PlacePage } from "../../lib/place";
import { EstablishmentView, StayBadge, StayProgress } from "./Place";

/**
 * NOHIVO PLACE: the owners' application (/place), with its own frame, logo and install icon.
 * NOHIVO creates the owner's account and sets up the establishment; the owner then manages rooms, photos, prices,
 * blocked dates, bookings, stays in progress and earnings (withdrawals only). The account is the NOHIVO account.
 */

interface OwnEstablishment { id: string; code: string; name: string; status: string; currency: string; city: string }

export function PlaceLayout() {
  const { user, logout } = useAuth();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const navigate = useNavigate();
  useAppInstallMetadata("place");
  const [open, setOpen] = useState(false);
  const menuEntry = useRef(false);
  const openMenu = () => { window.history.pushState({ ...window.history.state, nohivoMenu: true }, ""); menuEntry.current = true; setOpen(true); };
  const closeMenu = useCallback(() => { setOpen(false); if (menuEntry.current) { menuEntry.current = false; window.history.back(); } }, []);
  const leaveMenu = useCallback(() => { menuEntry.current = false; setOpen(false); }, []);
  useEffect(() => {
    const onPop = () => { if (menuEntry.current) { menuEntry.current = false; setOpen(false); } };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const [own, setOwn] = useState<OwnEstablishment[] | null>(null);
  useEffect(() => {
    if (!user) { setOwn(null); return; }
    api.get<{ establishments: OwnEstablishment[] }>("/me/place/manage").then((r) => setOwn(r.establishments)).catch(() => setOwn([]));
  }, [user]);
  const menuItems: MenuItem[] = [
    { to: "/place", label: l("Tableau de bord", "Dashboard"), icon: LayoutDashboard, end: true },
    { to: "/place/reservations", label: l("Clients et réservations", "Guests and bookings"), icon: Users },
    { to: "/place/sejours", label: l("Séjours en cours", "Stays in progress"), icon: CalendarCheck },
    ...(own ?? []).map((e) => ({ to: `/place/etablissement/${e.id}`, label: e.name, icon: Hotel })),
    { to: "/place/finances", label: l("Revenus et retraits", "Earnings and withdrawals"), icon: Wallet },
    { to: "/place/reclamations", label: l("Réclamations et avis", "Complaints and reviews"), icon: MessageSquareWarning },
    { to: "/", label: "NOHIVO", icon: Home, end: true },
  ];
  const link = ({ isActive }: { isActive: boolean }) => (isActive ? "text-gold-300" : "text-white/80 hover:text-gold-300");
  const tab = ({ isActive }: { isActive: boolean }) => `flex flex-col items-center gap-0.5 px-3 py-1 text-[0.7rem] font-semibold ${isActive ? "text-gold-300" : "text-white/70"}`;
  const owner = [user?.firstName, user?.lastName].filter(Boolean).join(" ");
  const main = own?.[0];
  return (
    <div className={`min-h-screen bg-ivory sm:pb-0 ${user ? "pb-20" : ""}`}>
      <ScrollToTop />
      <header className="sticky top-0 z-30 bg-[#070a09] text-white" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Link to="/place" aria-label="NOHIVO PLACE"><Logo light place /></Link>
          {user && (
            <nav className="hidden items-center gap-6 text-sm font-semibold md:flex">
              <NavLink to="/place" end className={link}>{l("Tableau de bord", "Dashboard")}</NavLink>
              <NavLink to="/place/reservations" className={link}>{l("Réservations", "Bookings")}</NavLink>
              <NavLink to="/place/sejours" className={link}>{l("Séjours", "Stays")}</NavLink>
              <NavLink to="/place/finances" className={link}>{l("Revenus", "Earnings")}</NavLink>
            </nav>
          )}
          <div className="flex items-center gap-2">
            {user ? (
              <>
                <Link to="/notifications" className="rounded-full p-2 text-white/80 hover:bg-white/10" aria-label="Notifications"><Bell className="h-5 w-5" aria-hidden="true" /></Link>
                <Link to="/place/compte" aria-label={l("Mon compte", "My account")} className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-800 text-xs font-bold text-gold-300 ring-2 ring-gold-300/60">
                  {(user.firstName[0] ?? "").toUpperCase()}{(user.lastName?.[0] ?? "").toUpperCase()}
                </Link>
              </>
            ) : (
              <Link to="/connexion?next=/place" className="rounded-full bg-gradient-to-b from-gold-300 to-gold-500 px-4 py-2 text-sm font-bold text-[#070a09]">{l("Se connecter", "Sign in")}</Link>
            )}
            <button className="rounded-full p-2 text-white hover:bg-white/10" onClick={openMenu} aria-label="Menu" aria-expanded={open}><Menu className="h-6 w-6" aria-hidden="true" /></button>
          </div>
        </div>
        {user && (
          <div className="border-t border-white/10">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
              <BadgeCheck className="h-4 w-4 shrink-0 text-gold-300" aria-hidden="true" />
              <span className="font-semibold text-white">{owner}</span>
              {user.memberId && <span className="text-white/60">{user.memberId}</span>}
              <span className="text-white/60">{own === null ? "" : own.length === 0 ? l("Aucun établissement", "No property") : own.length === 1 && main ? `${main.name} · ${main.code}` : l(`${own.length} établissements`, `${own.length} properties`)}</span>
              {main && own?.length === 1 && main.status !== "verified" && <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${ESTABLISHMENT_STATUS[main.status]?.tone}`}>{tx(lang, ESTABLISHMENT_STATUS[main.status]?.t ?? { fr: main.status, en: main.status })}</span>}
            </div>
          </div>
        )}
      </header>
      <MobileMenu open={open} items={menuItems} onClose={closeMenu} onLeave={leaveMenu} signedIn={!!user} showRegister={false} place always settingsPath="/place/parametres" accountPath="/place/compte"
        onLogout={async () => { leaveMenu(); await logout(); navigate("/place", { replace: true }); }} />
      <main className="mx-auto max-w-6xl px-4 py-6"><Outlet context={own} /></main>
      {user && <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-white/10 bg-[#070a09] pt-2 sm:hidden"
        style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }} aria-label="NOHIVO PLACE">
        <NavLink to="/place" end className={tab}><LayoutDashboard className="h-5 w-5" aria-hidden="true" />{l("Accueil", "Home")}</NavLink>
        <NavLink to="/place/reservations" className={tab}><Users className="h-5 w-5" aria-hidden="true" />{l("Clients", "Guests")}</NavLink>
        <NavLink to="/place/sejours" className={tab}><CalendarCheck className="h-5 w-5" aria-hidden="true" />{l("Séjours", "Stays")}</NavLink>
        <NavLink to="/place/finances" className={tab}><Wallet className="h-5 w-5" aria-hidden="true" />{l("Revenus", "Earnings")}</NavLink>
      </nav>}
      <InstallHint app="place" />
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 font-display text-xl font-extrabold leading-tight">{value}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

interface Mini { id: string; reference: string; guestName: string; unitName: string; guests: number; status: string; state?: string; checkinAt?: string; checkoutAt?: string; checkout?: string; establishmentName: string }
interface Overview {
  establishments: OwnEstablishment[];
  counts: { bookings: number; clients: number; present: number; upcoming: number };
  money: { currency: string; revenueMinor: number; commissionMinor: number; netMinor: number; heldMinor: number }[];
  occupancy: { past30: number; next30: number };
  wallet: { currency: string; availableMinor: number; withdrawnMinor: number; pendingWithdrawalMinor: number }[];
  arrivals: Mini[]; departures: Mini[]; inStay: Mini[];
}

function Welcome() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  return (
    <div className="mx-auto max-w-lg space-y-4 py-8 text-center">
      <BedDouble className="mx-auto h-12 w-12 text-gold-500" aria-hidden="true" />
      <h1 className="font-display text-3xl font-extrabold">{l("Votre hôtel sur NOHIVO", "Your hotel on NOHIVO")}</h1>
      <p className="text-slate-600">{l("Hôtels, résidences, appartements meublés, villas : NOHIVO crée votre espace gratuitement, sans abonnement. Vous gérez vos chambres, vos réservations et vos revenus.",
        "Hotels, residences, furnished flats, villas: NOHIVO sets up your space for free, with no subscription. You manage your rooms, bookings and earnings.")}</p>
      <Link to="/connexion?next=/place" className="btn-primary inline-flex">{l("Se connecter", "Sign in")}</Link>
    </div>
  );
}

export function PlaceOwnerHome() {
  const { user, loading } = useAuth();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [data, setData] = useState<Overview | null>(null);
  const [establishment, setEstablishment] = useState("");
  useEffect(() => {
    if (!user) return;
    setData(null);
    api.get<Overview>(`/me/place/owner/overview${qs({ establishment: establishment || undefined })}`).then(setData).catch(() => setData(null));
  }, [user, establishment]);
  if (loading) return <Spinner />;
  if (!user) return <Welcome />;
  if (!data) return <Spinner />;
  if (!data.establishments.length) return (
    <div className="mx-auto max-w-lg space-y-3 py-8 text-center">
      <h1 className="font-display text-2xl font-extrabold">{l("Pas encore d'établissement", "No property yet")}</h1>
      <p className="text-slate-600">{l("NOHIVO installe votre établissement pour vous, gratuitement. Contactez l'équipe NOHIVO : votre fiche apparaîtra ici dès qu'elle sera créée.",
        "NOHIVO sets up your property for you, for free. Contact the NOHIVO team: your listing will show here as soon as it is created.")}</p>
    </div>
  );
  const m = data.money[0];
  const w = data.wallet.find((x) => x.currency === (m?.currency ?? data.establishments[0].currency));
  const cur = m?.currency ?? data.establishments[0].currency;
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-extrabold">{l("Tableau de bord", "Dashboard")}</h1>
        {data.establishments.length > 1 && (
          <select className="input max-w-xs" value={establishment} onChange={(e) => setEstablishment(e.target.value)}>
            <option value="">{l("Tous mes établissements", "All my properties")}</option>
            {data.establishments.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        )}
      </div>
      {data.establishments.filter((e) => e.status !== "verified").map((e) => (
        <Alert key={e.id} kind="info">{e.name} : {tx(lang, ESTABLISHMENT_STATUS[e.status]?.t ?? { fr: e.status, en: e.status })}.
          {e.status === "pending" ? l(" NOHIVO vérifie votre fiche avant de la publier.", " NOHIVO checks your listing before publishing it.") : ""}</Alert>
      ))}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={l("Solde disponible", "Available balance")} value={formatMoney(w?.availableMinor ?? 0, cur, lang)} sub={<Link to="/place/finances" className="font-semibold text-brand-700">{l("Retirer", "Withdraw")}</Link>} />
        <Stat label={l("Revenus nets", "Net earnings")} value={formatMoney(m?.netMinor ?? 0, cur, lang)} sub={l(`dont ${formatMoney(m?.heldMinor ?? 0, cur, lang)} en attente`, `${formatMoney(m?.heldMinor ?? 0, cur, lang)} waiting`)} />
        <Stat label={l("Revenus générés", "Revenue")} value={formatMoney(m?.revenueMinor ?? 0, cur, lang)} sub={l(`Commission NOHIVO ${formatMoney(m?.commissionMinor ?? 0, cur, lang)}`, `NOHIVO commission ${formatMoney(m?.commissionMinor ?? 0, cur, lang)}`)} />
        <Stat label={l("Taux d'occupation", "Occupancy")} value={pct(data.occupancy.past30)} sub={l(`30 prochains jours : ${pct(data.occupancy.next30)}`, `next 30 days: ${pct(data.occupancy.next30)}`)} />
        <Stat label={l("Réservations", "Bookings")} value={data.counts.bookings} sub={l(`${data.counts.upcoming} à venir`, `${data.counts.upcoming} upcoming`)} />
        <Stat label={l("Clients", "Guests")} value={data.counts.clients} sub={l(`${data.counts.present} présents`, `${data.counts.present} staying now`)} />
        <Stat label={l("Arrivées aujourd'hui", "Arrivals today")} value={data.arrivals.length} />
        <Stat label={l("Départs aujourd'hui", "Departures today")} value={data.departures.length} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <MiniList title={l("Arrivées prévues aujourd'hui", "Arrivals today")} rows={data.arrivals} empty={l("Aucune arrivée aujourd'hui.", "No arrivals today.")} />
        <MiniList title={l("Départs prévus aujourd'hui", "Departures today")} rows={data.departures} empty={l("Aucun départ aujourd'hui.", "No departures today.")} />
      </div>
      <section className="space-y-2">
        <div className="flex items-center justify-between"><h2 className="font-display text-lg font-extrabold">{l("Séjours en cours", "Stays in progress")}</h2>
          <Link to="/place/sejours" className="text-sm font-semibold text-brand-700">{l("Tout voir", "See all")}</Link></div>
        {data.inStay.length === 0 ? <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-center text-sm text-slate-600">{l("Aucun client en séjour.", "No guests staying.")}</p>
          : data.inStay.slice(0, 6).map((s) => <StayCard key={s.id} s={s} />)}
      </section>
    </div>
  );
}

function MiniList({ title, rows, empty }: { title: string; rows: Mini[]; empty: string }) {
  const { lang } = useI18n();
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3.5">
      <h2 className="mb-2 font-display font-extrabold">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-slate-500">{empty}</p> : (
        <ul className="divide-y divide-slate-100">
          {rows.map((r) => (
            <li key={r.id}><Link to={`/place/reservations/${r.id}`} className="flex justify-between gap-2 py-2 text-sm">
              <span><b>{r.guestName}</b> · {r.unitName}<span className="block text-xs text-slate-500">{r.reference} · {lang === "en" ? `${r.guests} guest(s)` : `${r.guests} pers.`}</span></span>
              <span className="text-xs text-slate-500">{new Date(r.checkinAt ?? r.checkoutAt ?? "").toLocaleTimeString(lang === "en" ? "en-GB" : "fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
            </Link></li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StayCard({ s }: { s: Mini }) {
  const { lang } = useI18n();
  return (
    <Link to={`/place/reservations/${s.id}`} className="block space-y-2 rounded-2xl border border-slate-200 bg-white p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span><b>{s.guestName}</b> · {s.unitName}<span className="block text-xs text-slate-500">{s.reference} · {s.establishmentName}{s.checkout ? ` · ${lang === "en" ? "leaves" : "départ"} ${formatDay(s.checkout, lang)}` : ""}</span></span>
        {s.state && <StayBadge state={s.state} />}
      </div>
      {s.checkinAt && s.checkoutAt && <StayProgress checkinAt={s.checkinAt} checkoutAt={s.checkoutAt} state={s.state ?? "in_stay"} />}
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* Guests and bookings                                                 */
/* ------------------------------------------------------------------ */

interface OwnerBooking { id: string; reference: string; status: string; state: string; progress: number; payoutState: string; guestName: string; guestPhone: string | null;
  unitName: string; checkin: string; checkout: string; nights: number; guests: number; totalMinor: number; refundedMinor: number; commissionMinor: number; ownerMinor: number;
  currency: string; checkinAt: string; checkoutAt: string; establishmentName: string }

export function PlaceOwnerBookings({ view: fixed }: { view?: string }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [params, setParams] = useSearchParams();
  const view = fixed ?? params.get("vue") ?? "upcoming";
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<OwnerBooking[] | null>(null);
  useEffect(() => {
    setRows(null);
    const t = setTimeout(() => api.get<{ bookings: OwnerBooking[] }>(`/me/place/owner/bookings${qs({ view, q: q || undefined })}`).then((r) => setRows(r.bookings)).catch(() => setRows([])), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [view, q]);
  const views: [string, string][] = [["upcoming", l("À venir", "Upcoming")], ["arrivals", l("Arrivées", "Arrivals")], ["in_stay", l("En séjour", "Staying")],
    ["departures", l("Départs", "Departures")], ["finished", l("Terminées", "Finished")], ["cancelled", l("Annulées", "Cancelled")], ["all", l("Toutes", "All")]];
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-extrabold">{fixed === "in_stay" ? l("Séjours en cours", "Stays in progress") : l("Clients et réservations", "Guests and bookings")}</h1>
      {!fixed && (
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          {views.map(([k, label]) => <button key={k} type="button" onClick={() => setParams({ vue: k })}
            className={`h-9 shrink-0 rounded-full border px-4 text-sm font-semibold ${view === k ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}>{label}</button>)}
        </div>
      )}
      {!fixed && <input className="input max-w-sm" placeholder={l("Référence NP-… ou nom du client", "NP-… reference or guest name")} value={q} onChange={(e) => setQ(e.target.value)} />}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">{l("Rien ici pour le moment.", "Nothing here yet.")}</p> : (
        <div className="space-y-2.5">
          {rows.map((b) => (
            <Link key={b.id} to={`/place/reservations/${b.id}`} className="block space-y-2 rounded-2xl border border-slate-200 bg-white p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span><b>{b.guestName}</b> · {b.unitName}<span className="block text-xs text-slate-500">{b.reference} · {formatDay(b.checkin, lang)} → {formatDay(b.checkout, lang)} · {l(`${b.nights} nuit(s), ${b.guests} pers.`, `${b.nights} night(s), ${b.guests} guest(s)`)}</span></span>
                <span className="text-right"><StayBadge state={b.state} /><span className="mt-1 block text-sm font-bold">{formatMoney(b.totalMinor - b.refundedMinor, b.currency, lang)}</span></span>
              </div>
              {["in_stay", "departing", "arrival_expected"].includes(b.state) && <StayProgress checkinAt={b.checkinAt} checkoutAt={b.checkoutAt} state={b.state} />}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export const PlaceOwnerStays = () => <PlaceOwnerBookings view="in_stay" />;

interface OwnerBookingDetail extends OwnerBooking { note: string | null; nightly: { date: string; priceMinor: number }[]; stayFeeMinor: number; commissionBp: number;
  releaseAt: string; releasedAt: string | null; cancelReason: string | null; cancelledBy: string | null; establishmentId: string }

export function PlaceOwnerBooking() {
  const { id = "" } = useParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [b, setB] = useState<OwnerBookingDetail | null>(null);
  const [reason, setReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const { msg, busy, run } = usePlaceAction();
  const load = () => api.get<{ booking: OwnerBookingDetail }>(`/me/place/owner/bookings/${id}`).then((r) => setB(r.booking));
  useEffect(() => { run(load); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!b) return msg ? <Alert>{msg.text}</Alert> : <Spinner />;
  const act = (path: string, ok: string, body: object = {}) => run(async () => { await api.post(`/me/place/owner/bookings/${id}/${path}`, body); await load(); }, ok);
  const started = Date.now() >= new Date(b.checkinAt).getTime();
  const payout: Record<string, string> = { held: l("En attente de validation", "Waiting for validation"), released: l("Disponible au retrait", "Available to withdraw"), refunded: l("Remboursé au client", "Refunded to the guest") };
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to="/place/reservations" className="text-sm font-semibold text-brand-700">← {l("Réservations", "Bookings")}</Link>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h1 className="font-display text-xl font-extrabold">{b.guestName}</h1><p className="text-sm text-slate-600">{b.reference} · {b.establishmentName}</p></div>
          <StayBadge state={b.state} />
        </div>
        <p className="text-sm">{b.unitName} · {l(`${b.guests} pers.`, `${b.guests} guest(s)`)}</p>
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-sm">
          <div><span className="block text-xs text-slate-500">{l("Arrivée", "Check-in")}</span><b>{formatDay(b.checkin, lang, true)}</b></div>
          <div><span className="block text-xs text-slate-500">{l("Départ", "Check-out")}</span><b>{formatDay(b.checkout, lang, true)}</b></div>
        </div>
        {["arrival_expected", "in_stay", "departing", "finished"].includes(b.state) && <StayProgress checkinAt={b.checkinAt} checkoutAt={b.checkoutAt} state={b.state} />}
        {b.guestPhone && <a href={`tel:${b.guestPhone}`} className="flex items-center gap-1.5 text-sm font-semibold text-brand-700"><Phone className="h-4 w-4" aria-hidden="true" />{b.guestPhone}</a>}
        {b.note && <p className="rounded-xl bg-gold-50 p-3 text-sm">{b.note}</p>}
        {b.cancelReason && <p className="text-sm text-red-700">{l("Annulation", "Cancellation")} : {b.cancelReason}</p>}
      </div>
      <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-4 text-sm">
        <div className="flex justify-between"><span>{l("Payé par le client", "Paid by the guest")}</span><b>{formatMoney(b.totalMinor, b.currency, lang)}</b></div>
        {b.refundedMinor > 0 && <div className="flex justify-between"><span>{l("Remboursé au client", "Refunded to the guest")}</span><span>− {formatMoney(b.refundedMinor, b.currency, lang)}</span></div>}
        <div className="flex justify-between"><span>{l(`Commission NOHIVO (${b.commissionBp / 100} %)`, `NOHIVO commission (${b.commissionBp / 100} %)`)}</span><span>− {formatMoney(b.commissionMinor, b.currency, lang)}</span></div>
        <div className="flex justify-between border-t border-slate-100 pt-1.5 text-base"><span className="font-bold">{l("Votre revenu", "Your earnings")}</span><b>{formatMoney(b.ownerMinor, b.currency, lang)}</b></div>
        <p className="text-xs text-slate-500">{payout[b.payoutState]}{b.payoutState === "held" ? ` · ${l("prévu le", "due on")} ${new Date(b.releaseAt).toLocaleString(lang === "en" ? "en-GB" : "fr-FR", { dateStyle: "medium", timeStyle: "short" })}` : ""}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {b.status === "confirmed" && Date.now() >= new Date(b.checkinAt).getTime() - 86400000 && <button className="btn-primary" disabled={busy} onClick={() => act("arrived", l("Arrivée enregistrée.", "Arrival recorded."))}>{l("Client arrivé", "Guest arrived")}</button>}
        {["confirmed", "checked_in"].includes(b.status) && started && <button className="btn-outline" disabled={busy} onClick={() => act("left", l("Départ enregistré.", "Departure recorded."))}>{l("Client parti", "Guest left")}</button>}
        {b.status === "confirmed" && started && <button className="btn-outline" disabled={busy} onClick={() => confirm(l("Le client n'est pas venu ?", "The guest did not come?")) && act("no-show", l("Enregistré.", "Recorded."))}>{l("Client non venu", "No-show")}</button>}
        {b.status === "confirmed" && !started && !cancelling && <button className="text-sm font-semibold text-red-700" onClick={() => setCancelling(true)}>{l("Annuler la réservation", "Cancel the booking")}</button>}
      </div>
      {cancelling && (
        <div className="space-y-2 rounded-2xl border border-red-200 bg-white p-4">
          <p className="text-sm">{l("Le client sera remboursé en entier.", "The guest will be fully refunded.")}</p>
          <textarea className="input min-h-16" placeholder={l("Raison (envoyée au client)", "Reason (sent to the guest)")} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <button className="btn-outline flex-1" onClick={() => setCancelling(false)}>{l("Garder", "Keep")}</button>
            <button className="btn-danger flex-1" disabled={busy || reason.trim().length < 3} onClick={() => act("cancel", l("Annulée et remboursée.", "Cancelled and refunded."), { reason }).then(() => setCancelling(false))}>{l("Annuler", "Cancel")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Establishment                                                       */
/* ------------------------------------------------------------------ */

export function PlaceOwnerEstablishment() {
  const { id = "" } = useParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const managed = useManaged(id);
  const [tab, setTab] = useState("logements");
  const [preview, setPreview] = useState<PlacePage | null>(null);
  useEffect(() => { if (tab === "apercu") api.get<PlacePage>(`/me/place/manage/${id}/preview`).then(setPreview); }, [tab, id, managed.data]);
  if (managed.error) return <Alert>{managed.error === "place_suspended" ? l("Votre établissement est suspendu. Contactez NOHIVO.", "Your property is suspended. Contact NOHIVO.") : l("Établissement introuvable.", "Property not found.")}</Alert>;
  if (!managed.data) return <Spinner />;
  const e = managed.data.establishment;
  const tabs: [string, string][] = [["logements", l("Chambres et logements", "Rooms")], ["photos", "Photos"], ["calendrier", l("Calendrier et tarifs", "Calendar and prices")],
    ["conditions", l("Présentation et conditions", "Description and conditions")], ["apercu", l("Aperçu public", "Public preview")]];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h1 className="font-display text-2xl font-extrabold">{e.name}</h1><p className="text-sm text-slate-600">{e.code} · {e.city}</p></div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${ESTABLISHMENT_STATUS[e.status]?.tone}`}>{tx(lang, ESTABLISHMENT_STATUS[e.status]?.t ?? { fr: e.status, en: e.status })}</span>
      </div>
      {e.needsReview && <Alert kind="info">{l("NOHIVO relit vos derniers changements. Les nouvelles photos apparaissent une fois validées.", "NOHIVO is reading your latest changes. New photos show once approved.")}</Alert>}
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
        {tabs.map(([k, label]) => <button key={k} type="button" onClick={() => setTab(k)}
          className={`h-9 shrink-0 rounded-full border px-4 text-sm font-semibold ${tab === k ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}>{label}</button>)}
      </div>
      {tab === "logements" && <UnitsManager data={managed.data} reload={managed.reload} />}
      {tab === "photos" && <PhotosManager data={managed.data} reload={managed.reload} />}
      {tab === "calendrier" && <CalendarManager data={managed.data} reload={managed.reload} />}
      {tab === "conditions" && <ConditionsForm data={managed.data} reload={managed.reload} />}
      {tab === "apercu" && (preview ? <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><EstablishmentView page={preview} preview /></div> : <Spinner />)}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Earnings and withdrawals                                            */
/* ------------------------------------------------------------------ */

interface FinanceData {
  totals: { currency: string; bookings: number; grossMinor: number; refundedMinor: number; commissionMinor: number; netMinor: number; heldMinor: number;
    availableMinor: number | null; withdrawnMinor: number; pendingWithdrawalMinor: number }[];
  history: { id: string; kind: string; amountMinor: number; balanceAfterMinor: number; currency: string; note: string | null; createdAt: string }[];
  withdrawals: { id: string; amountMinor: number; feeMinor: number; netMinor: number; currency: string; method: string; accountNumber: string; status: string; reference: string | null;
    note: string | null; createdAt: string }[];
}

const METHOD: Record<string, string> = { mtn_momo: "MTN Mobile Money", orange_money: "Orange Money", wave: "Wave", moov_money: "Moov Money", airtel_money: "Airtel Money",
  mpesa: "M-Pesa", bank_transfer: "Virement bancaire", paypal: "PayPal" };

export function PlaceOwnerFinance() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [data, setData] = useState<FinanceData | null>(null);
  const [wallet, setWallet] = useState<{ withdrawMethods: string[]; earningsThresholds: Record<string, number>; withdrawalFee: { bp: number; fixedMinor: number } } | null>(null);
  const [f, setF] = useState({ amount: "", method: "", accountNumber: "", accountName: "" });
  const [pending, setPending] = useState<PayoutPending | null>(null);
  const [code, setCode] = useState("");
  const { msg, busy, run } = usePlaceAction();
  const load = () => Promise.all([api.get<FinanceData>("/me/place/owner/finance").then(setData), api.get<typeof wallet>("/me/wallet").then(setWallet)]);
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data || !wallet) return <Spinner />;
  const t = data.totals[0];
  const cur = t?.currency ?? "XAF";
  const min = wallet.earningsThresholds[cur] ?? 0;
  const send = (withCode: boolean) => run(async () => {
    const r = await api.post<unknown>("/me/wallet/withdrawals", { source: "place", amountMinor: toMinor(Number(f.amount), cur), currency: cur, method: f.method,
      accountNumber: f.accountNumber, accountName: f.accountName, payoutCode: withCode && code ? code : undefined });
    if (isPayoutPending(r)) { setPending(r); return "pending"; }
    setPending(null); setCode(""); setF({ ...f, amount: "" }); await load(); return "done";
  }, (r) => (r === "done" ? l("Demande de retrait envoyée. NOHIVO vous prévient dès l'envoi.", "Withdrawal requested. NOHIVO tells you once it is sent.") : undefined));
  const statusText: Record<string, string> = { pending: l("En cours", "In progress"), paid: l("Envoyé", "Sent"), rejected: l("Refusé, recrédité", "Rejected, credited back"), cancelled: l("Annulé", "Cancelled") };
  const kindText: Record<string, string> = { place_earning: l("Revenu d'un séjour", "Stay earnings"), place_reversal: l("Reprise après remboursement", "Taken back after a refund"),
    withdrawal: l("Retrait", "Withdrawal"), withdrawal_reversal: l("Retrait recrédité", "Withdrawal credited back") };
  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-extrabold">{l("Revenus et retraits", "Earnings and withdrawals")}</h1>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={l("Disponible au retrait", "Available to withdraw")} value={formatMoney(t?.availableMinor ?? 0, cur, lang)} />
        <Stat label={l("En attente de validation", "Waiting for validation")} value={formatMoney(t?.heldMinor ?? 0, cur, lang)} />
        <Stat label={l("Déjà retiré", "Already withdrawn")} value={formatMoney(t?.withdrawnMinor ?? 0, cur, lang)} sub={t?.pendingWithdrawalMinor ? l(`${formatMoney(t.pendingWithdrawalMinor, cur, lang)} en cours`, `${formatMoney(t.pendingWithdrawalMinor, cur, lang)} in progress`) : undefined} />
        <Stat label={l("Total des réservations", "Total bookings")} value={formatMoney((t?.grossMinor ?? 0) - (t?.refundedMinor ?? 0), cur, lang)}
          sub={l(`Commission NOHIVO ${formatMoney(t?.commissionMinor ?? 0, cur, lang)} · net ${formatMoney(t?.netMinor ?? 0, cur, lang)}`, `NOHIVO commission ${formatMoney(t?.commissionMinor ?? 0, cur, lang)} · net ${formatMoney(t?.netMinor ?? 0, cur, lang)}`)} />
      </div>
      <section className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="font-display text-lg font-extrabold">{l("Retirer", "Withdraw")}</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className="input" inputMode="decimal" placeholder={l(`Montant (${cur})`, `Amount (${cur})`)} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, "") })} />
          <select className="input" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
            <option value="">{l("Moyen de retrait", "Withdrawal method")}</option>
            {wallet.withdrawMethods.map((m) => <option key={m} value={m}>{METHOD[m] ?? m}</option>)}
          </select>
          <input className="input" placeholder={f.method === "bank_transfer" ? l("IBAN ou numéro de compte", "IBAN or account number") : l("Numéro", "Number")} value={f.accountNumber} onChange={(e) => setF({ ...f, accountNumber: e.target.value })} />
          <input className="input" placeholder={l("Nom du titulaire", "Account holder")} value={f.accountName} onChange={(e) => setF({ ...f, accountName: e.target.value })} />
        </div>
        <p className="text-xs text-slate-500">{l(`Minimum ${formatMoney(min, cur, lang)}.`, `Minimum ${formatMoney(min, cur, lang)}.`)}{wallet.withdrawalFee.bp || wallet.withdrawalFee.fixedMinor ? l(` Frais : ${wallet.withdrawalFee.bp / 100} %${wallet.withdrawalFee.fixedMinor ? ` + ${formatMoney(wallet.withdrawalFee.fixedMinor, cur, lang)}` : ""}.`, ` Fee: ${wallet.withdrawalFee.bp / 100} %${wallet.withdrawalFee.fixedMinor ? ` + ${formatMoney(wallet.withdrawalFee.fixedMinor, cur, lang)}` : ""}.`) : ""}</p>
        {pending && <PayoutCodeBox pending={pending} code={code} setCode={setCode} busy={busy} onResend={() => { setCode(""); void send(false); }} />}
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <button className="btn-primary" disabled={busy || !Number(f.amount) || !f.method || f.accountNumber.length < 6 || f.accountName.length < 2 || (!!pending && code.length !== 6)}
          onClick={() => send(!!pending)}>{l("Demander le retrait", "Request the withdrawal")}</button>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="mb-2 font-display text-lg font-extrabold">{l("Demandes de retrait", "Withdrawal requests")}</h2>
        {data.withdrawals.length === 0 ? <p className="text-sm text-slate-500">{l("Aucune demande.", "No requests.")}</p> : (
          <ul className="divide-y divide-slate-100 text-sm">{data.withdrawals.map((w) => (
            <li key={w.id} className="flex justify-between gap-2 py-2"><span>{METHOD[w.method] ?? w.method} · {w.accountNumber}<span className="block text-xs text-slate-500">{new Date(w.createdAt).toLocaleString(lang === "en" ? "en-GB" : "fr-FR")}{w.reference ? ` · ${w.reference}` : ""}{w.note ? ` · ${w.note}` : ""}</span></span>
              <span className="text-right"><b>{formatMoney(w.amountMinor, w.currency, lang)}</b><span className="block text-xs">{statusText[w.status] ?? w.status}</span></span></li>
          ))}</ul>
        )}
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="mb-2 font-display text-lg font-extrabold">{l("Historique", "History")}</h2>
        {data.history.length === 0 ? <p className="text-sm text-slate-500">{l("Aucun mouvement pour le moment.", "No movements yet.")}</p> : (
          <ul className="divide-y divide-slate-100 text-sm">{data.history.map((h) => (
            <li key={h.id} className="flex justify-between gap-2 py-2"><span>{kindText[h.kind] ?? h.kind}<span className="block text-xs text-slate-500">{new Date(h.createdAt).toLocaleString(lang === "en" ? "en-GB" : "fr-FR")}{h.note ? ` · ${h.note}` : ""}</span></span>
              <span className={`font-bold ${h.amountMinor < 0 ? "text-red-700" : "text-emerald-700"}`}>{h.amountMinor > 0 ? "+" : ""}{formatMoney(h.amountMinor, h.currency, lang)}</span></li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}
