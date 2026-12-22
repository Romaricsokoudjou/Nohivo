import { hasAny, isSuperAdmin } from "../../lib/perms";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Plus, Trash2 } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDateTime, useAction } from "../../lib/jobs";
import { methodLabel, moneyStatus } from "../Wallet";
import { isPayoutPending, PayoutCodeBox, type PayoutPending } from "../../components/PayoutCode";
import { flag } from "../../lib/ref";

interface Summary {
  balances: { currency: string; balanceMinor: number; wallets: number }[];
  held: { currency: string; heldMinor: number; bookings: number }[];
  pending: { topups: number; withdrawals: number };
}
interface Topup {
  id: string; amountMinor: number; currency: string; provider: string; method: string; payerPhone: string | null; reference: string | null;
  status: string; note: string | null; createdAt: string; userName: string; email: string | null; phone: string | null; country: string;
}
interface Withdrawal {
  id: string; amountMinor: number; feeMinor: number; netMinor: number | null; source: string; currency: string; method: string; accountNumber: string; accountName: string; status: string;
  reference: string | null; note: string | null; createdAt: string; userName: string; email: string | null; phone: string | null;
  proName: string | null; proSlug: string | null; verification: string | null;
  needsSecond?: boolean; approvedById?: string | null; approvedByName?: string | null;
}
type Account = { method: string; number: string; holder: string };

const SOURCE_LABEL: Record<string, string> = { commission: "Commissions de parrainage", earnings: "Gains", platform: "Compte NOHIVO", admin: "Compte administrateur" };
const PAYOUT_METHODS = ["bank_transfer", "mtn_momo", "orange_money", "wave", "moov_money", "airtel_money", "mpesa", "paypal"] as const;
type Balance = { currency: string; balanceMinor: number };

