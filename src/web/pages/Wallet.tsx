import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowDownLeft, ArrowUpRight, Clock, CreditCard, Landmark, Minus, Plus, Smartphone } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../components/ui";
import { api, ApiRequestError, formatMoney, toMinor } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { formatDateTime, L, useAction } from "../lib/jobs";
import { isPayoutPending, PayoutCodeBox, type PayoutPending } from "../components/PayoutCode";
import { ShareCode } from "../lib/referral";

interface WalletData {
  currency: string;
  wallets: {
    id: string; currency: string; balanceMinor: number; bonusMinor: number; commissionMinor: number; pendingWithdrawalMinor: number;
    toppedUpMinor: number; bonusEarnedMinor: number; commissionEarnedMinor: number; spentMinor?: number; refundedMinor?: number; earnedMinor?: number;
  }[];
  transactions: { id: string; kind: string; amountMinor: number; balanceAfterMinor: number; currency: string; note: string | null; createdAt: string; requestId: string | null; title: string | null }[];
  topups: { id: string; amountMinor: number; currency: string; provider: string; method: string; reference: string | null; status: string; note: string | null; createdAt: string }[];
  withdrawals: { id: string; amountMinor: number; feeMinor: number; netMinor: number | null; source: string; currency: string; method: string; accountNumber: string; accountName: string; status: string; reference: string | null; note: string | null; createdAt: string }[];
  dueCommissions: { currency: string; amountMinor: number; count: number }[];
  pendingRewards: { currency: string; bonusMinor: number; commissionMinor: number }[];
  canWithdraw: boolean;
  isPartner: boolean;
  online: boolean;
  /** Mobile Money paid without leaving NOHIVO: "cm.mtn", "cm.orange". */
  directChannels?: string[];
  collectionAccounts: { method: string; number: string; holder: string }[];
  withdrawMethods: string[];
  withdrawalFee: { bp: number; fixedMinor: number };
  commissionThresholds: Record<string, number>;
  earningsThresholds?: Record<string, number>;
  referral: { code: string; codeActive?: boolean; userRateBp: number; driverRateBp: number; bonusRateBp: number; referees: number };
}

export function methodLabel(method: string, lang: string) {
  const fr: Record<string, string> = {
    mtn_momo: "MTN Mobile Money", orange_money: "Orange Money", wave: "Wave", moov_money: "Moov Money", airtel_money: "Airtel Money", mpesa: "M-Pesa",
    paypal: "PayPal", bank_transfer: "Virement bancaire", online: "Paiement en ligne", wallet: "Portefeuille",
  };
  const en: Record<string, string> = { ...fr, bank_transfer: "Bank transfer", online: "Online payment", wallet: "Wallet" };
  return (lang === "en" ? en : fr)[method] ?? method;
}

export function moneyStatus(status: string, lang: string) {
  const l = L(lang);
  const map: Record<string, [string, string]> = {
    pending: [l("En attente", "Pending"), "bg-amber-50 text-amber-800"],
    succeeded: [l("Créditée", "Credited"), "bg-brand-50 text-brand-700"],
    paid: [l("Envoyé", "Sent"), "bg-brand-50 text-brand-700"],
    failed: [l("Refusée", "Rejected"), "bg-red-50 text-red-700"],
    rejected: [l("Refusé", "Rejected"), "bg-red-50 text-red-700"],
    cancelled: [l("Annulé", "Cancelled"), "bg-slate-100 text-slate-600"],
    completed: [l("Effectuée", "Completed"), "bg-brand-50 text-brand-700"],
    review: [l("En vérification", "Under review"), "bg-amber-50 text-amber-800"],
    reversed: [l("Repris", "Taken back"), "bg-slate-100 text-slate-600"],
  };
  const [text, cls] = map[status] ?? [status, "bg-slate-100 text-slate-600"];
  return <span className={`badge ${cls}`}>{text}</span>;
}

