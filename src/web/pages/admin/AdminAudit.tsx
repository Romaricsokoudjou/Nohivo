import { useEffect, useState } from "react";
import { PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";

interface Entry {
  createdAt: string; source: string; action: string; subject: string | null; detail: string | null; amountMinor: number | null;
  currency: string | null; ip: string | null; memberId: string | null; name: string;
}
const SOURCE_LABELS: Record<string, string> = {
  action: "Actions", money: "Argent", security: "Sécurité", booking: "Interventions WORKERS", store: "Commandes STORE",
  stay: "Séjours PLACE", refund: "Remboursements", ride: "Courses GO et FLASH",
};
const SOURCE_TONE: Record<string, string> = {
  action: "bg-slate-100 text-slate-700", money: "bg-brand-50 text-brand-700", security: "bg-red-50 text-red-700", booking: "bg-amber-50 text-amber-800",
  store: "bg-sky-50 text-sky-700", stay: "bg-violet-50 text-violet-700", refund: "bg-orange-50 text-orange-700", ride: "bg-emerald-50 text-emerald-700",
};

/** One journal of everything anyone does in NOHIVO: actions, money, security, orders, stays, refunds and rides. */
export function AdminAudit() {
  const [f, setF] = useState({ member: "", source: "", from: "", to: "", q: "" });
  const [applied, setApplied] = useState(f);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ entries: Entry[]; more: boolean; unknownMember?: boolean } | null>(null);
  useEffect(() => {
    setData(null);
    const q = new URLSearchParams({ page: String(page) });
    for (const [k, v] of Object.entries(applied)) if (v.trim()) q.set(k, v.trim());
    api.get<{ entries: Entry[]; more: boolean; unknownMember?: boolean }>(`/admin/journal?${q}`).then(setData).catch(() => setData({ entries: [], more: false }));
  }, [applied, page]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <PageTitle>Journal</PageTitle>
      <form className="card mb-4 grid gap-2 p-4 sm:grid-cols-3 lg:grid-cols-6" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(f); }}>
        <input className="input" placeholder="Identifiant, e-mail ou téléphone" value={f.member} onChange={set("member")} />
        <select className="input" aria-label="Source" value={f.source} onChange={set("source")}>
          <option value="">Tout</option>
          {Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input className="input" type="date" aria-label="Du" value={f.from} onChange={set("from")} />
        <input className="input" type="date" aria-label="Au" value={f.to} onChange={set("to")} />
        <input className="input" placeholder="Mot recherché" value={f.q} onChange={set("q")} />
        <button className="btn-primary">Rechercher</button>
      </form>
      {!data ? <Spinner /> : data.unknownMember ? <p className="text-sm text-slate-500">Aucun compte avec cet identifiant.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Qui</th><th className="px-3 py-2">Quoi</th><th className="px-3 py-2">Élément</th><th className="px-3 py-2 text-right">Montant</th><th className="px-3 py-2">Détails</th></tr>
            </thead>
            <tbody>
              {data.entries.length === 0 && <tr><td colSpan={6} className="px-3 py-3 text-slate-500">Aucune entrée.</td></tr>}
              {data.entries.map((e, i) => (
                <tr key={`${e.createdAt}-${i}`} className="border-t border-slate-100 align-top">
                  <td className="whitespace-nowrap px-3 py-2">{new Date(e.createdAt).toLocaleString("fr-FR")}</td>
                  <td className="px-3 py-2">{e.memberId ? <>{e.name || "-"}<span className="block font-mono text-xs text-slate-500">{e.memberId}</span></> : <span className="text-slate-400">Système</span>}</td>
                  <td className="px-3 py-2"><span className={`mr-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${SOURCE_TONE[e.source] ?? ""}`}>{SOURCE_LABELS[e.source] ?? e.source}</span><span className="font-mono text-xs">{e.action}</span></td>
                  <td className="max-w-[14rem] truncate px-3 py-2 font-mono text-xs" title={e.subject ?? ""}>{e.subject}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">{e.amountMinor != null && e.currency ? formatMoney(e.amountMinor, e.currency, "fr") : e.amountMinor != null ? e.amountMinor / 100 : ""}</td>
                  <td className="max-w-md truncate px-3 py-2 font-mono text-xs text-slate-500" title={[e.detail, e.ip].filter(Boolean).join(" · ")}>{[e.detail, e.ip].filter(Boolean).join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-4 flex gap-2">
        <button className="btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédent</button>
        <button className="btn-outline" disabled={!data?.more} onClick={() => setPage(page + 1)}>Suivant</button>
      </div>
    </>
  );
}
