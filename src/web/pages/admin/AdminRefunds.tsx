import { hasAny } from "../../lib/perms";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { Alert, Spinner } from "../../components/ui";
import { api, formatMoney, qs, toMinor } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useAction } from "../../lib/jobs";
import {
  ACTION_LABEL, METHOD_LABEL, pick, REASON_LABEL, SERVICE_LABEL, STATUS_LABEL, STATUS_TONE,
  type RefundDetail, type RefundRow, type RefundService, type RefundStatus,
} from "../../lib/refunds";

type Stats = { total: number; pending: number; reviewing: number; approved: number; rejected: number; refunded: number;
  amounts: { currency: string; refundedMinor: number; dueMinor: number }[] };
type Rules = { cancelledUnrefunded: boolean; smallAmount: boolean; smallAmountUsdCents: number };

function Badge({ status }: { status: RefundStatus }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-extrabold ${STATUS_TONE[status]}`}>{STATUS_LABEL[status][0]}</span>;
}

/** ADMIN « Gestion des remboursements » (Romaric's specification and approved mock-up, 16 December 2026). */
export function AdminRefunds() {
  const { lang } = useI18n();
  const { user } = useAuth();
  const canManage = hasAny(user, "finance.manage", "refunds.manage");
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<"requests" | "rules">("requests");
  const [status, setStatus] = useState("open");
  const [service, setService] = useState("");
  const [search, setSearch] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [rows, setRows] = useState<RefundRow[] | null>(null);
  const selected = params.get("id");

  const load = useCallback(() => {
    api.get<Stats>("/admin/refunds/stats").then(setStats).catch(() => setStats(null));
    api.get<{ requests: RefundRow[] }>(`/admin/refunds${qs({ status, service, search })}`).then((r) => setRows(r.requests)).catch(() => setRows([]));
  }, [status, service, search]);
  useEffect(load, [load]);

  const money = (list: Stats["amounts"] | undefined, k: "refundedMinor" | "dueMinor") =>
    list?.length ? list.map((a) => formatMoney(a[k], a.currency, lang)).join(" · ") : "0";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-ink">Gestion des remboursements</h1>
        <div className="flex gap-2">
          <button type="button" onClick={() => setTab("requests")} className={tab === "requests" ? "btn-primary" : "btn-outline"}>Demandes</button>
          <button type="button" onClick={() => setTab("rules")} className={tab === "rules" ? "btn-primary" : "btn-outline"}>Règles automatiques</button>
        </div>
      </div>

      {tab === "rules" ? <RulesPanel canManage={canManage} /> : (
        <>
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            {[
              ["Demandes", stats?.total], ["En attente", stats?.pending], ["En vérification", stats?.reviewing], ["Approuvées", stats?.approved],
              ["Refusées", stats?.rejected], ["Remboursées", stats?.refunded], ["Montant remboursé", money(stats?.amounts, "refundedMinor")],
              ["À rembourser", money(stats?.amounts, "dueMinor")],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-sm text-slate-600">{label}</p>
                <p className="mt-1 text-xl font-extrabold text-ink">{value ?? "–"}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Statut">
              <option value="open">À traiter</option>
              <option value="all">Toutes</option>
              {(Object.keys(STATUS_LABEL) as RefundStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s][0]}</option>)}
            </select>
            <select className="input w-auto" value={service} onChange={(e) => setService(e.target.value)} aria-label="Service">
              <option value="">Tous les services</option>
              {(Object.keys(SERVICE_LABEL) as RefundService[]).map((s) => <option key={s} value={s}>{SERVICE_LABEL[s]}</option>)}
            </select>
            <input className="input w-auto flex-1" placeholder="N°, référence, client" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>

          <div className="flex flex-wrap items-start gap-5">
            <div className="min-w-0 overflow-x-auto rounded-2xl border border-slate-200 bg-white" style={{ flex: "999 1 560px" }}>
              {rows === null ? <Spinner /> : rows.length === 0 ? <p className="p-6 text-sm text-slate-500">Aucune demande.</p> : (
                <table className="w-full min-w-[680px] text-sm">
                  <thead><tr className="text-left text-xs text-slate-600">
                    <th className="p-3">N°</th><th className="p-3">Client</th><th className="p-3">Service</th><th className="p-3">Motif</th>
                    <th className="p-3 text-right">Payé</th><th className="p-3 text-right">Demandé</th><th className="p-3">Date</th><th className="p-3">Statut</th>
                  </tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} onClick={() => setParams({ id: r.id })} className={`cursor-pointer border-t border-slate-100 ${selected === r.id ? "bg-brand-50" : ""}`}>
                        <td className="p-3 font-bold"><button type="button" className="font-bold underline-offset-2 hover:underline" onClick={() => setParams({ id: r.id })}>{r.number}</button></td>
                        <td className="p-3">{r.clientName}<span className="block text-xs text-slate-500">{r.memberId}</span></td>
                        <td className="p-3">{SERVICE_LABEL[r.service].replace("NOHIVO ", "")}<span className="block text-xs text-slate-500">{r.sourceRef}</span></td>
                        <td className="p-3">{pick("fr", REASON_LABEL[r.reason], r.reason)}</td>
                        <td className="p-3 text-right">{formatMoney(r.paidMinor, r.currency, lang)}</td>
                        <td className="p-3 text-right font-bold">{formatMoney(r.requestedMinor, r.currency, lang)}</td>
                        <td className="p-3 text-xs">{new Date(r.createdAt).toLocaleDateString("fr-FR")}</td>
                        <td className="p-3"><Badge status={r.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {selected && <DetailPanel id={selected} canManage={canManage} onChange={load} onClose={() => setParams({})} />}
          </div>
        </>
      )}
    </div>
  );
}

function DetailPanel({ id, canManage, onChange, onClose }: { id: string; canManage: boolean; onChange: () => void; onClose: () => void }) {
  const { lang } = useI18n();
  const [r, setR] = useState<RefundDetail | null>(null);
  const [note, setNote] = useState("");
  const [partial, setPartial] = useState("");
  const [method, setMethod] = useState<"wallet" | "mobile_money" | "other">("wallet");
  const [account, setAccount] = useState("");
  const [holder, setHolder] = useState("");
  const [reference, setReference] = useState("");
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const { msg, busy, run } = useAction();

  const load = useCallback(() => {
    setR(null);
    api.get<RefundDetail>(`/admin/refunds/${id}`).then((d) => {
      setR(d);
      if (d.method) setMethod(d.method);
      if (d.payoutAccount) setAccount(d.payoutAccount);
      if (d.payoutName) setHolder(d.payoutName);
    }).catch(() => onClose());
  }, [id, onClose]);
  useEffect(() => { load(); setNote(""); setPartial(""); setConfirmKey(null); setReference(""); }, [load]);

  if (!r) return <div className="rounded-2xl border border-slate-200 bg-white p-5" style={{ flex: "1 1 340px" }}><Spinner /></div>;

  const fm = (v: number | null | undefined) => formatMoney(v ?? 0, r.currency, lang);
  const after = (ok: boolean) => { if (ok) { load(); onChange(); } };
  const decide = (decision: string, amountMinor?: number) =>
    run(() => api.post(`/admin/refunds/${id}/decide`, { decision, amountMinor, note }), "Décision enregistrée.").then(after);
  const canDecide = canManage && ["pending", "reviewing", "info_requested", "approved"].includes(r.status);
  const due = (r.approvedMinor ?? 0) - r.refundedMinor;
  const canExecute = canManage && (r.status === "approved" || (r.status === "processing" && r.method === "wallet")) && due > 0;
  const waitingManual = canManage && r.status === "processing" && r.method && r.method !== "wallet";

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5" style={{ flex: "1 1 340px" }}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold text-ink">{r.number}</h2>
        <button type="button" onClick={onClose} className="btn-outline px-3">Fermer</button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm"><Badge status={r.status} /><span className="text-slate-600">{SERVICE_LABEL[r.service]} · {r.sourceRef}</span></div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
        <dt className="text-slate-600">Client</dt><dd className="font-semibold">{r.clientName} · {r.memberId}</dd>
        <dt className="text-slate-600">Contact</dt><dd>{[r.phone, r.email].filter(Boolean).join(" · ")}</dd>
        <dt className="text-slate-600">Opération</dt><dd>{r.source?.title ?? "–"}</dd>
        <dt className="text-slate-600">Payé</dt><dd className="font-semibold">{fm(r.source?.paidMinor ?? r.paidMinor)}</dd>
        <dt className="text-slate-600">Déjà rendu par le service</dt><dd>{fm(r.source?.moduleRefundedMinor)}</dd>
        <dt className="text-slate-600">Encore remboursable</dt><dd className="font-semibold">{fm(r.source?.refundableMinor)}</dd>
        <dt className="text-slate-600">Paiement retenu par NOHIVO</dt><dd>{r.source?.held ? "Oui" : "Non"}{r.source?.cancelled ? " · opération annulée" : ""}</dd>
        <dt className="text-slate-600">Demandé</dt><dd className="font-semibold">{fm(r.requestedMinor)}</dd>
        <dt className="text-slate-600">Approuvé</dt><dd className="font-semibold">{r.approvedMinor == null ? "–" : fm(r.approvedMinor)}</dd>
        <dt className="text-slate-600">Remboursé</dt><dd className="font-semibold">{fm(r.refundedMinor)}{r.method ? ` · ${METHOD_LABEL[r.method][0]}` : ""}{r.providerReference ? ` · ${r.providerReference}` : ""}</dd>
      </dl>
      <p className="text-sm"><span className="font-semibold">{pick("fr", REASON_LABEL[r.reason], r.reason)}</span> : « {r.description} »</p>
      {r.files.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {r.files.map((f, i) => (
            <a key={f.id} href={`/api/v1/admin/refunds/${id}/files/${f.id}`} target="_blank" rel="noopener noreferrer" className="btn-outline px-3 text-xs">Justificatif {i + 1}</a>
          ))}
        </div>
      )}
      {r.lastError && <Alert>Dernier essai échoué : {r.lastError === "insufficient_funds" ? "fonds insuffisants dans le portefeuille NOHIVO" : r.lastError}</Alert>}

      {r.status === "pending" && canManage && (
        <button type="button" disabled={busy} onClick={() => run(() => api.post(`/admin/refunds/${id}/review`)).then(after)} className="btn-outline w-full">Passer en vérification</button>
      )}

      {canDecide && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <label className="block text-sm font-semibold">Observation
            <textarea className="input mt-1 min-h-16" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy || note.trim().length < 3} onClick={() => decide("approve_full")} className="btn-primary">Approuver tout</button>
            <button type="button" disabled={busy || note.trim().length < 3} onClick={() => decide("request_info")} className="btn-outline">Demander des infos</button>
          </div>
          <div className="flex gap-2">
            <input className="input flex-1" inputMode="decimal" placeholder="Montant partiel" value={partial} onChange={(e) => setPartial(e.target.value)} aria-label="Montant partiel" />
            <button type="button" disabled={busy || note.trim().length < 3 || !Number(partial.replace(",", "."))}
              onClick={() => decide("approve_partial", toMinor(Number(partial.replace(",", ".")), r.currency))} className="btn-outline">Partiel</button>
          </div>
          <button type="button" disabled={busy || note.trim().length < 3} onClick={() => decide("reject")} className="btn-outline w-full text-red-700">Refuser</button>
        </div>
      )}

      {canExecute && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <label className="block text-sm font-semibold">Moyen de remboursement
            <select className="input mt-1" value={method} onChange={(e) => { setMethod(e.target.value as typeof method); setConfirmKey(null); }}>
              <option value="wallet">Portefeuille NOHIVO</option>
              <option value="mobile_money">Mobile Money (envoi par l'admin)</option>
              <option value="other">Autre moyen (envoi par l'admin)</option>
            </select>
          </label>
          {method !== "wallet" && (
            <div className="grid grid-cols-2 gap-2">
              <input className="input" placeholder="Numéro ou compte" value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Numéro ou compte" />
              <input className="input" placeholder="Nom du bénéficiaire" value={holder} onChange={(e) => setHolder(e.target.value)} aria-label="Nom du bénéficiaire" />
            </div>
          )}
          {confirmKey ? (
            <div className="space-y-2 rounded-xl border-2 border-brand-700 p-3">
              <p className="text-sm font-semibold">Rembourser {fm(due)} à {r.clientName} par {METHOD_LABEL[method][0].toLowerCase()} ?</p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" disabled={busy} onClick={() => setConfirmKey(null)} className="btn-outline">Annuler</button>
                <button type="button" disabled={busy} className="btn-primary"
                  onClick={() => run(() => api.post(`/admin/refunds/${id}/execute`, { method, executionKey: confirmKey, confirm: true,
                    payoutAccount: method === "wallet" ? undefined : account, payoutName: method === "wallet" ? undefined : holder }),
                  method === "wallet" ? "Remboursé sur le portefeuille." : "Remboursement en cours : envoyez l'argent puis saisissez la référence.").then((ok) => { setConfirmKey(null); after(ok); })}>
                  Confirmer
                </button>
              </div>
            </div>
          ) : (
            <button type="button" disabled={busy || (method !== "wallet" && (account.trim().length < 4 || holder.trim().length < 2))}
              onClick={() => setConfirmKey(crypto.randomUUID())} className="btn-primary w-full">Rembourser {fm(due)}</button>
          )}
        </div>
      )}

      {waitingManual && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <p className="text-sm">À envoyer : <span className="font-bold">{fm(due)}</span> · {METHOD_LABEL[r.method!][0]} · {r.payoutAccount} · {r.payoutName}</p>
          <input className="input" placeholder="Référence de l'envoi" value={reference} onChange={(e) => setReference(e.target.value)} aria-label="Référence de l'envoi" />
          <button type="button" disabled={busy || reference.trim().length < 3}
            onClick={() => run(() => api.post(`/admin/refunds/${id}/sent`, { reference }), "Remboursement enregistré.").then(after)} className="btn-primary w-full">Argent envoyé</button>
        </div>
      )}

      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}

      <div className="border-t border-slate-100 pt-3">
        <p className="mb-2 text-sm font-semibold">Historique</p>
        <ul className="space-y-1.5 text-xs text-slate-600">
          {r.events.map((e) => (
            <li key={e.id}>
              {new Date(e.createdAt).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} ·{" "}
              {e.role === "system" ? "Règle automatique" : e.role === "client" ? "Client" : e.actorName || "Admin"} · {pick("fr", ACTION_LABEL[e.action], e.action)}
              {e.amountMinor ? ` · ${fm(e.amountMinor)}` : ""}{e.method ? ` · ${METHOD_LABEL[e.method]?.[0] ?? e.method}` : ""}{e.reference ? ` · ${e.reference}` : ""}
              {e.note ? <span className="block text-slate-500">{e.note}</span> : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function RulesPanel({ canManage }: { canManage: boolean }) {
  const [rules, setRules] = useState<Rules | null>(null);
  const [usd, setUsd] = useState("");
  const { msg, busy, run } = useAction();
  useEffect(() => {
    api.get<Rules>("/admin/refunds/rules").then((r) => { setRules(r); setUsd(String(r.smallAmountUsdCents / 100)); }).catch(() => setRules(null));
  }, []);
  if (!rules) return <Spinner />;
  const save = () => run(() => api.put("/admin/refunds/rules", { ...rules, smallAmountUsdCents: Math.round(Number(usd.replace(",", ".")) * 100) || 0 }), "Règles enregistrées.");
  return (
    <div className="max-w-xl space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" checked={rules.cancelledUnrefunded} disabled={!canManage} onChange={(e) => setRules({ ...rules, cancelledUnrefunded: e.target.checked })} />
        <span className="text-sm">Approuver les demandes sur une opération annulée, payée et non remboursée</span>
      </label>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" checked={rules.smallAmount} disabled={!canManage} onChange={(e) => setRules({ ...rules, smallAmount: e.target.checked })} />
        <span className="text-sm">Approuver les petits montants jusqu'à</span>
        <input className="input w-24" inputMode="decimal" value={usd} disabled={!canManage} onChange={(e) => setUsd(e.target.value)} aria-label="Plafond en dollars" />
        <span className="text-sm">$ (converti)</span>
      </label>
      <p className="text-sm text-slate-600">Le remboursement approuvé attend toujours la confirmation d'un administrateur.</p>
      {canManage && <button type="button" disabled={busy} onClick={save} className="btn-primary">Enregistrer</button>}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
    </div>
  );
}
