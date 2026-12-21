import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { CalendarClock, FileText, ShieldCheck } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { PhoneInput } from "../../components/PhoneInput";
import { api, fileUrl, formatMoney, toMinor } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { formatDate } from "../../lib/jobs";
import { flag, useCountries } from "../../lib/ref";
import { useStoreAction } from "../../lib/store";
import {
  DOC_LABELS, OPTIONAL_DOCS, PLAN_STATUS, REQUIRED_DOCS, schedule, type InstallmentDocKind, type Plan, type PlanDocument, type PlanPayment, type PlanStatus,
} from "../../lib/storeInstallments";
import { PayChoice, useMomoPay, usePayState, useWalletInfo } from "../../components/PayChoice";

export interface InstallmentOffer {
  eligible: boolean; counts?: number[]; intervalDays?: number; minFirstBp?: number; priceMinor?: number; currency?: string; minFirstMinor?: number;
  productName?: string; variantLabel?: string; available?: number;
}

export function PlanChip({ status }: { status: PlanStatus }) {
  const { lang } = useI18n();
  const s = PLAN_STATUS[status];
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${s.tone}`}>{lang === "en" ? s.en : s.fr}</span>;
}

/** On the product page: the instalment offer of the selected variant, when it is sold that way. */
export function InstallmentOfferBox({ variantId }: { variantId: string }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [o, setO] = useState<InstallmentOffer | null>(null);
  useEffect(() => {
    setO(null);
    api.get<InstallmentOffer>(`/store/installments/offer?variantId=${variantId}`).then(setO).catch(() => setO(null));
  }, [variantId]);
  if (!o?.eligible || !o.counts?.length || !o.priceMinor || !o.currency || !o.minFirstMinor || (o.available ?? 0) <= 0) return null;
  const max = Math.max(...o.counts);
  return (
    <div className="rounded-2xl border border-gold-300 bg-gold-50 p-4 text-sm">
      <p className="flex items-center gap-2 font-semibold text-ink"><CalendarClock className="h-5 w-5 text-gold-600" aria-hidden="true" />{l("Payez en plusieurs fois, sans frais", "Pay in instalments, no fees")}</p>
      <p className="mt-1 text-slate-700">
        {l(`Jusqu'à ${max} tranches, la première dès ${formatMoney(o.minFirstMinor, o.currency, lang)}, une tranche tous les ${o.intervalDays} jours. Avec un garant.`,
          `Up to ${max} instalments, the first from ${formatMoney(o.minFirstMinor, o.currency, lang)}, one every ${o.intervalDays} days. With a guarantor.`)}
      </p>
      <Link to={`/boutique/echelonne/demande?variante=${variantId}`} className="btn-outline mt-3 w-full justify-center">{l("Demander le paiement échelonné", "Ask for instalment payment")}</Link>
    </div>
  );
}

function Section({ title, children, hint }: { title: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
      {hint && <div className="text-sm text-slate-600">{hint}</div>}
      {children}
    </section>
  );
}

const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