export function AdminWallet() {
  const { user } = useAuth();
  const canManage = hasAny(user, "finance.manage", "cash.manage");
  const [tab, setTab] = useState<"withdrawals" | "topups" | "accounts" | "nohivo">("withdrawals");
  const [summary, setSummary] = useState<Summary | null>(null);
  const loadSummary = useCallback(() => { api.get<Summary>("/admin/wallet/summary").then(setSummary); }, []);
  useEffect(loadSummary, [loadSummary]);

  return (
    <>
      <PageTitle sub="Recharges des clients, argent conservé pendant les interventions et retraits des professionnels.">Portefeuilles</PageTitle>
      {summary && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {summary.balances.filter((b) => b.wallets > 0).map((b) => (
            <div key={b.currency} className="card p-4">
              <p className="text-xs text-slate-500">Soldes des utilisateurs · {b.currency}</p>
              <p className="mt-1 text-xl font-bold text-brand-700">{formatMoney(b.balanceMinor, b.currency, "fr")}</p>
              <p className="text-xs text-slate-500">{b.wallets} portefeuille(s) approvisionné(s)</p>
            </div>
          ))}
          {summary.held.map((h) => (
            <div key={"h" + h.currency} className="card p-4">
              <p className="text-xs text-slate-500">Conservé pendant les interventions · {h.currency}</p>
              <p className="mt-1 text-xl font-bold text-gold-700">{formatMoney(h.heldMinor, h.currency, "fr")}</p>
              <p className="text-xs text-slate-500">{h.bookings} intervention(s) payée(s), non confirmée(s)</p>
            </div>
          ))}
          <div className="card p-4">
            <p className="text-xs text-slate-500">À traiter</p>
            <p className="mt-1 text-sm"><strong>{summary.pending.withdrawals}</strong> retrait(s) · <strong>{summary.pending.topups}</strong> recharge(s)</p>
          </div>
        </div>
      )}
      <div className="mb-4 flex flex-wrap gap-2">
        {([["withdrawals", "Retraits"], ["topups", "Recharges"], ["accounts", "Comptes de réception"], ["nohivo", "Compte NOHIVO et mon compte"]] as const).filter(([k]) => k !== "nohivo" || isSuperAdmin(user)).map(([k, label]) => (
          <button key={k} className={`badge px-3 py-1.5 ${tab === k ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === "withdrawals" && <Withdrawals canManage={canManage} onChange={loadSummary} />}
      {tab === "topups" && <Topups canManage={canManage} onChange={loadSummary} />}
      {tab === "accounts" && <Accounts canManage={canManage} />}
      {tab === "nohivo" && isSuperAdmin(user) && <NohivoAccounts canManage={canManage} onChange={loadSummary} />}
    </>
  );
}

function StatusTabs<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="mb-3 flex flex-wrap gap-2 text-sm">
      {options.map(([k, label]) => (
        <button key={k} className={`rounded-full px-3 py-1 ${value === k ? "bg-gold-100 font-semibold text-brand-900" : "text-slate-600 hover:bg-slate-100"}`} onClick={() => onChange(k)}>{label}</button>
      ))}
    </div>
  );
}

function Withdrawals({ canManage, onChange }: { canManage: boolean; onChange: () => void }) {
  const [status, setStatus] = useState<"pending" | "paid" | "rejected" | "cancelled">("pending");
  const [rows, setRows] = useState<Withdrawal[] | null>(null);
  const load = useCallback(() => { api.get<{ withdrawals: Withdrawal[] }>(`/admin/wallet/withdrawals${qs({ status })}`).then((d) => setRows(d.withdrawals)); }, [status]);
  useEffect(load, [load]);
  return (
    <>
      <StatusTabs value={status} onChange={setStatus} options={[["pending", "À envoyer"], ["paid", "Envoyés"], ["rejected", "Refusés"], ["cancelled", "Annulés"]]} />
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-6 text-sm text-slate-500">Aucun retrait.</p> : (
        <ul className="space-y-3">
          {rows.map((w) => (
            <li key={w.id} className="card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="text-sm">
                  <p className="text-lg font-bold text-ink">{formatMoney(w.amountMinor, w.currency, "fr")}
                    <span className={`badge ml-2 align-middle ${w.source === "commission" || w.source === "platform" ? "bg-gold-100 text-brand-900" : "bg-slate-100 text-slate-700"}`}>{SOURCE_LABEL[w.source] ?? "Gains"}</span>
                  </p>
                  <p className="text-slate-600">Frais : {formatMoney(w.feeMinor, w.currency, "fr")} · <strong>Net à envoyer : {formatMoney(w.netMinor ?? w.amountMinor, w.currency, "fr")}</strong></p>
                  <p>{methodLabel(w.method, "fr")} : <strong className="select-all">{w.accountNumber}</strong> · {w.accountName}</p>
                  <p className="text-slate-600">
                    {w.proSlug ? <Link className="text-brand-700 underline" to={`/p/${w.proSlug}`}>{w.proName}</Link> : w.userName}
                    {" "}· {w.userName} · {w.phone ?? w.email}
                    {w.verification === "verified" ? <span className="badge ml-2 bg-brand-50 text-brand-700">Vérifié</span> : <span className="badge ml-2 bg-amber-50 text-amber-800">Non vérifié</span>}
                  </p>
                  <p className="text-xs text-slate-500">Demandé le {formatDateTime(w.createdAt, "fr")}{w.reference ? ` · Référence ${w.reference}` : ""}{w.note ? ` · ${w.note}` : ""}</p>
                </div>
                {w.status === "pending" && canManage ? <WithdrawalDecision w={w} onDone={() => { load(); onChange(); }} /> : moneyStatus(w.status, "fr")}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function WithdrawalDecision({ w, onDone }: { w: Withdrawal; onDone: () => void }) {
  const { user } = useAuth();
  const id = w.id;
  const { msg, busy, run } = useAction();
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  // Large amount: one administrator confirms, another one sends.
  const waitFirst = w.needsSecond && !w.approvedById;
  const mine = w.needsSecond && w.approvedById === user?.id;
  return (
    <div className="w-full max-w-sm space-y-2 text-sm">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {waitFirst ? (
        <button className="btn-primary w-full py-1.5" disabled={busy} onClick={() => run(() => api.post(`/admin/wallet/withdrawals/${id}`, { action: "approve" })).then((ok) => ok && onDone())}>
          Confirmer (1re validation sur 2)
        </button>
      ) : mine ? (
        <p className="rounded-lg bg-gold-50 p-2 text-xs text-brand-900">Vous avez confirmé. Un autre administrateur envoie l'argent.</p>
      ) : (
        <>
          {w.needsSecond && <p className="text-xs text-slate-500">Confirmé par {w.approvedByName}</p>}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.post(`/admin/wallet/withdrawals/${id}`, { action: "paid", reference })).then((ok) => ok && onDone()); }}>
            <input className="input py-1.5" placeholder="Référence du transfert" required value={reference} onChange={(e) => setReference(e.target.value)} />
            <button className="btn-primary shrink-0 py-1.5" disabled={busy}>Valider l'envoi</button>
          </form>
        </>
      )}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.post(`/admin/wallet/withdrawals/${id}`, { action: "rejected", note })).then((ok) => ok && onDone()); }}>
        <input className="input py-1.5" placeholder="Motif du refus" required value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="btn-outline shrink-0 py-1.5" disabled={busy}>Refuser</button>
      </form>
      <p className="text-xs text-slate-500">Envoyez d'abord l'argent, puis validez avec la référence. Un refus recrédite le professionnel.</p>
    </div>
  );
}

function Topups({ canManage, onChange }: { canManage: boolean; onChange: () => void }) {
  const [status, setStatus] = useState<"pending" | "succeeded" | "failed" | "cancelled">("pending");
  const [rows, setRows] = useState<Topup[] | null>(null);
  const load = useCallback(() => { api.get<{ topups: Topup[] }>(`/admin/wallet/topups${qs({ status })}`).then((d) => setRows(d.topups)); }, [status]);
  useEffect(load, [load]);
  return (
    <>
      <StatusTabs value={status} onChange={setStatus} options={[["pending", "À vérifier"], ["succeeded", "Créditées"], ["failed", "Refusées"], ["cancelled", "Annulées"]]} />
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-6 text-sm text-slate-500">Aucune recharge.</p> : (
        <ul className="space-y-3">
          {rows.map((t) => (
            <li key={t.id} className="card flex flex-wrap items-start justify-between gap-3 p-4 text-sm">
              <div>
                <p className="text-lg font-bold text-ink">{formatMoney(t.amountMinor, t.currency, "fr")}</p>
                <p>{methodLabel(t.method, "fr")}{t.reference ? <> · Référence <strong className="select-all">{t.reference}</strong></> : ""}{t.payerPhone ? ` · depuis ${t.payerPhone}` : ""}</p>
                <p className="text-slate-600">{t.userName} · {t.phone ?? t.email} · {t.country}</p>
                <p className="text-xs text-slate-500">{formatDateTime(t.createdAt, "fr")}{t.note ? ` · ${t.note}` : ""}</p>
              </div>
              {t.status === "pending" && t.provider === "manual" && canManage ? <TopupDecision id={t.id} onDone={() => { load(); onChange(); }} /> : moneyStatus(t.status, "fr")}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function TopupDecision({ id, onDone }: { id: string; onDone: () => void }) {
  const { msg, busy, run } = useAction();
  const [note, setNote] = useState("");
  return (
    <div className="w-full max-w-sm space-y-2">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <button className="btn-primary w-full py-1.5" disabled={busy} onClick={() => run(() => api.post(`/admin/wallet/topups/${id}`, { action: "approve" })).then((ok) => ok && onDone())}>
        Transfert reçu : créditer
      </button>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.post(`/admin/wallet/topups/${id}`, { action: "reject", note })).then((ok) => ok && onDone()); }}>
        <input className="input py-1.5" placeholder="Motif du refus" required value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="btn-outline shrink-0 py-1.5" disabled={busy}>Refuser</button>
      </form>
      <p className="text-xs text-slate-500">Vérifiez la référence sur le relevé du compte NOHIVO avant de créditer.</p>
    </div>
  );
}

function Accounts({ canManage }: { canManage: boolean }) {
  const [data, setData] = useState<{ countries: { code: string; nameFr: string; currency: string; launched: boolean; collectionAccounts: Account[] }[]; onlineCurrencies: string[] } | null>(null);
  const [code, setCode] = useState("CM");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const { msg, busy, run } = useAction();
  useEffect(() => { api.get<NonNullable<typeof data>>("/admin/wallet/accounts").then(setData); }, []);
  useEffect(() => { setAccounts(data?.countries.find((c) => c.code === code)?.collectionAccounts ?? []); }, [data, code]);
  if (!data) return <Spinner />;
  const country = data.countries.find((c) => c.code === code);
  return (
    <div className="card space-y-4 p-6">
      <p className="text-sm text-slate-600">Numéros Mobile Money et comptes bancaires NOHIVO affichés aux clients pour recharger leur portefeuille par transfert.
        {" "}Paiement en ligne Notch Pay : {data.onlineCurrencies.length ? `actif (${data.onlineCurrencies.join(", ")})` : "inactif (clé NOTCHPAY_PUBLIC_KEY non configurée)"}.</p>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <Field label="Pays">
        <select className="input max-w-xs" value={code} onChange={(e) => setCode(e.target.value)}>
          {data.countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.nameFr}{c.launched ? " (lancé)" : ""}</option>)}
        </select>
      </Field>
      {accounts.map((a, i) => (
        <div key={i} className="grid items-end gap-2 sm:grid-cols-[180px_1fr_1fr_auto]">
          <Field label="Moyen">
            <select className="input" disabled={!canManage} value={a.method} onChange={(e) => setAccounts(accounts.map((x, j) => (j === i ? { ...x, method: e.target.value } : x)))}>
              {["mtn_momo", "orange_money", "wave", "bank_transfer"].map((m) => <option key={m} value={m}>{methodLabel(m, "fr")}</option>)}
            </select>
          </Field>
          <Field label={a.method === "bank_transfer" ? "IBAN / numéro de compte" : "Numéro"}>
            <input className="input" disabled={!canManage} value={a.number} onChange={(e) => setAccounts(accounts.map((x, j) => (j === i ? { ...x, number: e.target.value } : x)))} />
          </Field>
          <Field label="Titulaire">
            <input className="input" disabled={!canManage} value={a.holder} onChange={(e) => setAccounts(accounts.map((x, j) => (j === i ? { ...x, holder: e.target.value } : x)))} />
          </Field>
          {canManage && <button type="button" className="btn-outline" aria-label="Supprimer" onClick={() => setAccounts(accounts.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>}
        </div>
      ))}
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-outline" onClick={() => setAccounts([...accounts, { method: "mtn_momo", number: "", holder: "NOHIVO" }])}><Plus className="h-4 w-4" aria-hidden="true" />Ajouter un compte</button>
          <button className="btn-primary" disabled={busy} onClick={() => run(async () => {
            await api.put(`/admin/wallet/accounts/${code}`, { accounts });
            setData(await api.get<NonNullable<typeof data>>("/admin/wallet/accounts"));
          }, `Comptes de réception enregistrés pour ${country?.nameFr}.`)}>Enregistrer</button>
        </div>
      )}
    </div>
  );
}

/**
 * The NOHIVO wallet (general account) and the administrator's own wallet: balances, withdrawal to a bank or Mobile Money account,
 * and transfer to another NOHIVO account by its identifier.
 */
function NohivoAccounts({ canManage, onChange }: { canManage: boolean; onChange: () => void }) {
  const [data, setData] = useState<{ wallets: Balance[]; own: Balance[] } | null>(null);
  const load = useCallback(() => { api.get<{ wallets: Balance[]; own: Balance[] }>("/admin/finance/platform-wallet").then(setData); }, []);
  useEffect(load, [load]);
  if (!data) return <Spinner />;
  const done = () => { load(); onChange(); };
  const card = (title: string, rows: Balance[]) => (
    <div className="card p-4">
      <p className="text-xs uppercase text-slate-500">{title}</p>
      {rows.length === 0 ? <p className="mt-1 text-sm text-slate-500">Aucun solde.</p> : rows.map((w) => (
        <p key={w.currency} className="mt-1 font-display text-2xl font-bold text-brand-700">{formatMoney(w.balanceMinor, w.currency, "fr")}</p>
      ))}
    </div>
  );
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        {card("Compte NOHIVO (compte général)", data.wallets)}
        {card("Mon compte", data.own)}
      </div>
      {canManage ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <WithdrawToBank data={data} onDone={done} />
          <TransferToAccount data={data} onDone={done} />
        </div>
      ) : <p className="card p-4 text-sm text-slate-500">Votre rôle permet de voir les soldes, pas de faire des retraits ou des virements.</p>}
    </div>
  );
}

function SourcePicker({ from, setFrom }: { from: "platform" | "own"; setFrom: (v: "platform" | "own") => void }) {
  return (
    <Field label="Depuis">
      <select className="input" value={from} onChange={(e) => setFrom(e.target.value as "platform" | "own")}>
        <option value="platform">Compte NOHIVO (compte général)</option>
        <option value="own">Mon compte</option>
      </select>
    </Field>
  );
}

function currenciesOf(data: { wallets: Balance[]; own: Balance[] }, from: "platform" | "own") {
  return (from === "platform" ? data.wallets : data.own).map((w) => w.currency);
}

function WithdrawToBank({ data, onDone }: { data: { wallets: Balance[]; own: Balance[] }; onDone: () => void }) {
  const { msg, busy, run } = useAction();
  const [from, setFrom] = useState<"platform" | "own">("platform");
  const currencies = currenciesOf(data, from);
  const [currency, setCurrency] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<(typeof PAYOUT_METHODS)[number]>("bank_transfer");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [reference, setReference] = useState("");
  // Bank or Mobile Money details not yet confirmed: a code is sent by e-mail and must be entered before the withdrawal is recorded.
  const [pending, setPending] = useState<PayoutPending | null>(null);
  const [code, setCode] = useState("");
  useEffect(() => { setPending(null); setCode(""); }, [method, bankName, accountNumber, accountName]);
  const cur = currencies.includes(currency) ? currency : currencies[0] ?? "";
  const send = (withCode: boolean) => {
    let waiting = false;
    return run(async () => {
      const r = await api.post("/admin/finance/withdrawals", {
        from, currency: cur, amountMinor: Math.round(Number(amount.replace(",", ".")) * 100), method,
        bankName: method === "bank_transfer" ? bankName : undefined, accountNumber, accountName, reference: reference || undefined,
        payoutCode: withCode && code ? code : undefined,
      });
      waiting = isPayoutPending(r);
      if (isPayoutPending(r)) setPending(r);
      return r;
    }, (r) => isPayoutPending(r)
      ? "Un code de confirmation vient de vous être envoyé par e-mail."
      : reference ? "Retrait enregistré comme envoyé." : "Retrait enregistré : il attend dans Retraits > À envoyer.").then((ok) => {
      if (ok && !waiting) { setAmount(""); setReference(""); setPending(null); setCode(""); onDone(); }
    });
  };
  const submit = () => send(!!pending);
  return (
    <form className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h2 className="font-display text-lg font-bold text-ink">Retrait vers une banque ou un Mobile Money</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <SourcePicker from={from} setFrom={setFrom} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Montant"><input className="input" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Devise">
          <select className="input" value={cur} onChange={(e) => setCurrency(e.target.value)}>{currencies.map((c) => <option key={c}>{c}</option>)}</select>
        </Field>
      </div>
      <Field label="Moyen">
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value as (typeof PAYOUT_METHODS)[number])}>
          {PAYOUT_METHODS.map((m) => <option key={m} value={m}>{methodLabel(m, "fr")}</option>)}
        </select>
      </Field>
      {method === "bank_transfer" && <Field label="Banque"><input className="input" required value={bankName} onChange={(e) => setBankName(e.target.value)} /></Field>}
      <Field label={method === "bank_transfer" ? "Numéro de compte (RIB ou IBAN)" : "Numéro"}><input className="input" required value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} /></Field>
      <Field label="Titulaire du compte"><input className="input" required value={accountName} onChange={(e) => setAccountName(e.target.value)} /></Field>
      <Field label="Référence du virement" hint="Seulement si le virement est déjà fait.">
        <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} />
      </Field>
      {pending && <PayoutCodeBox pending={pending} code={code} setCode={setCode} busy={busy} onResend={() => { setCode(""); void send(false); }} />}
      <button className="btn-primary w-full" disabled={busy || !cur || (!!pending && code.length !== 6)}>{pending ? "Confirmer et retirer" : "Retirer"}</button>
    </form>
  );
}

function TransferToAccount({ data, onDone }: { data: { wallets: Balance[]; own: Balance[] }; onDone: () => void }) {
  const { msg, busy, run } = useAction();
  const [from, setFrom] = useState<"platform" | "own">("platform");
  const currencies = currenciesOf(data, from);
  const [currency, setCurrency] = useState("");
  const [amount, setAmount] = useState("");
  const [toMemberId, setTo] = useState("");
  const [note, setNote] = useState("");
  const cur = currencies.includes(currency) ? currency : currencies[0] ?? "";
  const submit = () => run(() => api.post<{ recipient: string }>("/admin/finance/transfers", {
    from, toMemberId, currency: cur, amountMinor: Math.round(Number(amount.replace(",", ".")) * 100), note,
  }), "Virement fait.").then((ok) => { if (ok) { setAmount(""); setNote(""); onDone(); } });
  return (
    <form className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h2 className="font-display text-lg font-bold text-ink">Virement vers un compte NOHIVO</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <SourcePicker from={from} setFrom={setFrom} />
      <Field label="Identifiant du compte (AD, PR, UL...)"><input className="input uppercase" required value={toMemberId} onChange={(e) => setTo(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Montant"><input className="input" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Devise">
          <select className="input" value={cur} onChange={(e) => setCurrency(e.target.value)}>{currencies.map((c) => <option key={c}>{c}</option>)}</select>
        </Field>
      </div>
      <Field label="Motif" hint="Visible par le destinataire."><input className="input" required minLength={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <button className="btn-primary w-full" disabled={busy || !cur}>Virer</button>
    </form>
  );
}
