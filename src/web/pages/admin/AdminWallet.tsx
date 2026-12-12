import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Plus, Trash2 } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDateTime, useAction } from "../../lib/jobs";
import { methodLabel, moneyStatus } from "../Wallet";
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
}
type Account = { method: string; number: string; holder: string };

export function AdminWallet() {
  const { user } = useAuth();
  const canManage = !!user?.permissions.includes("finance.manage");
  const [tab, setTab] = useState<"withdrawals" | "topups" | "accounts">("withdrawals");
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
        {([["withdrawals", "Retraits"], ["topups", "Recharges"], ["accounts", "Comptes de réception"]] as const).map(([k, label]) => (
          <button key={k} className={`badge px-3 py-1.5 ${tab === k ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === "withdrawals" && <Withdrawals canManage={canManage} onChange={loadSummary} />}
      {tab === "topups" && <Topups canManage={canManage} onChange={loadSummary} />}
      {tab === "accounts" && <Accounts canManage={canManage} />}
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
                    <span className={`badge ml-2 align-middle ${w.source === "commission" ? "bg-gold-100 text-brand-900" : "bg-slate-100 text-slate-700"}`}>{w.source === "commission" ? "Commissions de parrainage" : "Gains"}</span>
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
                {w.status === "pending" && canManage ? <WithdrawalDecision id={w.id} onDone={() => { load(); onChange(); }} /> : moneyStatus(w.status, "fr")}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function WithdrawalDecision({ id, onDone }: { id: string; onDone: () => void }) {
  const { msg, busy, run } = useAction();
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="w-full max-w-sm space-y-2 text-sm">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.post(`/admin/wallet/withdrawals/${id}`, { action: "paid", reference })).then((ok) => ok && onDone()); }}>
        <input className="input py-1.5" placeholder="Référence du transfert" required value={reference} onChange={(e) => setReference(e.target.value)} />
        <button className="btn-primary shrink-0 py-1.5" disabled={busy}>Valider l'envoi</button>
      </form>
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
