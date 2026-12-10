import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowDownLeft, ArrowUpRight, Clock, CreditCard, Landmark, Smartphone, Wallet as WalletIcon } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../components/ui";
import { api, formatMoney, toMinor } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { formatDateTime, L, useAction } from "../lib/jobs";

interface WalletData {
  currency: string;
  wallets: { id: string; currency: string; balanceMinor: number; pendingWithdrawalMinor: number }[];
  transactions: { id: string; kind: string; amountMinor: number; balanceAfterMinor: number; currency: string; note: string | null; createdAt: string; requestId: string | null; title: string | null }[];
  topups: { id: string; amountMinor: number; currency: string; provider: string; method: string; reference: string | null; status: string; note: string | null; createdAt: string }[];
  withdrawals: { id: string; amountMinor: number; currency: string; method: string; accountNumber: string; accountName: string; status: string; reference: string | null; note: string | null; createdAt: string }[];
  dueCommissions: { currency: string; amountMinor: number; count: number }[];
  canWithdraw: boolean;
  online: boolean;
  collectionAccounts: { method: string; number: string; holder: string }[];
}

export function methodLabel(method: string, lang: string) {
  const fr: Record<string, string> = { mtn_momo: "MTN Mobile Money", orange_money: "Orange Money", wave: "Wave", bank_transfer: "Virement bancaire", online: "Paiement en ligne", wallet: "Portefeuille" };
  const en: Record<string, string> = { ...fr, bank_transfer: "Bank transfer", online: "Online payment", wallet: "Wallet" };
  return (lang === "en" ? en : fr)[method] ?? method;
}