export function WalletPage() {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<WalletData | null>(null);
  const [error, setError] = useState("");
  const [params, setParams] = useSearchParams();
  const action = useAction();
  const [panel, setPanel] = useState<"topup" | "withdraw" | null>(null);

  const load = useCallback(() => {
    api.get<WalletData>("/me/wallet").then(setData).catch((e) => setError(errorText(e.code)));
  }, [errorText]);
  useEffect(load, [load]);

  // Back from the online payment page: ask the server to check the payment.
  const returning = params.get("recharge");
  useEffect(() => {
    if (!returning) return;
    action.run(async () => {
      const r = await api.post<{ status: string }>(`/me/wallet/topups/${returning}/verify`);
      if (r.status === "succeeded") action.setMsg({ kind: "success", text: l("Paiement reçu : votre portefeuille est rechargé.", "Payment received: your wallet is topped up.") });
      else if (r.status === "pending") action.setMsg({ kind: "success", text: l("Paiement en cours de confirmation. Le solde se mettra à jour dans quelques instants.", "Payment being confirmed. The balance will update shortly.") });
      else action.setMsg({ kind: "error", text: l("Le paiement n'a pas abouti. Aucun montant n'a été débité par NOHIVO.", "The payment did not go through.") });
    }).then(() => { setParams({}, { replace: true }); load(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returning]);

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (!data) return <Spinner />;

  const act = (fn: () => Promise<unknown>, success: string | ((r: unknown) => string | undefined)) => action.run(fn, success).then((ok) => { load(); return ok; });

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <PageTitle sub={data.canWithdraw
        ? l("Rechargez pour payer vos interventions, recevez vos paiements et retirez vos gains à tout moment.", "Top up to pay for jobs, receive your payments and withdraw your earnings at any time.")
        : l("Rechargez votre compte pour payer vos interventions en toute sécurité. L'argent n'est versé au professionnel qu'après votre confirmation.", "Top up your account to pay for jobs safely. The professional is only paid after you confirm.")}>
        {l("Mon portefeuille", "My wallet")}
      </PageTitle>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}

      {data.wallets.map((w) => (
        <Balances key={w.id} data={data} w={w} panel={panel}
          onPick={(p) => { setPanel(panel === p ? null : p); setTimeout(() => document.getElementById("panneau-portefeuille")?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50); }} />
      ))}
      {panel === "topup" && (
        <div id="panneau-portefeuille" className="mx-auto mt-4 max-w-xl">
          <TopupForm data={data} busy={action.busy} act={act} />
        </div>
      )}
      {panel === "withdraw" && (
        <div id="panneau-portefeuille" className="mx-auto mt-4 max-w-xl space-y-4">
          {data.canWithdraw && <WithdrawForm data={data} busy={action.busy} act={act} source="earnings" />}
          <CommissionWithdraw data={data} busy={action.busy} act={act} />
          {!data.canWithdraw && (
            <p className="text-center text-xs text-slate-500">{l("Vos recharges servent à payer vos courses et commandes. Seules vos commissions se retirent.", "Your top-ups pay for rides and orders. Only your commissions can be withdrawn.")}</p>
          )}
        </div>
      )}

      {data.dueCommissions.length > 0 && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.dueCommissions.map((d) => (
            <div key={d.currency} className="card border-gold-300 p-6">
              <p className="text-sm text-slate-500">{l("Commissions NOHIVO à régler", "NOHIVO commissions due")}</p>
              <p className="mt-2 text-2xl font-bold text-gold-700">{formatMoney(d.amountMinor, d.currency, lang)}</p>
              <button className="btn-outline mt-3" disabled={action.busy}
                onClick={() => act(() => api.post("/me/wallet/pay-commissions", { currency: d.currency }), l("Commissions réglées avec votre solde.", "Commissions paid with your balance."))}>
                {l("Régler avec mon solde", "Pay with my balance")}
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="mt-6">
        <ReferralCard data={data} />
      </div>

      {(data.topups.some((t) => t.status === "pending") || data.withdrawals.some((w) => w.status === "pending")) && (
        <section className="card mt-6 p-6">
          <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-bold text-ink"><Clock className="h-5 w-5 text-gold-600" aria-hidden="true" />{l("En attente", "Pending")}</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {data.topups.filter((t) => t.status === "pending").map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span>{l("Recharge", "Top-up")} · {methodLabel(t.method, lang)}{t.reference && t.provider === "manual" ? ` · ${t.reference}` : ""}<span className="block text-xs text-slate-500">{l("Vérification par l'équipe NOHIVO", "Being checked by the NOHIVO team")}</span></span>
                <span className="flex items-center gap-3">
                  <strong>{formatMoney(t.amountMinor, t.currency, lang)}</strong>
                  {t.provider === "manual" && (
                    <button className="text-xs text-slate-500 underline" disabled={action.busy} onClick={() => act(() => api.post(`/me/wallet/topups/${t.id}/cancel`), l("Recharge annulée.", "Top-up cancelled."))}>{l("Annuler", "Cancel")}</button>
                  )}
                </span>
              </li>
            ))}
            {data.withdrawals.filter((w) => w.status === "pending").map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span>{l("Retrait", "Withdrawal")} · {methodLabel(w.method, lang)} · {w.accountNumber}<span className="block text-xs text-slate-500">{l("En cours d'envoi par l'équipe NOHIVO", "Being sent by the NOHIVO team")}</span></span>
                <span className="flex items-center gap-3">
                  <strong>{formatMoney(w.amountMinor, w.currency, lang)}</strong>
                  <button className="text-xs text-slate-500 underline" disabled={action.busy} onClick={() => act(() => api.post(`/me/wallet/withdrawals/${w.id}/cancel`), l("Retrait annulé, montant recrédité.", "Withdrawal cancelled, amount credited back."))}>{l("Annuler", "Cancel")}</button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <History reloadKey={data} />

      {data.topups.some((t) => t.status === "failed" || t.status === "cancelled") && (
        <section className="mt-6">
          <h3 className="mb-2 font-semibold text-ink">{l("Recharges non abouties", "Top-ups not completed")}</h3>
          <ul className="card divide-y divide-slate-100 text-sm">
            {data.topups.filter((t) => t.status === "failed" || t.status === "cancelled").map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 p-3">
                <span>{formatMoney(t.amountMinor, t.currency, lang)} · {methodLabel(t.method, lang)}{t.note && <span className="block text-xs text-slate-500">{t.note}</span>}</span>
                {moneyStatus(t.status, lang)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

type Act = (fn: () => Promise<unknown>, success: string | ((r: unknown) => string | undefined)) => Promise<boolean>;

/** Round button in the top corner of a balance tile: top up (+) in "Rechargé", withdraw (−) in "Disponible pour retrait". */
function WalletAction({ kind, panel, onPick }: { kind: "topup" | "withdraw"; panel: "topup" | "withdraw" | null; onPick: (p: "topup" | "withdraw") => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const Badge = kind === "topup" ? Plus : Minus;
  const label = kind === "topup" ? l("Recharger", "Top up") : l("Retirer", "Withdraw");
  return (
    <button type="button" onClick={() => onPick(kind)} aria-expanded={panel === kind} aria-controls="panneau-portefeuille" aria-label={label} title={label}
      className="group absolute right-2 top-2 flex flex-col items-center gap-1 text-[11px] font-semibold text-ink sm:right-3 sm:top-3">
      <span className={`relative flex h-11 w-11 items-center justify-center rounded-full bg-[radial-gradient(circle_at_35%_30%,var(--color-brand-500),var(--color-brand-800)_70%)] shadow-[0_8px_16px_-8px_rgba(6,26,20,0.7)] ring-2 transition group-hover:scale-105 sm:h-12 sm:w-12 ${panel === kind ? "ring-gold-300" : "ring-gold-400/70"}`}>
        <CreditCard className="h-5 w-5 text-gold-300 sm:h-6 sm:w-6" strokeWidth={2.2} aria-hidden="true" />
        <span className="absolute bottom-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-gradient-to-b from-gold-300 to-gold-500 ring-2 ring-brand-800 sm:bottom-2 sm:right-2">
          <Badge className="h-3 w-3 text-brand-900" strokeWidth={3} aria-hidden="true" />
        </span>
      </span>
      {label}
    </button>
  );
}

function MethodIcon({ method }: { method: string }) {
  if (method === "bank_transfer") return <Landmark className="h-4 w-4" aria-hidden="true" />;
  if (method === "online") return <CreditCard className="h-4 w-4" aria-hidden="true" />;
  // cm.mtn, cm.orange and the Mobile Money transfers.
  return <Smartphone className="h-4 w-4" aria-hidden="true" />;
}

const CHANNEL_LABEL: Record<string, string> = { "cm.mtn": "MTN MoMo", "cm.orange": "Orange Money" };

/** Waiting for the customer to confirm the Mobile Money request on the phone; the server reads the result from Notch Pay. */
function DirectPaymentWait({ topupId, phone, onEnd }: { topupId: string; phone: string; onEnd: (status: "succeeded" | "failed" | "retry") => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [late, setLate] = useState(false);
  useEffect(() => {
    let live = true;
    const started = Date.now();
    const tick = async () => {
      if (!live) return;
      try {
        const r = await api.post<{ status: string }>(`/me/wallet/topups/${topupId}/verify`);
        if (!live) return;
        if (r.status === "succeeded") return onEnd("succeeded");
        if (r.status === "failed" || r.status === "cancelled") return onEnd("failed");
      } catch {
        /* network: try again at the next tick */
      }
      if (Date.now() - started > 3 * 60_000) setLate(true);
      if (Date.now() - started < 10 * 60_000) timer = setTimeout(tick, 5000);
    };
    let timer = setTimeout(tick, 5000);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topupId]);
  return (
    <section className="card space-y-4 p-6 text-center">
      <Smartphone className="mx-auto h-10 w-10 animate-pulse text-gold-500" aria-hidden="true" />
      <h2 className="font-display text-lg font-bold text-ink">{l("Validez le paiement sur votre téléphone", "Confirm the payment on your phone")}</h2>
      <p className="text-sm text-slate-600">{l(`Une demande a été envoyée au ${phone}. Tapez votre code secret Mobile Money pour confirmer.`, `A request was sent to ${phone}. Type your Mobile Money PIN to confirm.`)}</p>
      {late && (
        <>
          <p className="text-sm text-slate-600">{l("Rien reçu ? Vérifiez votre solde Mobile Money et le numéro, puis réessayez.", "Nothing received? Check your Mobile Money balance and the number, then try again.")}</p>
          <button type="button" className="btn-outline w-full" onClick={() => onEnd("retry")}>{l("Réessayer", "Try again")}</button>
        </>
      )}
    </section>
  );
}

function TopupForm({ data, busy, act, initialAmount = "", title }: { data: WalletData; busy: boolean; act: Act; initialAmount?: string; title?: string }) {
  const { lang } = useI18n();
  const l = L(lang);
  const direct = data.directChannels ?? [];
  // Mobile Money in the app first (MTN, Orange), then the secure card page, then transfers checked by the team.
  const methods = [...direct, ...(data.online ? ["online"] : []), ...new Set(data.collectionAccounts.map((a) => a.method))];
  const [method, setMethod] = useState(methods[0] ?? "");
  const [amount, setAmount] = useState(initialAmount);
  const [phone, setPhone] = useState("");
  const [reference, setReference] = useState("");
  const [waiting, setWaiting] = useState<{ topupId: string; phone: string } | null>(null);
  const accounts = data.collectionAccounts.filter((a) => a.method === method);
  const isDirect = direct.includes(method);

  if (!methods.length) {
    return (
      <section className="card space-y-2 p-6">
        <h2 className="font-display text-lg font-bold text-ink">{l("Recharger mon compte", "Top up my account")}</h2>
        <p className="text-sm text-slate-600">{l("La recharge n'est pas encore ouverte dans votre pays. Elle sera disponible dès que NOHIVO y aura configuré ses moyens de paiement.", "Top-ups are not open in your country yet. They will be available once NOHIVO has set up payment methods there.")}</p>
      </section>
    );
  }

  if (waiting) {
    return (
      <DirectPaymentWait
        topupId={waiting.topupId}
        phone={waiting.phone}
        onEnd={(status) => {
          setWaiting(null);
          if (status === "retry") return;
          void act(async () => {
            if (status === "failed") throw new ApiRequestError(400, "topup_failed");
          }, l("Paiement reçu : votre portefeuille est rechargé.", "Payment received: your wallet is topped up."));
          if (status === "succeeded") setAmount("");
        }}
      />
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const amountMinor = toMinor(Number(amount), data.currency);
    if (isDirect) {
      await act(async () => {
        const r = await api.post<{ topupId: string; direct: boolean; redirectUrl?: string }>("/me/wallet/topups", { amountMinor, method: "online", channel: method, payerPhone: phone });
        if (r.direct) setWaiting({ topupId: r.topupId, phone });
        // Direct payment not available on the account yet: the secure Notch Pay page takes over.
        else if (r.redirectUrl) window.location.href = r.redirectUrl;
      }, () => undefined);
      return;
    }
    if (method === "online") {
      await act(async () => {
        const r = await api.post<{ redirectUrl: string }>("/me/wallet/topups", { amountMinor, method, payerPhone: phone || undefined });
        window.location.href = r.redirectUrl;
      }, l("Redirection vers la page de paiement...", "Redirecting to the payment page..."));
      return;
    }
    const ok = await act(() => api.post("/me/wallet/topups", { amountMinor, method, payerPhone: phone || undefined, reference }),
      l("Recharge déclarée. Votre solde sera crédité dès que l'équipe NOHIVO aura vérifié le transfert.", "Top-up submitted. Your balance will be credited once the NOHIVO team has checked the transfer."));
    if (ok) { setAmount(""); setReference(""); }
  };

  return (
    <form className="card space-y-4 p-6" onSubmit={submit}>
      <h2 className="font-display text-lg font-bold text-ink">{title ?? l("Recharger mon compte", "Top up my account")}</h2>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={l("Moyen de paiement", "Payment method")}>
        {methods.map((m) => (
          <button type="button" key={m} role="radio" aria-checked={method === m} onClick={() => setMethod(m)}
            className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium ${method === m ? "border-brand-700 bg-brand-700 text-white" : "border-slate-200 text-slate-700 hover:border-brand-300"}`}>
            <MethodIcon method={m} />{CHANNEL_LABEL[m] ?? (m === "online" && direct.length ? l("Carte bancaire", "Bank card") : methodLabel(m, lang))}
          </button>
        ))}
      </div>
      <Field label={`${l("Montant", "Amount")} · ${data.currency === "XAF" ? "FCFA" : data.currency}`}>
        <input className="input" type="number" min={["XAF", "XOF", "GNF", "RWF"].includes(data.currency) ? 100 : 1} step="any" required value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      {isDirect ? (
        <Field label={l(`Numéro ${CHANNEL_LABEL[method]}`, `${CHANNEL_LABEL[method]} number`)}>
          <input className="input" type="tel" inputMode="tel" autoComplete="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="6 90 00 00 00" />
        </Field>
      ) : method === "online" ? (
        <p className="text-sm text-slate-600">{direct.length
          ? l("Vous serez redirigé vers la page sécurisée Notch Pay pour payer par carte.", "You will be redirected to the secure Notch Pay page to pay by card.")
          : l("Vous serez redirigé vers la page sécurisée Notch Pay pour payer par Mobile Money ou carte. Le solde est crédité dès la confirmation du paiement.", "You will be redirected to the secure Notch Pay page to pay by Mobile Money or card. The balance is credited as soon as the payment is confirmed.")}</p>
      ) : (
        <>
          <div className="rounded-xl bg-ivory p-4 text-sm">
            <p className="font-semibold text-ink">{l("1. Envoyez le montant à NOHIVO", "1. Send the amount to NOHIVO")}</p>
            {accounts.map((a, i) => (
              <p key={i} className="mt-1">{methodLabel(a.method, lang)} : <strong className="select-all">{a.number}</strong> · {a.holder}</p>
            ))}
            <p className="mt-3 font-semibold text-ink">{l("2. Indiquez la référence reçue par SMS", "2. Enter the reference received by SMS")}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={l("Numéro utilisé pour payer", "Number used to pay")}>
              <input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+237 6..." />
            </Field>
            <Field label={l("Référence de la transaction", "Transaction reference")}>
              <input className="input" required minLength={4} value={reference} onChange={(e) => setReference(e.target.value)} />
            </Field>
          </div>
        </>
      )}
      <button className="btn-gold w-full" disabled={busy}>{isDirect ? l("Payer", "Pay") : method === "online" ? l("Payer et recharger", "Pay and top up") : l("Déclarer ma recharge", "Submit my top-up")}</button>
    </form>
  );
}

/**
 * Top-up from an order screen (NOHIVO RIDE, Romaric 2026-12-20): the missing amount is filled in, the client pays without
 * leaving the order, and `onDone` reloads the balance.
 */
export function QuickTopup({ missingMinor, onDone }: { missingMinor: number; onDone: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<WalletData | null>(null);
  const action = useAction();
  useEffect(() => { api.get<WalletData>("/me/wallet").then(setData).catch(() => setData(null)); }, []);
  if (!data) return null;
  const units = ["XAF", "XOF", "GNF", "RWF"].includes(data.currency) ? 0 : 2;
  const major = units === 0 ? Math.ceil(missingMinor / 100) * 100 : Math.ceil(missingMinor / 100);
  const act: Act = (fn, success) => action.run(fn, success).then((ok) => { onDone(); return ok; });
  return (
    <div className="space-y-2">
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <TopupForm data={data} busy={action.busy} act={act} initialAmount={String(major)} title={l("Recharger ce qui manque", "Top up what is missing")} />
    </div>
  );
}

type WalletRow = WalletData["wallets"][number];

/** The five amounts a wallet keeps apart: top-ups, bonuses, commissions, pending, and what can be withdrawn. */
function Balances({ data, w, panel, onPick }: { data: WalletData; w: WalletRow; panel: "topup" | "withdraw" | null; onPick: (p: "topup" | "withdraw") => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const money = (v: number) => formatMoney(v, w.currency, lang);
  const pending = data.pendingRewards.find((p) => p.currency === w.currency);
  const pendingTotal = (pending?.bonusMinor ?? 0) + (pending?.commissionMinor ?? 0);
  const threshold = data.commissionThresholds[w.currency] ?? 0;
  const earningsMin = data.earningsThresholds?.[w.currency] ?? 0;
  const commissionOut = w.commissionMinor >= threshold ? w.commissionMinor : 0;
  const withdrawable = commissionOut + (data.canWithdraw && w.balanceMinor >= earningsMin ? w.balanceMinor : 0);
  const rate = `${(data.referral.bonusRateBp / 100).toLocaleString(lang)} %`;
  const tile = (label: string, value: string, hint: string, strong = false, action?: "topup" | "withdraw") => (
    <div className={`relative rounded-2xl p-3 sm:p-4 ${action ? "pr-16 sm:pr-20" : ""} ${strong ? "col-span-2 bg-brand-900 text-white lg:col-span-1" : "border border-slate-200 bg-white"}`}>
      {action && <WalletAction kind={action} panel={panel} onPick={onPick} />}
      <p className={`text-xs ${strong ? "text-gold-100" : "text-slate-500"}`}>{label}</p>
      <p className={`mt-1 font-display font-bold ${strong ? "text-2xl" : "text-lg text-ink sm:text-2xl"}`}>{value}</p>
      <p className={`mt-1 text-xs ${strong ? "text-gold-100" : "text-slate-500"}`}>{hint}</p>
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {tile(data.canWithdraw ? l("Solde : recharges et gains", "Balance: top-ups and earnings") : l("Solde des recharges", "Top-up balance"), money(w.balanceMinor),
        w.pendingWithdrawalMinor > 0 ? l("Retrait en cours : ", "Withdrawal in progress: ") + money(w.pendingWithdrawalMinor) : l("Pour payer courses, livraisons et interventions", "To pay rides, deliveries and jobs"), true)}
      {tile(l("Rechargé", "Topped up"), money(w.toppedUpMinor ?? 0), l("Dépensé : ", "Spent: ") + money(w.spentMinor ?? 0) + ((w.refundedMinor ?? 0) > 0 ? l(" · remboursé : ", " · refunded: ") + money(w.refundedMinor ?? 0) : ""), false, "topup")}
      {tile(l("Bonus", "Bonuses"), money(w.bonusMinor), l(`${rate} de chaque course payée par portefeuille · reçu au total : `, `${rate} of every wallet ride · received in total: `) + money(w.bonusEarnedMinor ?? 0))}
      {tile(l("Commissions de parrainage", "Referral commissions"), money(w.commissionMinor), l("Gagné au total : ", "Earned in total: ") + money(w.commissionEarnedMinor))}
      {pendingTotal > 0 && tile(l("En attente de validation", "Pending validation"), money(pendingTotal), l("Anciens bonus et commissions", "Earlier bonuses and commissions"))}
      {tile(l("Disponible pour retrait", "Available to withdraw"), money(withdrawable),
        data.canWithdraw ? l("Retrait dès ", "Withdrawal from ") + money(earningsMin) : w.commissionMinor < threshold ? l("Commissions retirables dès ", "Commissions withdrawable from ") + money(threshold) : l("Commissions", "Commissions"), false, "withdraw")}
    </div>
  );
}

/** The user's own referral programme: code, link, referees and rates. */
function ReferralCard({ data }: { data: WalletData }) {
  const { lang } = useI18n();
  const l = L(lang);
  const r = data.referral;
  return (
    <section className="card space-y-4 p-6">
      <div>
        <h2 className="font-display text-lg font-bold text-ink">{l("Parrainez vos proches", "Refer your friends")}</h2>
        <p className="mt-1 text-sm text-slate-600">
          {l(`Votre code est votre identifiant NOHIVO. Chaque professionnel qui l'indique comme intermédiaire vous rapporte ${(r.userRateBp / 100).toLocaleString(lang)} % de chaque course qu'on lui paie avec le portefeuille.`,
            `Your code is your NOHIVO identifier. Every professional who enters it as their intermediary earns you ${(r.userRateBp / 100).toLocaleString(lang)} % of every ride paid to them with the wallet.`)}
        </p>
      </div>
      {r.codeActive === false
        ? <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{l(`Votre code ${r.code} sera actif dès que NOHIVO aura vérifié votre compte. Personne ne peut l'utiliser avant.`, `Your code ${r.code} will work as soon as NOHIVO has verified your account. Nobody can use it before then.`)}</p>
        : <ShareCode code={r.code} message={l("Rejoins NOHIVO : mets mon identifiant comme intermédiaire.", "Join NOHIVO: enter my identifier as your intermediary.")} />}
      <Link to={`${window.location.pathname.replace(/\/portefeuille\/?$/, "")}/compte#filleuls`} className="flex items-center justify-between rounded-xl bg-ivory px-4 py-3 text-sm text-slate-600 hover:bg-slate-100">
        <span>{l("Filleuls inscrits : ", "Referees signed up: ")}<b className="text-ink">{r.referees}</b></span>
        <span className="font-semibold text-brand-700">{l("Voir", "See")}</span>
      </Link>
      {data.isPartner && (
        <p className="text-xs text-slate-500">{l(`Chauffeur ou livreur : vos chauffeurs parrainés (${r.driverRateBp / 100} %) se trouvent dans `, `Driver or rider: your referred drivers (${r.driverRateBp / 100} %) are in `)}
          <Link to="/ride#parrainage" className="text-brand-700 underline">{l("votre espace partenaire", "your partner space")}</Link>.
        </p>
      )}
    </section>
  );
}

/** Withdrawal of referral commissions, from 30 US dollars or the local equivalent. */
function CommissionWithdraw({ data, busy, act }: { data: WalletData; busy: boolean; act: Act }) {
  const { lang } = useI18n();
  const l = L(lang);
  const w = data.wallets.find((x) => x.commissionMinor > 0) ?? data.wallets[0];
  if (!w) return null;
  const threshold = data.commissionThresholds[w.currency] ?? 0;
  if (w.commissionMinor < threshold) {
    const pct = threshold ? Math.min(100, Math.round((w.commissionMinor / threshold) * 100)) : 0;
    return (
      <section className="card space-y-3 p-6">
        <h2 className="font-display text-lg font-bold text-ink">{l("Retirer mes commissions", "Withdraw my commissions")}</h2>
        <p className="text-sm text-slate-600">
          {l("Le retrait des commissions est possible dès ", "Commissions can be withdrawn from ")}<b>{formatMoney(threshold, w.currency, lang)}</b>
          {l(" (30 $ ou l'équivalent dans votre monnaie).", " (30 US dollars or the local equivalent).")}
        </p>
        <div className="h-3 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-gold-500" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-xs text-slate-500">{formatMoney(w.commissionMinor, w.currency, lang)} / {formatMoney(threshold, w.currency, lang)}</p>
      </section>
    );
  }
  return <WithdrawForm data={data} busy={busy} act={act} source="commission" />;
}

function WithdrawForm({ data, busy, act, source }: { data: WalletData; busy: boolean; act: Act; source: "earnings" | "commission" }) {
  const { lang } = useI18n();
  const l = L(lang);
  const commission = source === "commission";
  const wallet = data.wallets.find((w) => (commission ? w.commissionMinor : w.balanceMinor) > 0) ?? data.wallets[0];
  const [method, setMethod] = useState(data.withdrawMethods[0] ?? "bank_transfer");
  const [amount, setAmount] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  // Bank or Mobile Money details not yet confirmed: a code is sent by e-mail and must be entered before the request goes.
  const [pending, setPending] = useState<PayoutPending | null>(null);
  const [code, setCode] = useState("");
  useEffect(() => { setPending(null); setCode(""); }, [method, accountNumber, accountName]);
  if (!wallet) return null;
  const available = commission ? wallet.commissionMinor : wallet.balanceMinor;
  const threshold = commission ? data.commissionThresholds[wallet.currency] ?? 0 : data.earningsThresholds?.[wallet.currency] ?? 0;
  const units = ["XAF", "XOF", "GNF", "RWF"].includes(wallet.currency) ? 1 : 100;
  const amountMinor = amount ? toMinor(Number(amount), wallet.currency) : 0;
  const fee = amountMinor > 0 ? Math.floor((amountMinor * data.withdrawalFee.bp) / 10000) + data.withdrawalFee.fixedMinor : 0;
  const net = amountMinor - fee;

  const send = async (withCode: boolean) => {
    let waiting = false;
    const ok = await act(async () => {
      const r = await api.post("/me/wallet/withdrawals", {
        source, amountMinor, currency: wallet.currency, method, accountNumber, accountName, payoutCode: withCode && code ? code : undefined,
      });
      waiting = isPayoutPending(r);
      if (isPayoutPending(r)) setPending(r);
      return r;
    }, (r) => isPayoutPending(r)
      ? l("Un code de confirmation vient de vous être envoyé par e-mail.", "A confirmation code has just been sent to you by e-mail.")
      : l("Demande de retrait envoyée. Le montant est réservé et vous sera envoyé par l'équipe NOHIVO.", "Withdrawal request sent. The amount is set aside and will be sent to you by the NOHIVO team."));
    if (ok && !waiting) { setAmount(""); setPending(null); setCode(""); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(!!pending);
  };

  return (
    <form className="card space-y-4 p-6" onSubmit={submit}>
      <h2 className="font-display text-lg font-bold text-ink">{commission ? l("Retirer mes commissions", "Withdraw my commissions") : l("Retirer mes gains", "Withdraw my earnings")}</h2>
      <p className="text-sm text-slate-600">{commission
        ? l("Vos commissions de parrainage ont atteint le seuil de retrait. Chaque retrait est vérifié puis envoyé par l'équipe NOHIVO.", "Your referral commissions have reached the withdrawal threshold. Each withdrawal is checked then sent by the NOHIVO team.")
        : l("Retirez tout ou partie de vos gains à tout moment. Chaque retrait est vérifié puis envoyé par l'équipe NOHIVO.", "Withdraw all or part of your earnings at any time. Each withdrawal is checked then sent by the NOHIVO team.")}</p>
      <Field label={l("Recevoir par", "Receive by")}>
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
          {data.withdrawMethods.map((m) => <option key={m} value={m}>{methodLabel(m, lang)}</option>)}
        </select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={method === "bank_transfer" ? l("IBAN ou numéro de compte", "IBAN or account number") : method === "paypal" ? l("Adresse PayPal", "PayPal address") : l("Numéro de téléphone", "Phone number")}>
          <input className="input" required minLength={6} value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
        </Field>
        <Field label={l("Nom du titulaire", "Account holder")}>
          <input className="input" required minLength={2} value={accountName} onChange={(e) => setAccountName(e.target.value)} />
        </Field>
      </div>
      <Field label={`${l("Montant demandé", "Amount requested")} · ${wallet.currency === "XAF" ? "FCFA" : wallet.currency}`}
        hint={l("Disponible : ", "Available: ") + formatMoney(available, wallet.currency, lang) + (threshold ? l(" · minimum ", " · minimum ") + formatMoney(threshold, wallet.currency, lang) : "")}>
        <div className="flex gap-2">
          <input className="input" type="number" min={threshold ? threshold / units : 1} step="any" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          <button type="button" className="btn-outline shrink-0" onClick={() => setAmount(String(available / units))}>{l("Tout", "All")}</button>
        </div>
      </Field>
      {amountMinor > 0 && (
        <dl className="grid grid-cols-3 gap-2 rounded-xl bg-ivory p-3 text-sm">
          <div><dt className="text-xs text-slate-500">{l("Demandé", "Requested")}</dt><dd className="font-semibold">{formatMoney(amountMinor, wallet.currency, lang)}</dd></div>
          <div><dt className="text-xs text-slate-500">{l("Frais", "Fee")}</dt><dd className="font-semibold">{formatMoney(fee, wallet.currency, lang)}</dd></div>
          <div><dt className="text-xs text-slate-500">{l("Net à recevoir", "Net received")}</dt><dd className="font-semibold text-brand-700">{formatMoney(Math.max(0, net), wallet.currency, lang)}</dd></div>
        </dl>
      )}
      {pending && <PayoutCodeBox pending={pending} code={code} setCode={setCode} busy={busy} onResend={() => { setCode(""); void send(false); }} />}
      <button className="btn-primary w-full" disabled={busy || available <= 0 || (!!pending && code.length !== 6)}>
        {pending ? l("Confirmer et demander le retrait", "Confirm and request withdrawal") : l("Demander le retrait", "Request withdrawal")}
      </button>
    </form>
  );
}

interface HistoryEntry {
  id: string; createdAt: string; category: string; kind: string; bucket: string; amountMinor: number; currency: string; status: string;
  balanceBeforeMinor: number | null; balanceAfterMinor: number | null; counterparty: string | null; note: string | null;
  originType: string | null; originId: string | null; rideService: string | null; pickupAddress: string | null; dropoffAddress: string | null;
  rateBp: number | null; baseMinor: number | null; method: string | null; accountNumber: string | null; feeMinor: number | null; netMinor: number | null;
  jobTitle: string | null;
}

export function categoryLabel(category: string, lang: string) {
  const l = L(lang);
  const map: Record<string, string> = {
    topup: l("Recharge du portefeuille", "Wallet top-up"),
    ride_bonus: l("Bonus sur une course", "Bonus on a ride"),
    delivery_bonus: l("Bonus sur une livraison", "Bonus on a delivery"),
    ride_payment: l("Paiement d'une course", "Ride payment"),
    delivery_payment: l("Paiement d'une livraison", "Delivery payment"),
    expedition_payment: l("Paiement d'une expédition", "Shipment payment"),
    driver_referral: l("Commission parrainage chauffeur (5 %)", "Driver referral commission (5 %)"),
    user_referral: l("Commission sur un professionnel parrainé", "Commission on a referred professional"),
    withdrawal_request: l("Demande de retrait", "Withdrawal request"),
    withdrawal_paid: l("Retrait effectué", "Withdrawal sent"),
    refund: l("Remboursement", "Refund"),
    adjustment: l("Ajustement financier", "Financial adjustment"),
    job_payment: l("Paiement d'une intervention", "Job payment"),
    earning: l("Paiement reçu", "Payment received"),
    subscription: l("Abonnement livreur ou chauffeur", "Rider or driver subscription"),
    nohivo_commission: l("Commission NOHIVO", "NOHIVO commission"),
    store_payment: l("Achat NOHIVO STORE", "NOHIVO STORE purchase"),
    store_commission: l("Commission NOHIVO STORE", "NOHIVO STORE commission"),
    place_payment: l("Réservation NOHIVO PLACE", "NOHIVO PLACE booking"),
    place_commission: l("Commission NOHIVO PLACE", "NOHIVO PLACE commission"),
    place_reversal: l("Reprise NOHIVO PLACE", "NOHIVO PLACE reversal"),
    ad_payment: l("Publicité NOHIVO ADS", "NOHIVO ADS advertising"),
  };
  return map[category] ?? category;
}

function bucketLabel(bucket: string, lang: string) {
  const l = L(lang);
  return ({ main: l("Solde", "Balance"), bonus: l("Bonus", "Bonuses"), commission: l("Commissions", "Commissions"), place: l("Revenus PLACE", "PLACE earnings") } as Record<string, string>)[bucket] ?? bucket;
}

/** Full, filterable financial history. */
function History({ reloadKey }: { reloadKey: unknown }) {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const [filters, setFilters] = useState({ from: "", to: "", category: "", status: "" });
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(Object.entries({ ...filters, page: String(page) }).filter(([, v]) => v));
    api.get<{ entries: HistoryEntry[]; hasMore: boolean }>(`/me/wallet/history?${q}`)
      .then((r) => { setEntries((prev) => (page === 1 ? r.entries : [...(prev ?? []), ...r.entries])); setHasMore(r.hasMore); setError(""); })
      .catch((e) => setError(errorText(e.code)));
  }, [filters, page, reloadKey, errorText]);

  const set = (k: keyof typeof filters) => (e: { target: { value: string } }) => { setPage(1); setFilters({ ...filters, [k]: e.target.value }); };
  const categories = ["topup", "ride_bonus", "delivery_bonus", "ride_payment", "delivery_payment", "expedition_payment", "driver_referral", "user_referral",
    "withdrawal_request", "withdrawal_paid", "refund", "adjustment", "job_payment", "earning", "subscription", "nohivo_commission"];
  const origin = (e: HistoryEntry) => {
    if (e.originType === "ride" && e.pickupAddress) return `${e.rideService === "flash" ? "NOHIVO DELIVERY" : "NOHIVO GO"} · ${e.pickupAddress} → ${e.dropoffAddress}`;
    if (e.originType === "subscription") return l("Abonnement du filleul", "Referee's subscription");
    if (e.originType === "job") return e.jobTitle ?? l("Intervention", "Job");
    if (e.originType === "topup") return methodLabel(e.method ?? "", lang);
    if (e.originType === "withdrawal") return `${methodLabel(e.method ?? "", lang)}${e.accountNumber ? " · " + e.accountNumber : ""}`;
    return null;
  };

  return (
    <section className="mt-8">
      <h2 className="mb-3 font-display text-xl font-bold text-ink">{l("Historique financier", "Financial history")}</h2>
      <div className="card mb-3 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={l("Du", "From")}><input className="input" type="date" value={filters.from} onChange={set("from")} /></Field>
        <Field label={l("Au", "To")}><input className="input" type="date" value={filters.to} onChange={set("to")} /></Field>
        <Field label={l("Type d'opération", "Operation type")}>
          <select className="input" value={filters.category} onChange={set("category")}>
            <option value="">{l("Toutes", "All")}</option>
            {categories.map((c) => <option key={c} value={c}>{categoryLabel(c, lang)}</option>)}
          </select>
        </Field>
        <Field label={l("Statut", "Status")}>
          <select className="input" value={filters.status} onChange={set("status")}>
            <option value="">{l("Tous", "All")}</option>
            <option value="completed">{l("Effectuée", "Completed")}</option>
            <option value="pending">{l("En attente", "Pending")}</option>
            <option value="review">{l("En vérification", "Under review")}</option>
            <option value="paid">{l("Retrait envoyé", "Withdrawal sent")}</option>
            <option value="rejected">{l("Refusé", "Rejected")}</option>
            <option value="cancelled">{l("Annulé", "Cancelled")}</option>
          </select>
        </Field>
      </div>
      {error && <Alert>{error}</Alert>}
      {!entries ? <Spinner /> : entries.length === 0 ? (
        <p className="card p-6 text-sm text-slate-600">{l("Aucune opération pour ces critères.", "No operation for these filters.")}</p>
      ) : (
        <ul className="card divide-y divide-slate-100">
          {entries.map((e) => {
            const credit = e.amountMinor > 0 && !e.category.startsWith("withdrawal");
            const shown = open === e.id;
            return (
              <li key={e.id} className="p-4 text-sm">
                <button type="button" className="flex w-full items-center justify-between gap-3 text-left" onClick={() => setOpen(shown ? null : e.id)} aria-expanded={shown}>
                  <span className="flex min-w-0 items-center gap-3">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${credit ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-600"}`}>
                      {credit ? <ArrowDownLeft className="h-4 w-4" aria-hidden="true" /> : <ArrowUpRight className="h-4 w-4" aria-hidden="true" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink">{categoryLabel(e.category, lang)}</span>
                      <span className="block truncate text-xs text-slate-500">{formatDateTime(e.createdAt, lang)}{origin(e) ? ` · ${origin(e)}` : ""}</span>
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <strong className={credit ? "text-brand-700" : "text-ink"}>{e.amountMinor > 0 ? "+" : ""}{formatMoney(e.amountMinor, e.currency, lang)}</strong>
                    <span className="mt-1 block">{moneyStatus(e.status, lang)}</span>
                  </span>
                </button>
                {shown && (
                  <dl className="mt-3 grid gap-x-4 gap-y-2 rounded-xl bg-ivory p-3 text-xs sm:grid-cols-2">
                    <div><dt className="text-slate-500">{l("Identifiant de transaction", "Transaction ID")}</dt><dd className="select-all break-all font-mono">{e.id}</dd></div>
                    <div><dt className="text-slate-500">{l("Date et heure", "Date and time")}</dt><dd>{new Date(e.createdAt).toLocaleString(lang === "en" ? "en-GB" : "fr-FR", { dateStyle: "full", timeStyle: "medium" })}</dd></div>
                    <div><dt className="text-slate-500">{l("Montant et devise", "Amount and currency")}</dt><dd>{formatMoney(e.amountMinor, e.currency, lang)} ({e.currency}) · {bucketLabel(e.bucket, lang)}</dd></div>
                    <div><dt className="text-slate-500">{e.amountMinor > 0 ? l("Expéditeur", "From") : l("Bénéficiaire", "To")}</dt><dd>{e.counterparty ?? "NOHIVO"}</dd></div>
                    {(e.rateBp != null || origin(e)) && (
                      <div className="sm:col-span-2"><dt className="text-slate-500">{l("Origine", "Origin")}</dt>
                        <dd>{origin(e)}{e.rateBp != null && e.baseMinor != null ? ` · ${e.rateBp / 100} % de ${formatMoney(e.baseMinor, e.currency, lang)}` : ""}</dd></div>
                    )}
                    {e.feeMinor != null && e.feeMinor > 0 && (
                      <div><dt className="text-slate-500">{l("Frais et net", "Fee and net")}</dt><dd>{formatMoney(e.feeMinor, e.currency, lang)} · {formatMoney(e.netMinor, e.currency, lang)}</dd></div>
                    )}
                    <div><dt className="text-slate-500">{l("Solde avant / après", "Balance before / after")}</dt>
                      <dd>{e.balanceBeforeMinor == null ? l("Pas encore crédité", "Not credited yet") : `${formatMoney(e.balanceBeforeMinor, e.currency, lang)} → ${formatMoney(e.balanceAfterMinor, e.currency, lang)}`}</dd></div>
                    {e.note && <div className="sm:col-span-2"><dt className="text-slate-500">{l("Note", "Note")}</dt><dd>{e.note}</dd></div>}
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {hasMore && <button type="button" className="btn-outline mt-3 w-full" onClick={() => setPage(page + 1)}>{l("Voir plus", "Show more")}</button>}
    </section>
  );
}
