import { hasAny } from "../../lib/perms";
import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useCatalog, useCountries, flag } from "../../lib/ref";

interface Rule { id: string; categoryId: string | null; categoryName: string | null; tradeId: string | null; tradeName: string | null; location: string | null; flatMinor: number; percentBp: number; currencyCode: string; active: boolean }

export function AdminCommissions() {
  const { user } = useAuth();
  const { errorText } = useI18n();
  const countries = useCountries();
  const catalog = useCatalog();
  const [country, setCountry] = useState("CM");
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [form, setForm] = useState({ categoryId: "", tradeId: "", location: "", flat: "", percent: "" });
  const canEdit = hasAny(user, "finance.manage", "rates.manage");
  const currency = countries.find((c) => c.code === country)?.currencyCode ?? "XAF";

  const load = useCallback(() => { setRules(null); api.get<{ rules: Rule[] }>(`/admin/commission-rules?country=${country}`).then((r) => setRules(r.rules)); }, [country]);
  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg({ kind: "success", text: ok }); load(); return true; }
    catch (e) { setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) }); return false; }
  };
  const minor = (v: string) => Math.round(Number(v || 0) * (["XAF", "XOF"].includes(currency) ? 1 : 100));
  const editAmount = (r: Rule) => {
    const v = window.prompt("Nouveau montant fixe", String(["XAF", "XOF"].includes(r.currencyCode) ? r.flatMinor : r.flatMinor / 100));
    if (v !== null) act(() => api.patch(`/admin/commission-rules/${r.id}`, { flatMinor: minor(v) }), "Règle mise à jour.");
  };
  const trades = catalog?.find((c) => c.id === form.categoryId)?.trades ?? [];
  const locLabel = (l: string | null) => (l === "at_home" ? "À domicile" : l === "at_workshop" ? "En atelier" : "Tous");

  return (
    <>
      <PageTitle sub="Frais de mise en relation par pays, catégorie, métier et type d'intervention. La règle la plus précise s'applique.">Commissions</PageTitle>
      <select className="input mb-4 w-64" value={country} onChange={(e) => setCountry(e.target.value)}>
        {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
      </select>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {!rules ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Catégorie</th><th className="px-3 py-2">Métier</th><th className="px-3 py-2">Intervention</th><th className="px-3 py-2">Montant fixe</th><th className="px-3 py-2">Pourcentage</th><th className="px-3 py-2">Statut</th>{canEdit && <th />}</tr></thead>
            <tbody>
              {rules.length === 0 && <tr><td colSpan={7} className="px-3 py-3 text-slate-500">Aucune règle pour ce pays.</td></tr>}
              {rules.map((r) => (
                <tr key={r.id} className={`border-t border-slate-100 ${r.active ? "" : "text-slate-400"}`}>
                  <td className="px-3 py-2">{r.categoryName ?? "Toutes (règle par défaut)"}</td>
                  <td className="px-3 py-2">{r.tradeName ?? "Tous"}</td>
                  <td className="px-3 py-2">{locLabel(r.location)}</td>
                  <td className="px-3 py-2 font-medium">{formatMoney(r.flatMinor, r.currencyCode, "fr")}</td>
                  <td className="px-3 py-2">{(r.percentBp / 100).toFixed(2)} %</td>
                  <td className="px-3 py-2">{r.active ? "Active" : "Inactive"}</td>
                  {canEdit && (
                    <td className="space-x-2 whitespace-nowrap px-3 py-2 text-right">
                      <button className="text-brand-700 underline" onClick={() => editAmount(r)}>Modifier</button>
                      <button className="text-brand-700 underline" onClick={() => act(() => api.patch(`/admin/commission-rules/${r.id}`, { active: !r.active }), "Règle mise à jour.")}>{r.active ? "Désactiver" : "Activer"}</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canEdit && (
        <form className="card mt-6 grid gap-2 p-4 md:grid-cols-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act(() => api.post("/admin/commission-rules", {
              countryCode: country, categoryId: form.categoryId || null, tradeId: form.tradeId || null, location: form.location || null,
              flatMinor: minor(form.flat), percentBp: Math.round(Number(form.percent || 0) * 100),
            }), "Règle créée.")) setForm({ categoryId: "", tradeId: "", location: "", flat: "", percent: "" });
          }}>
          <h2 className="font-display font-bold text-lg text-ink md:col-span-3">Nouvelle règle ({currency})</h2>
          <select className="input" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value, tradeId: "" })}>
            <option value="">Toutes les catégories</option>{(catalog ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="input" value={form.tradeId} disabled={!form.categoryId} onChange={(e) => setForm({ ...form, tradeId: e.target.value })}>
            <option value="">Tous les métiers</option>{trades.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select className="input" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })}>
            <option value="">Domicile et atelier</option><option value="at_home">À domicile</option><option value="at_workshop">En atelier</option>
          </select>
          <input className="input" type="number" min={0} step="any" placeholder={`Montant fixe (${currency})`} value={form.flat} onChange={(e) => setForm({ ...form, flat: e.target.value })} />
          <input className="input" type="number" min={0} max={50} step="0.01" placeholder="Pourcentage du prix" value={form.percent} onChange={(e) => setForm({ ...form, percent: e.target.value })} />
          <button className="btn-primary">Créer la règle</button>
        </form>
      )}
    </>
  );
}