function kindLabel(kind: string, lang: string) {
  const l = L(lang);
  const map: Record<string, string> = {
    topup: l("Recharge", "Top-up"),
    booking_payment: l("Paiement d'une intervention", "Job payment"),
    booking_refund: l("Remboursement", "Refund"),
    booking_earning: l("Paiement reçu", "Payment received"),
    commission: l("Commission NOHIVO", "NOHIVO commission"),
    withdrawal: l("Retrait", "Withdrawal"),
    withdrawal_reversal: l("Retrait annulé, recrédité", "Withdrawal reversed"),
    adjustment: l("Ajustement", "Adjustment"),
    subscription: l("Abonnement livreur ou chauffeur", "Rider or driver subscription"),
  };
  return map[kind] ?? kind;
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

  const act = (fn: () => Promise<unknown>, success: string) => action.run(fn, success).then((ok) => { load(); return ok; });

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <PageTitle sub={data.canWithdraw
        ? l("Rechargez pour payer vos interventions, recevez vos paiements et retirez vos gains à tout moment.", "Top up to pay for jobs, receive your payments and withdraw your earnings at any time.")
        : l("Rechargez votre compte pour payer vos interventions en toute sécurité. L'argent n'est versé au professionnel qu'après votre confirmation.", "Top up your account to pay for jobs safely. The professional is only paid after you confirm.")}>
        {l("Mon portefeuille", "My wallet")}
      </PageTitle>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.wallets.map((w) => (
          <div key={w.id} className="card bg-brand-900 p-6 text-white">
            <p className="flex items-center gap-2 text-sm text-gold-100"><WalletIcon className="h-4 w-4" aria-hidden="true" />{l("Solde disponible", "Available balance")}</p>
            <p className="mt-2 font-display text-3xl font-bold">{formatMoney(w.balanceMinor, w.currency, lang)}</p>
            {w.pendingWithdrawalMinor > 0 && (
              <p className="mt-2 text-xs text-gold-100">{l("Retrait en cours : ", "Withdrawal in progress: ")}{formatMoney(w.pendingWithdrawalMinor, w.currency, lang)}</p>
            )}
          </div>
        ))}
        {data.dueCommissions.map((d) => (
          <div key={d.currency} className="card border-gold-300 p-6">
            <p className="text-sm text-slate-500">{l("Commissions à régler", "Commissions due")}</p>
            <p className="mt-2 text-2xl font-bold text-gold-700">{formatMoney(d.amountMinor, d.currency, lang)}</p>
            <button className="btn-outline mt-3" disabled={action.busy}
              onClick={() => act(() => api.post("/me/wallet/pay-commissions", { currency: d.currency }), l("Commissions réglées avec votre solde.", "Commissions paid with your balance."))}>
              {l("Régler avec mon solde", "Pay with my balance")}
            </button>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <TopupForm data={data} busy={action.busy} act={act} />
        {data.canWithdraw && <WithdrawForm data={data} busy={action.busy} act={act} />}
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

      <section className="mt-6">
        <h2 className="mb-3 font-display text-xl font-bold text-ink">{l("Historique", "History")}</h2>
        {data.transactions.length === 0 ? (
          <p className="card p-6 text-sm text-slate-600">{l("Aucun mouvement pour le moment.", "No movements yet.")}</p>
        ) : (
          <ul className="card divide-y divide-slate-100">
            {data.transactions.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 p-4 text-sm">
                <span className="flex items-center gap-3">
                  <span className={`flex h-9 w-9 items-center justify-center rounded-full ${t.amountMinor > 0 ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-600"}`}>
                    {t.amountMinor > 0 ? <ArrowDownLeft className="h-4 w-4" aria-hidden="true" /> : <ArrowUpRight className="h-4 w-4" aria-hidden="true" />}
                  </span>
                  <span>
                    <span className="font-semibold text-ink">{kindLabel(t.kind, lang)}</span>
                    {t.requestId && <> · <Link className="text-brand-700 underline" to={`/demandes/${t.requestId}`}>{t.title}</Link></>}
                    <span className="block text-xs text-slate-500">{formatDateTime(t.createdAt, lang)}{t.note ? ` · ${t.note}` : ""}</span>
                  </span>
                </span>
                <span className="text-right">
                  <strong className={t.amountMinor > 0 ? "text-brand-700" : "text-ink"}>{t.amountMinor > 0 ? "+" : ""}{formatMoney(t.amountMinor, t.currency, lang)}</strong>
                  <span className="block text-xs text-slate-500">{l("Solde : ", "Balance: ")}{formatMoney(t.balanceAfterMinor, t.currency, lang)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {(data.topups.some((t) => t.status !== "pending") || data.withdrawals.some((w) => w.status !== "pending")) && (
        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          {data.topups.some((t) => t.status !== "pending") && <div>
            <h3 className="mb-2 font-semibold text-ink">{l("Recharges", "Top-ups")}</h3>
            <ul className="card divide-y divide-slate-100 text-sm">
              {data.topups.filter((t) => t.status !== "pending").map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 p-3">
                  <span>{formatMoney(t.amountMinor, t.currency, lang)} · {methodLabel(t.method, lang)}{t.note && <span className="block text-xs text-slate-500">{t.note}</span>}</span>
                  {moneyStatus(t.status, lang)}
                </li>
              ))}
            </ul>
          </div>}
          {data.withdrawals.some((w) => w.status !== "pending") && (
            <div>
              <h3 className="mb-2 font-semibold text-ink">{l("Retraits", "Withdrawals")}</h3>
              <ul className="card divide-y divide-slate-100 text-sm">
                {data.withdrawals.filter((w) => w.status !== "pending").map((w) => (
                  <li key={w.id} className="flex items-center justify-between gap-2 p-3">
                    <span>{formatMoney(w.amountMinor, w.currency, lang)} · {methodLabel(w.method, lang)}
                      <span className="block text-xs text-slate-500">{w.reference ? l("Référence : ", "Reference: ") + w.reference : w.note}</span>
                    </span>
                    {moneyStatus(w.status, lang)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

type Act = (fn: () => Promise<unknown>, success: string) => Promise<boolean>;

function MethodIcon({ method }: { method: string }) {
  if (method === "bank_transfer") return <Landmark className="h-4 w-4" aria-hidden="true" />;
  if (method === "online") return <CreditCard className="h-4 w-4" aria-hidden="true" />;
  return <Smartphone className="h-4 w-4" aria-hidden="true" />;
}

function TopupForm({ data, busy, act }: { data: WalletData; busy: boolean; act: Act }) {
  const { lang } = useI18n();
  const l = L(lang);
  const methods = [...(data.online ? ["online"] : []), ...new Set(data.collectionAccounts.map((a) => a.method))];
  const [method, setMethod] = useState(methods[0] ?? "");
  const [amount, setAmount] = useState("");
  const [phone, setPhone] = useState("");
  const [reference, setReference] = useState("");
  const accounts = data.collectionAccounts.filter((a) => a.method === method);

  if (!methods.length) {
    return (
      <section className="card space-y-2 p-6">
        <h2 className="font-display text-lg font-bold text-ink">{l("Recharger mon compte", "Top up my account")}</h2>
        <p className="text-sm text-slate-600">{l("La recharge n'est pas encore ouverte dans votre pays. Elle sera disponible dès que NOHIVO y aura configuré ses moyens de paiement.", "Top-ups are not open in your country yet. They will be available once NOHIVO has set up payment methods there.")}</p>
      </section>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const amountMinor = toMinor(Number(amount), data.currency);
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
      <h2 className="font-display text-lg font-bold text-ink">{l("Recharger mon compte", "Top up my account")}</h2>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={l("Moyen de paiement", "Payment method")}>
        {methods.map((m) => (
          <button type="button" key={m} role="radio" aria-checked={method === m} onClick={() => setMethod(m)}
            className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium ${method === m ? "border-brand-700 bg-brand-700 text-white" : "border-slate-200 text-slate-700 hover:border-brand-300"}`}>
            <MethodIcon method={m} />{methodLabel(m, lang)}
          </button>
        ))}
      </div>
      <Field label={`${l("Montant", "Amount")} · ${data.currency === "XAF" ? "FCFA" : data.currency}`}>
        <input className="input" type="number" min={["XAF", "XOF", "GNF", "RWF"].includes(data.currency) ? 100 : 1} step="any" required value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      {method === "online" ? (
        <p className="text-sm text-slate-600">{l("Vous serez redirigé vers la page sécurisée Notch Pay pour payer par Mobile Money ou carte. Le solde est crédité dès la confirmation du paiement.", "You will be redirected to the secure Notch Pay page to pay by Mobile Money or card. The balance is credited as soon as the payment is confirmed.")}</p>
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
      <button className="btn-gold w-full" disabled={busy}>{method === "online" ? l("Payer et recharger", "Pay and top up") : l("Déclarer ma recharge", "Submit my top-up")}</button>
    </form>
  );
}

function WithdrawForm({ data, busy, act }: { data: WalletData; busy: boolean; act: Act }) {
  const { lang } = useI18n();
  const l = L(lang);
  const wallet = data.wallets.find((w) => w.balanceMinor > 0) ?? data.wallets[0];
  const [method, setMethod] = useState("mtn_momo");
  const [amount, setAmount] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  if (!wallet) return null;
  const units = ["XAF", "XOF", "GNF", "RWF"].includes(wallet.currency) ? 1 : 100;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await act(() => api.post("/me/wallet/withdrawals", { amountMinor: toMinor(Number(amount), wallet.currency), currency: wallet.currency, method, accountNumber, accountName }),
      l("Demande de retrait envoyée. Le montant est réservé et vous sera envoyé par l'équipe NOHIVO.", "Withdrawal request sent. The amount is set aside and will be sent to you by the NOHIVO team."));
    if (ok) setAmount("");
  };

  return (
    <form className="card space-y-4 p-6" onSubmit={submit}>
      <h2 className="font-display text-lg font-bold text-ink">{l("Retirer mes gains", "Withdraw my earnings")}</h2>
      <p className="text-sm text-slate-600">{l("Retirez tout ou partie de votre solde à tout moment. Chaque retrait est vérifié puis envoyé par l'équipe NOHIVO.", "Withdraw all or part of your balance at any time. Each withdrawal is checked then sent by the NOHIVO team.")}</p>
      <Field label={l("Recevoir par", "Receive by")}>
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
          {["mtn_momo", "orange_money", "wave", "bank_transfer"].map((m) => <option key={m} value={m}>{methodLabel(m, lang)}</option>)}
        </select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={method === "bank_transfer" ? l("IBAN ou numéro de compte", "IBAN or account number") : l("Numéro de téléphone", "Phone number")}>
          <input className="input" required minLength={6} value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
        </Field>
        <Field label={l("Nom du titulaire", "Account holder")}>
          <input className="input" required minLength={2} value={accountName} onChange={(e) => setAccountName(e.target.value)} />
        </Field>
      </div>
      <Field label={`${l("Montant", "Amount")} · ${wallet.currency === "XAF" ? "FCFA" : wallet.currency}`}
        hint={l("Disponible : ", "Available: ") + formatMoney(wallet.balanceMinor, wallet.currency, lang)}>
        <div className="flex gap-2">
          <input className="input" type="number" min="1" step="any" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          <button type="button" className="btn-outline shrink-0" onClick={() => setAmount(String(wallet.balanceMinor / units))}>{l("Tout", "All")}</button>
        </div>
      </Field>
      <button className="btn-primary w-full" disabled={busy || wallet.balanceMinor <= 0}>{l("Demander le retrait", "Request withdrawal")}</button>
    </form>
  );
}