/** The client's request: plan, delivery, guarantor and documents. NOHIVO checks the guarantor before anything is paid. */
export function StoreInstallmentApplyPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const variantId = params.get("variante") ?? "";
  const countries = useCountries();
  const action = useStoreAction();
  const [offer, setOffer] = useState<InstallmentOffer | null | false>(null);
  const [count, setCount] = useState(0);
  const [first, setFirst] = useState("");
  const [d, setD] = useState({ name: "", phone: "", country: "", city: "", address: "", note: "" });
  const [gType, setGType] = useState<"employee" | "company">("employee");
  const [g, setG] = useState({ name: "", phone: "", email: "", company: "", rccm: "", taxId: "", employer: "", position: "" });
  const [salaryDeduction, setSalaryDeduction] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [files, setFiles] = useState<Partial<Record<InstallmentDocKind, File>>>({});
  useEffect(() => {
    if (!variantId) return setOffer(false);
    api.get<InstallmentOffer>(`/store/installments/offer?variantId=${variantId}`).then((o) => {
      setOffer(o.eligible ? o : false);
      if (o.eligible && o.counts && o.currency && o.minFirstMinor) {
        setCount(o.counts[o.counts.length - 1]);
        setFirst(String(["XAF", "XOF"].includes(o.currency) ? o.minFirstMinor : o.minFirstMinor / 100));
      }
    }).catch(() => setOffer(false));
  }, [variantId]);
  useEffect(() => {
    if (user) setD((p) => ({ ...p, name: p.name || `${user.firstName} ${user.lastName}`.trim(), phone: p.phone || user.phone || "", country: p.country || user.countryCode }));
  }, [user]);
  const firstMinor = offer ? toMinor(Number(first.replace(/\s/g, "").replace(",", ".")) || 0, offer.currency!) : 0;
  const amounts = useMemo(() => (offer && count >= 2 ? schedule(offer.priceMinor!, count, firstMinor) : []), [offer, count, firstMinor]);
  if (loading || offer === null) return <Spinner />;
  if (!user) return <div className="card p-6 text-center"><Link to={`/connexion?next=${encodeURIComponent(`/boutique/echelonne/demande?variante=${variantId}`)}`} className="btn-primary inline-flex">{l("Se connecter", "Sign in")}</Link></div>;
  if (offer === false) return <p className="card p-8 text-center text-slate-600">{l("Ce produit n'est pas proposé en paiement échelonné. Seuls les iPhone neufs garantis 1 ou 2 ans le sont.", "This product is not sold in instalments. Only new iPhones with a 1- or 2-year warranty are.")}</p>;
  const cur = offer.currency!;
  const tooLow = firstMinor < offer.minFirstMinor!;
  const tooHigh = firstMinor >= offer.priceMinor! || amounts.slice(1).some((a) => a <= 0);
  const required = REQUIRED_DOCS[gType];
  const missingDocs = required.filter((k) => !files[k]);
  const setDv = (k: keyof typeof d) => (e: { target: { value: string } }) => setD((p) => ({ ...p, [k]: e.target.value }));
  const setGv = (k: keyof typeof g) => (e: { target: { value: string } }) => setG((p) => ({ ...p, [k]: e.target.value }));
  const canSend = !tooLow && !tooHigh && !missingDocs.length && accepted && (gType === "company" || salaryDeduction);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const guarantor = gType === "company"
      ? { type: "company", name: g.name, phone: g.phone, email: g.email || undefined, company: g.company, rccm: g.rccm, taxId: g.taxId || undefined, position: g.position || undefined }
      : { type: "employee", name: g.name, phone: g.phone, email: g.email || undefined, employer: g.employer, position: g.position, salaryDeduction: true };
    const form = new FormData();
    form.set("data", JSON.stringify({
      variantId, count, firstMinor, accepted: true, guarantor,
      delivery: { deliveryName: d.name, deliveryPhone: d.phone, deliveryCountry: d.country, deliveryCity: d.city, deliveryAddress: d.address, deliveryNote: d.note || undefined },
    }));
    for (const [k, f] of Object.entries(files)) if (f) form.append(k, f);
    action.run(() => api.post<{ id: string }>("/store/installments", form).then((r) => navigate(`/boutique/echelonne/${r.id}`, { replace: true })));
  };
  const docInput = (k: InstallmentDocKind, req: boolean) => (
    <Field key={k} label={`${lang === "en" ? DOC_LABELS[k].en : DOC_LABELS[k].fr}${req ? "" : l(" (facultatif)", " (optional)")}`}>
      <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="input" required={req}
        onChange={(e) => setFiles((p) => ({ ...p, [k]: e.target.files?.[0] }))} />
    </Field>
  );
  return (
    <form onSubmit={submit} className="mx-auto max-w-xl space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">{l("Paiement échelonné", "Instalment payment")}</h1>
        <p className="text-sm text-slate-600">{offer.productName} · {offer.variantLabel}</p>
      </div>
      <Section title={l("Vos tranches", "Your instalments")} hint={l(
        `Prix : ${formatMoney(offer.priceMinor!, cur, lang)}, sans intérêts ni frais. La première tranche est d'au moins ${formatMoney(offer.minFirstMinor!, cur, lang)} (un quart du prix au moins).`,
        `Price: ${formatMoney(offer.priceMinor!, cur, lang)}, no interest and no fees. The first instalment is at least ${formatMoney(offer.minFirstMinor!, cur, lang)} (a quarter of the price at least).`)}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={l("Nombre de tranches", "Number of instalments")}>
            <select className="input" value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {offer.counts!.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
          <Field label={l("Première tranche", "First instalment")}>
            <input className="input" inputMode="numeric" value={first} onChange={(e) => setFirst(e.target.value)} />
          </Field>
        </div>
        {tooLow && <Alert kind="error">{l("La première tranche doit être au moins le quart du prix.", "The first instalment must be at least a quarter of the price.")}</Alert>}
        {!tooLow && tooHigh && <Alert kind="error">{l("La première tranche est trop élevée pour ce nombre de tranches.", "The first instalment is too high for this number of instalments.")}</Alert>}
        {!tooLow && !tooHigh && (
          <ol className="divide-y divide-slate-100 text-sm">
            {amounts.map((a, i) => (
              <li key={i} className="flex justify-between py-1.5">
                <span className="text-slate-600">{i === 0 ? l("Tranche 1, à la commande", "Instalment 1, when ordering") : l(`Tranche ${i + 1}, vers le ${formatDate(addDays(new Date(), i * offer.intervalDays!).toISOString(), lang)}`, `Instalment ${i + 1}, around ${formatDate(addDays(new Date(), i * offer.intervalDays!).toISOString(), lang)}`)}</span>
                <span className="font-semibold">{formatMoney(a, cur, lang)}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="text-xs text-slate-500">{l("Les dates exactes partent du jour où vous payez la première tranche. Chaque tranche se paie depuis votre portefeuille NOHIVO.", "Exact dates start on the day you pay the first instalment. Each instalment is paid from your NOHIVO wallet.")}</p>
      </Section>
      <Section title={l("Livraison", "Delivery")}>
        <Field label={l("Nom du destinataire", "Recipient's name")}><input className="input" required value={d.name} onChange={setDv("name")} maxLength={160} /></Field>
        <Field label={l("Téléphone", "Phone")}><PhoneInput value={d.phone} onChange={(v) => setD((p) => ({ ...p, phone: v }))} country={d.country || undefined} required /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={l("Pays", "Country")}>
            <select className="input" required value={d.country} onChange={setDv("country")}>
              <option value="">—</option>
              {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
            </select>
          </Field>
          <Field label={l("Ville", "City")}><input className="input" required value={d.city} onChange={setDv("city")} maxLength={120} /></Field>
        </div>
        <Field label={l("Adresse précise", "Exact address")}><input className="input" required value={d.address} onChange={setDv("address")} maxLength={255} /></Field>
        <Field label={l("Indications pour le livreur", "Notes for the courier")}><input className="input" value={d.note} onChange={setDv("note")} maxLength={500} /></Field>
      </Section>
      <Section title={l("Votre garant", "Your guarantor")} hint={l(
        "Le garant paie à votre place si une tranche reste impayée. NOHIVO l'appelle et vérifie ses documents avant d'accepter.",
        "The guarantor pays in your place if an instalment stays unpaid. NOHIVO calls them and checks their documents before approving.")}>
        <div className="grid gap-2 sm:grid-cols-2">
          {(["employee", "company"] as const).map((t) => (
            <button type="button" key={t} onClick={() => setGType(t)}
              className={`rounded-xl border px-3 py-2 text-left text-sm ${gType === t ? "border-ink bg-ink text-white" : "border-slate-200 bg-white text-ink"}`}>
              {t === "employee" ? l("Salarié (retenue sur salaire)", "Employee (salary deduction)") : l("Chef d'entreprise légale", "Owner of a registered company")}
            </button>
          ))}
        </div>
        <Field label={l("Nom complet du garant", "Guarantor's full name")}><input className="input" required minLength={3} value={g.name} onChange={setGv("name")} maxLength={160} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={l("Téléphone du garant", "Guarantor's phone")}><PhoneInput value={g.phone} onChange={(v) => setG((p) => ({ ...p, phone: v }))} country={d.country || undefined} required /></Field>
          <Field label={l("E-mail du garant (facultatif)", "Guarantor's e-mail (optional)")}><input className="input" type="email" value={g.email} onChange={setGv("email")} maxLength={160} /></Field>
        </div>
        {gType === "company" ? (
          <>
            <Field label={l("Nom de l'entreprise", "Company name")}><input className="input" required value={g.company} onChange={setGv("company")} maxLength={200} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={l("Numéro RCCM", "RCCM number")}><input className="input" required minLength={3} value={g.rccm} onChange={setGv("rccm")} maxLength={80} /></Field>
              <Field label={l("NIU / NIF (facultatif)", "Tax number (optional)")}><input className="input" value={g.taxId} onChange={setGv("taxId")} maxLength={80} /></Field>
            </div>
            <Field label={l("Fonction dans l'entreprise (facultatif)", "Position in the company (optional)")}><input className="input" value={g.position} onChange={setGv("position")} maxLength={160} /></Field>
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={l("Employeur", "Employer")}><input className="input" required value={g.employer} onChange={setGv("employer")} maxLength={200} /></Field>
              <Field label={l("Poste occupé", "Position")}><input className="input" required minLength={2} value={g.position} onChange={setGv("position")} maxLength={160} /></Field>
            </div>
            <label className="flex gap-2 text-sm text-slate-700">
              <input type="checkbox" className="mt-1" checked={salaryDeduction} onChange={(e) => setSalaryDeduction(e.target.checked)} />
              {l("L'engagement signé du garant accepte une retenue sur son salaire si une tranche reste impayée.", "The guarantor's signed commitment accepts a deduction from their salary if an instalment stays unpaid.")}
            </label>
          </>
        )}
      </Section>
      <Section title={l("Documents", "Documents")} hint={l("PDF, JPG, PNG ou WEBP, 10 Mo au plus. Seule l'équipe NOHIVO les voit.", "PDF, JPG, PNG or WEBP, 10 MB at most. Only the NOHIVO team sees them.")}>
        {required.map((k) => docInput(k, true))}
        {OPTIONAL_DOCS[gType].map((k) => docInput(k, false))}
      </Section>
      <label className="flex gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-1" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
        {l("Je m'engage à payer chaque tranche à sa date depuis mon portefeuille NOHIVO.", "I commit to paying each instalment on its date from my NOHIVO wallet.")}
      </label>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <button className="btn-primary w-full py-3 text-base" disabled={action.busy || !canSend}>{l("Envoyer ma demande", "Send my request")}</button>
      <p className="text-xs text-slate-500">{l("Rien n'est payé maintenant. Une fois votre garant vérifié, vous payez la première tranche et la commande part.", "Nothing is paid now. Once your guarantor is checked, you pay the first instalment and the order is placed.")}</p>
    </form>
  );
}

export function StoreMyInstallmentsPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [plans, setPlans] = useState<Plan[] | null>(null);
  useEffect(() => { api.get<{ plans: Plan[] }>("/store/installments").then((r) => setPlans(r.plans)).catch(() => setPlans([])); }, []);
  if (!plans) return <Spinner />;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-ink">{l("Mes paiements échelonnés", "My instalment payments")}</h1>
        <Link to="/boutique/commandes" className="text-sm font-semibold text-brand-700">{l("Mes commandes", "My orders")}</Link>
      </div>
      {plans.length === 0 ? <p className="card p-8 text-center text-slate-600">{l("Aucun paiement échelonné. Il se demande depuis la fiche d'un iPhone neuf.", "No instalment payment. Ask for one from a new iPhone's page.")}</p> : (
        <ul className="space-y-2">
          {plans.map((p) => (
            <li key={p.id}>
              <Link to={`/boutique/echelonne/${p.id}`} className="card flex items-center gap-3 p-3">
                <span className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-white">{p.photoKey && <img src={fileUrl(p.photoKey)!} alt="" className="h-full w-full object-contain" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink">{p.productName}</span>
                  <span className="block text-xs text-slate-500">{p.number} · {l("payé", "paid")} {formatMoney(p.paidMinor, p.currency, lang)} / {formatMoney(p.priceMinor, p.currency, lang)}</span>
                </span>
                <PlanChip status={p.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function StoreInstallmentPage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const navigate = useNavigate();
  const action = useStoreAction();
  const [d, setD] = useState<{ plan: Plan; payments: PlanPayment[]; documents: PlanDocument[]; walletMinor: number } | null | false>(null);
  const load = useCallback(() => api.get<{ plan: Plan; payments: PlanPayment[]; documents: PlanDocument[]; walletMinor: number }>(`/store/installments/${id}`).then(setD).catch(() => setD(false)), [id]);
  useEffect(() => { load(); }, [load]);
  // Mobile Money first, the wallet when it holds enough (Romaric, 2026-12-20).
  const payState = usePayState("momo");
  const { info: walletInfo } = useWalletInfo();
  const momo = useMomoPay();
  if (d === null) return <Spinner />;
  if (d === false) return <p className="card p-8 text-center text-slate-600">{l("Paiement échelonné introuvable.", "Instalment plan not found.")}</p>;
  const can = (amount: number) => payState.method === "wallet" ? d.walletMinor >= amount : /^6\d{8}$/.test(payState.momo.phone.replace(/\D/g, "").replace(/^(00)?237/, ""));
  const withPay = (amount: number, then: () => Promise<unknown>) =>
    payState.method === "momo" ? momo.run(amount, payState.momo, async () => { await then(); }) : then();
  const p = d.plan;
  const cur = p.currency;
  const amounts = d.payments.length ? d.payments.map((x) => x.amountMinor) : schedule(p.priceMinor, p.count, p.firstMinor);
  const next = d.payments.find((x) => !x.paidAt);
  const left = p.priceMinor - p.paidMinor;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to="/boutique/echelonne" className="text-sm font-semibold text-brand-700">{l("Mes paiements échelonnés", "My instalment payments")}</Link>
      <div className="card space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs text-slate-500">{p.number} · {formatDate(p.createdAt, lang)}</p>
            <h1 className="font-display text-xl font-bold text-ink"><Link to={`/boutique/produit/${p.productId}`}>{p.productName}</Link></h1>
            <p className="text-sm text-slate-600">{p.variantLabel}</p>
          </div>
          <PlanChip status={p.status} />
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-sm">
          <span className="text-slate-600">{l("Prix, sans frais", "Price, no fees")}</span><span className="text-right font-semibold">{formatMoney(p.priceMinor, cur, lang)}</span>
          <span className="text-slate-600">{l("Déjà payé", "Paid so far")}</span><span className="text-right font-semibold text-emerald-700">{formatMoney(p.paidMinor, cur, lang)}</span>
          <span className="text-slate-600">{l("Reste à payer", "Left to pay")}</span><span className="text-right font-semibold">{formatMoney(left, cur, lang)}</span>
        </div>
        {p.reviewNote && (p.status === "rejected" || p.status === "cancelled" || p.status === "approved") && <Alert kind="info">{p.reviewNote}</Alert>}
        {p.status === "pending_review" && <Alert kind="info">{l("NOHIVO vérifie votre garant. Vous recevrez une notification dès la décision.", "NOHIVO is checking your guarantor. You will be notified as soon as it is decided.")}</Alert>}
        {p.status === "late" && <Alert kind="error">{l("Une tranche est en retard. Payez-la pour éviter que NOHIVO contacte votre garant.", "An instalment is overdue. Pay it so NOHIVO does not have to contact your guarantor.")}</Alert>}
      </div>
      <section className="card space-y-2 p-5 text-sm">
        <h2 className="font-display text-lg font-bold text-ink">{l("Échéancier", "Schedule")}</h2>
        <ol className="divide-y divide-slate-100">
          {amounts.map((a, i) => {
            const pay = d.payments[i];
            const late = pay && !pay.paidAt && pay.dueOn < today;
            return (
              <li key={i} className="flex justify-between gap-2 py-1.5">
                <span className="text-slate-600">{l(`Tranche ${i + 1}`, `Instalment ${i + 1}`)}{pay ? ` · ${formatDate(pay.dueOn, lang)}` : i === 0 ? l(" · à la commande", " · when ordering") : ""}</span>
                <span className={`font-semibold ${pay?.paidAt ? "text-emerald-700" : late ? "text-red-700" : ""}`}>
                  {formatMoney(a, cur, lang)}{pay?.paidAt ? l(" · payée", " · paid") : late ? l(" · en retard", " · overdue") : ""}
                </span>
              </li>
            );
          })}
        </ol>
      </section>
      {(p.status === "approved" || p.status === "active" || p.status === "late") && (
        <div className="card p-4">
          <PayChoice methods={["momo", "wallet"]} method={payState.method} onMethod={payState.setMethod} momo={payState.momo} onMomo={payState.setMomo}
            amountMinor={p.status === "approved" ? p.firstMinor : next?.amountMinor ?? null} wallet={walletInfo ? { ...walletInfo, totalMinor: d.walletMinor } : null} />
        </div>
      )}
      {momo.element}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <div className="flex flex-wrap gap-2">
        {p.status === "approved" && (
          <button className="btn-primary" disabled={action.busy || momo.waiting || !can(p.firstMinor)}
            onClick={() => action.run(() => withPay(p.firstMinor, () => api.post<{ orderId: string }>(`/store/installments/${p.id}/start`).then((r) => navigate(`/boutique/commandes/${r.orderId}`))))}>
            {l(`Payer la 1re tranche (${formatMoney(p.firstMinor, cur, lang)}) et commander`, `Pay instalment 1 (${formatMoney(p.firstMinor, cur, lang)}) and order`)}
          </button>
        )}
        {(p.status === "active" || p.status === "late") && next && (
          <>
            <button className="btn-primary" disabled={action.busy || momo.waiting || !can(next.amountMinor)}
              onClick={() => action.run(() => withPay(next.amountMinor, () => api.post(`/store/installments/${p.id}/pay`, {}).then(load)), l("Tranche payée.", "Instalment paid."))}>
              {l(`Payer la tranche ${next.seq} (${formatMoney(next.amountMinor, cur, lang)})`, `Pay instalment ${next.seq} (${formatMoney(next.amountMinor, cur, lang)})`)}
            </button>
            {left > next.amountMinor && (
              <button className="btn-outline" disabled={action.busy || momo.waiting || !can(left)}
                onClick={() => action.run(() => withPay(left, () => api.post(`/store/installments/${p.id}/pay`, { all: true }).then(load)), l("Tout est payé.", "Everything is paid."))}>
                {l(`Tout payer (${formatMoney(left, cur, lang)})`, `Pay everything (${formatMoney(left, cur, lang)})`)}
              </button>
            )}
          </>
        )}
        {p.orderId && <Link to={`/boutique/commandes/${p.orderId}`} className="btn-outline">{l("Voir la commande", "See the order")}</Link>}
        {(p.status === "pending_review" || p.status === "approved") && (
          <button className="btn-outline text-red-700" disabled={action.busy} onClick={() => action.run(() => api.post(`/store/installments/${p.id}/cancel`).then(load), l("Demande annulée.", "Request cancelled."))}>
            {l("Annuler la demande", "Cancel the request")}
          </button>
        )}
      </div>
      {p.status === "approved" && p.approvedUntil && <p className="text-xs text-slate-500">{l(`Offre valable jusqu'au ${formatDate(p.approvedUntil, lang)}.`, `Offer valid until ${formatDate(p.approvedUntil, lang)}.`)}</p>}
      <section className="card space-y-1 p-5 text-sm">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink"><ShieldCheck className="h-5 w-5 text-emerald-700" aria-hidden="true" />{l("Garant", "Guarantor")}</h2>
        <p className="font-semibold text-ink">{p.guarantorName} · {p.guarantorPhone}</p>
        <p className="text-slate-600">{p.guarantorType === "company" ? `${p.guarantorCompany} · RCCM ${p.guarantorRccm}` : `${p.guarantorPosition} · ${p.guarantorEmployer} · ${l("retenue sur salaire acceptée", "salary deduction accepted")}`}</p>
        <ul className="pt-2">
          {d.documents.map((doc) => (
            <li key={doc.id}><a href={`/api/v1/store/installments/${p.id}/documents/${doc.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700">
              <FileText className="h-4 w-4" aria-hidden="true" />{lang === "en" ? DOC_LABELS[doc.kind].en : DOC_LABELS[doc.kind].fr}</a></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
