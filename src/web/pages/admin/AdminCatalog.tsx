import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { CategoryIcon, categoryIconKeys } from "../../components/Icon";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError } from "../../lib/api";
import { useI18n } from "../../lib/i18n";

interface TradeRow { id: string; slug: string; active: boolean; regulated: boolean; names: { fr?: string; en?: string }; pros: number }
interface CatRow { id: string; slug: string; icon: string; active: boolean; sortOrder: number; names: { fr?: string; en?: string }; trades: TradeRow[] }

export function AdminCatalog() {
  const { errorText } = useI18n();
  const [cats, setCats] = useState<CatRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [newCat, setNewCat] = useState({ fr: "", en: "", icon: "tools" });
  const [newTrade, setNewTrade] = useState({ fr: "", en: "", keywords: "" });
  const [edit, setEdit] = useState<{ id: string; type: "category" | "trade"; fr: string; en: string } | null>(null);

  const load = useCallback(() => api.get<{ categories: CatRow[] }>("/admin/catalog").then((r) => setCats(r.categories)), []);
  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg({ kind: "success", text: ok }); await load(); return true; }
    catch (e) { setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) }); return false; }
  };

  if (!cats) return <Spinner />;
  return (
    <>
      <PageTitle sub="Ajoutez, renommez, réordonnez ou désactivez des métiers sans modifier le code.">Catégories et métiers</PageTitle>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}

      <form className="card mb-6 grid gap-2 p-4 md:grid-cols-[1fr_1fr_140px_auto]"
        onSubmit={async (e) => { e.preventDefault(); if (await act(() => api.post("/admin/categories", { names: { fr: newCat.fr, en: newCat.en }, icon: newCat.icon }), "Catégorie créée.")) setNewCat({ fr: "", en: "", icon: "tools" }); }}>
        <input className="input" required placeholder="Nouvelle catégorie (FR)" value={newCat.fr} onChange={(e) => setNewCat({ ...newCat, fr: e.target.value })} />
        <input className="input" required placeholder="New category (EN)" value={newCat.en} onChange={(e) => setNewCat({ ...newCat, en: e.target.value })} />
        <select className="input" value={newCat.icon} onChange={(e) => setNewCat({ ...newCat, icon: e.target.value })}>
          {categoryIconKeys.map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        <button className="btn-primary"><Plus className="h-4 w-4" />Ajouter</button>
      </form>

      <div className="space-y-3">
        {cats.map((c, idx) => (
          <div key={c.id} className={`card ${c.active ? "" : "opacity-60"}`}>
            <div className="flex flex-wrap items-center gap-3 p-4">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><CategoryIcon name={c.icon} className="h-5 w-5" /></span>
              <button className="flex-1 text-left font-semibold" onClick={() => setOpen(open === c.id ? null : c.id)}>
                {c.names.fr} <span className="font-normal text-slate-500">/ {c.names.en} ({c.trades.length})</span>
              </button>
              <button className="btn-outline px-2 py-1 text-xs" disabled={idx === 0} onClick={() => act(async () => {
                await api.patch(`/admin/categories/${c.id}`, { sortOrder: cats[idx - 1].sortOrder });
                await api.patch(`/admin/categories/${cats[idx - 1].id}`, { sortOrder: c.sortOrder });
              }, "Ordre mis à jour.")}>Monter</button>
              <button className="btn-outline px-2 py-1 text-xs" onClick={() => setEdit({ id: c.id, type: "category", fr: c.names.fr ?? "", en: c.names.en ?? "" })}>Renommer</button>
              <button className="btn-outline px-2 py-1 text-xs" onClick={() => act(() => api.patch(`/admin/categories/${c.id}`, { active: !c.active }), c.active ? "Catégorie désactivée." : "Catégorie activée.")}>
                {c.active ? "Désactiver" : "Activer"}
              </button>
            </div>
            {open === c.id && (
              <div className="border-t border-slate-100 p-4">
                <table className="w-full text-sm">
                  <thead className="text-left text-slate-500"><tr><th className="py-1">Métier</th><th>Pros</th><th>Statut</th><th /></tr></thead>
                  <tbody>
                    {c.trades.map((tr) => (
                      <tr key={tr.id} className={`border-t border-slate-100 ${tr.active ? "" : "text-slate-400"}`}>
                        <td className="py-2">{tr.names.fr} <span className="text-slate-400">/ {tr.names.en}</span>{tr.regulated && <span className="badge ml-2 bg-amber-50 text-amber-800">Réglementé</span>}</td>
                        <td>{tr.pros}</td>
                        <td>{tr.active ? "Actif" : "Inactif"}</td>
                        <td className="space-x-2 text-right">
                          <button className="text-brand-700 underline" onClick={() => setEdit({ id: tr.id, type: "trade", fr: tr.names.fr ?? "", en: tr.names.en ?? "" })}>Renommer</button>
                          <button className="text-brand-700 underline" onClick={() => act(() => api.patch(`/admin/trades/${tr.id}`, { active: !tr.active }), "Métier mis à jour.")}>{tr.active ? "Désactiver" : "Activer"}</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <form className="mt-3 grid gap-2 md:grid-cols-[1fr_1fr_1fr_auto]"
                  onSubmit={async (e) => { e.preventDefault(); if (await act(() => api.post("/admin/trades", { categoryId: c.id, names: { fr: newTrade.fr, en: newTrade.en }, keywords: newTrade.keywords || undefined }), "Métier ajouté.")) setNewTrade({ fr: "", en: "", keywords: "" }); }}>
                  <input className="input" required placeholder="Nouveau métier (FR)" value={newTrade.fr} onChange={(e) => setNewTrade({ ...newTrade, fr: e.target.value })} />
                  <input className="input" required placeholder="New trade (EN)" value={newTrade.en} onChange={(e) => setNewTrade({ ...newTrade, en: e.target.value })} />
                  <input className="input" placeholder="Mots-clés de recherche" value={newTrade.keywords} onChange={(e) => setNewTrade({ ...newTrade, keywords: e.target.value })} />
                  <button className="btn-primary"><Plus className="h-4 w-4" />Ajouter</button>
                </form>
              </div>
            )}
          </div>
        ))}
      </div>

      {edit && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
          <form className="card w-full max-w-md space-y-3 p-6"
            onSubmit={async (e) => { e.preventDefault(); if (await act(() => api.patch(`/admin/${edit.type === "category" ? "categories" : "trades"}/${edit.id}`, { names: { fr: edit.fr, en: edit.en } }), "Nom mis à jour.")) setEdit(null); }}>
            <h2 className="font-display text-lg font-medium text-ink">Renommer</h2>
            <input className="input" required value={edit.fr} onChange={(e) => setEdit({ ...edit, fr: e.target.value })} />
            <input className="input" required value={edit.en} onChange={(e) => setEdit({ ...edit, en: e.target.value })} />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-outline" onClick={() => setEdit(null)}>Annuler</button>
              <button className="btn-primary">Enregistrer</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
