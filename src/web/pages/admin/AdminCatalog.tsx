import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUp, Plus } from "lucide-react";
import { CategoryIcon, categoryIconKeys } from "../../components/Icon";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError } from "../../lib/api";
import { useI18n } from "../../lib/i18n";

type Module = "workers" | "home";
interface TradeRow {
  id: string; slug: string; active: boolean; regulated: boolean; childCare: boolean; sortOrder: number;
  skills: string | null; keywords: string | null; requiredDocuments: string[]; names: { fr?: string; en?: string }; pros: number; homeCandidates: number;
}
interface CatRow {
  id: string; slug: string; icon: string; active: boolean; sortOrder: number; module: Module; parentId: string | null;
  names: { fr?: string; en?: string }; trades: TradeRow[];
}

const MODULES: { key: Module; label: string }[] = [{ key: "workers", label: "WORKERS" }, { key: "home", label: "HOME SERVICES" }];
const DOCS: { key: string; label: string }[] = [
  { key: "certificate", label: "Diplôme ou certificat" },
  { key: "insurance", label: "Assurance professionnelle" },
  { key: "business_registration", label: "Registre de commerce" },
];
const moduleLabel = (m: Module) => (m === "home" ? "HOME SERVICES" : "WORKERS");

type TradeEdit = {
  id: string; fr: string; en: string; keywords: string; skills: string; requiredDocuments: string[]; childCare: boolean; regulated: boolean; categoryId: string;
};

/**
 * One list of trades for WORKERS and HOME SERVICES (Romaric, 2026-12-22): families, their categories and their trades.
 * Every change is used at once by the sign-up, the client search and the profiles. A deactivated trade disappears from sign-up
 * and search; the professionals who already have it keep it.
 */
export function AdminCatalog() {
  const { errorText } = useI18n();
  const [cats, setCats] = useState<CatRow[] | null>(null);
  const [mod, setMod] = useState<Module>("workers");
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [newFamily, setNewFamily] = useState({ fr: "", en: "" });
  const [newCat, setNewCat] = useState({ fr: "", en: "", icon: "tools", parentId: "" });
  const [newTrade, setNewTrade] = useState({ fr: "", en: "", keywords: "" });
  const [rename, setRename] = useState<{ id: string; fr: string; en: string } | null>(null);
  const [edit, setEdit] = useState<TradeEdit | null>(null);

  const load = useCallback(() => api.get<{ categories: CatRow[] }>("/admin/catalog").then((r) => setCats(r.categories)), []);
  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg({ kind: "success", text: ok }); await load(); return true; }
    catch (e) { setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) }); return false; }
  };

  const view = useMemo(() => {
    const all = cats ?? [];
    // A family has no parent and no trades of its own: it holds categories.
    const isFamily = (c: CatRow) => !c.parentId && c.trades.length === 0 && (all.some((k) => k.parentId === c.id) || c.slug.startsWith("famille-"));
    const allFamilies = all.filter(isFamily);
    const families = allFamilies.filter((f) => f.module === mod);
    const groups = families.map((f) => ({ family: f, cats: all.filter((c) => c.parentId === f.id) }));
    const loose = all.filter((c) => c.module === mod && !c.parentId && !isFamily(c));
    const leaves = all.filter((c) => !isFamily(c));
    return { allFamilies, families, groups, loose, leaves };
  }, [cats, mod]);

  if (!cats) return <Spinner />;

  const swap = (list: { id: string; sortOrder: number }[], idx: number, path: string) => act(async () => {
    await api.patch(`${path}/${list[idx].id}`, { sortOrder: list[idx - 1].sortOrder });
    await api.patch(`${path}/${list[idx - 1].id}`, { sortOrder: list[idx].sortOrder });
  }, "Ordre mis à jour.");

  const categoryCard = (c: CatRow, idx: number, siblings: CatRow[]) => (
    <div key={c.id} className={`card ${c.active ? "" : "opacity-60"}`}>
      <div className="flex flex-wrap items-center gap-2 p-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><CategoryIcon name={c.icon} className="h-4 w-4" /></span>
        <button className="flex-1 text-left font-semibold" onClick={() => setOpen(open === c.id ? null : c.id)}>
          {c.names.fr} <span className="font-normal text-slate-500">/ {c.names.en} ({c.trades.filter((t) => t.active).length} actifs sur {c.trades.length})</span>
        </button>
        <button className="btn-outline px-2 py-1 text-xs" disabled={idx === 0} aria-label="Monter" onClick={() => swap(siblings, idx, "/admin/categories")}><ArrowUp className="h-3.5 w-3.5" /></button>
        <button className="btn-outline px-2 py-1 text-xs" onClick={() => setRename({ id: c.id, fr: c.names.fr ?? "", en: c.names.en ?? "" })}>Renommer</button>
        <select className="input h-8 w-48 py-0 text-xs" aria-label="Famille" value={c.parentId ?? ""}
          onChange={(e) => act(() => api.patch(`/admin/categories/${c.id}`, { parentId: e.target.value || null }), "Catégorie déplacée.")}>
          <option value="">Sans famille</option>
          {view.allFamilies.map((f) => <option key={f.id} value={f.id}>{moduleLabel(f.module)} › {f.names.fr}</option>)}
        </select>
        <button className="btn-outline px-2 py-1 text-xs" onClick={() => act(() => api.patch(`/admin/categories/${c.id}`, { active: !c.active }), c.active ? "Catégorie désactivée." : "Catégorie activée.")}>
          {c.active ? "Désactiver" : "Activer"}
        </button>
      </div>
      {open === c.id && (
        <div className="border-t border-slate-100 p-3">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500"><tr><th className="py-1">Métier</th><th>Inscrits</th><th /></tr></thead>
            <tbody>
              {c.trades.map((tr, ti) => (
                <tr key={tr.id} className={`border-t border-slate-100 align-top ${tr.active ? "" : "text-slate-400"}`}>
                  <td className="py-2">
                    {tr.names.fr} <span className="text-slate-400">/ {tr.names.en}</span>
                    {!tr.active && <span className="badge ml-2 bg-slate-100 text-slate-600">Désactivé</span>}
                    {tr.regulated && <span className="badge ml-2 bg-amber-50 text-amber-800">Réglementé</span>}
                    {tr.childCare && <span className="badge ml-2 bg-amber-50 text-amber-800">Garde d'enfants</span>}
                    {tr.requiredDocuments.map((d) => <span key={d} className="badge ml-2 bg-brand-50 text-brand-800">{DOCS.find((x) => x.key === d)?.label ?? d}</span>)}
                    {tr.skills && <p className="text-xs text-slate-500">Compétences : {tr.skills}</p>}
                  </td>
                  <td>{c.module === "home" ? tr.homeCandidates : tr.pros}</td>
                  <td className="space-x-2 whitespace-nowrap text-right">
                    <button className="text-brand-700 underline disabled:text-slate-300 disabled:no-underline" disabled={ti === 0} onClick={() => swap(c.trades, ti, "/admin/trades")}>Monter</button>
                    <button className="text-brand-700 underline" onClick={() => setEdit({
                      id: tr.id, fr: tr.names.fr ?? "", en: tr.names.en ?? "", keywords: tr.keywords ?? "", skills: tr.skills ?? "",
                      requiredDocuments: tr.requiredDocuments, childCare: tr.childCare, regulated: tr.regulated, categoryId: c.id,
                    })}>Modifier</button>
                    <button className="text-brand-700 underline" onClick={() => act(() => api.patch(`/admin/trades/${tr.id}`, { active: !tr.active }), tr.active ? "Métier désactivé. Les inscrits le gardent." : "Métier activé.")}>{tr.active ? "Désactiver" : "Activer"}</button>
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
  );

  return (
    <>
      <PageTitle sub="Une seule liste de métiers pour l'inscription, la recherche des clients et les profils.">Catégories et métiers</PageTitle>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}

      <div className="mb-5 flex gap-2">
        {MODULES.map((m) => (
          <button key={m.key} className={m.key === mod ? "btn-primary" : "btn-outline"} onClick={() => { setMod(m.key); setOpen(null); }}>{m.label}</button>
        ))}
      </div>

      <div className="space-y-6">
        {view.groups.map(({ family: f, cats: list }, fi) => (
          <section key={f.id}>
            <div className={`mb-2 flex flex-wrap items-center gap-2 ${f.active ? "" : "opacity-60"}`}>
              <h2 className="flex-1 font-display text-lg font-bold text-ink">{f.names.fr} <span className="text-sm font-normal text-slate-500">/ {f.names.en}</span></h2>
              <button className="btn-outline px-2 py-1 text-xs" disabled={fi === 0} aria-label="Monter la famille" onClick={() => swap(view.families, fi, "/admin/categories")}><ArrowUp className="h-3.5 w-3.5" /></button>
              <button className="btn-outline px-2 py-1 text-xs" onClick={() => setRename({ id: f.id, fr: f.names.fr ?? "", en: f.names.en ?? "" })}>Renommer</button>
              <button className="btn-outline px-2 py-1 text-xs" onClick={() => act(() => api.patch(`/admin/categories/${f.id}`, { module: f.module === "home" ? "workers" : "home" }), "Famille déplacée.")}>
                Passer dans {moduleLabel(f.module === "home" ? "workers" : "home")}
              </button>
              <button className="btn-outline px-2 py-1 text-xs" onClick={() => act(() => api.patch(`/admin/categories/${f.id}`, { active: !f.active }), f.active ? "Famille désactivée." : "Famille activée.")}>
                {f.active ? "Désactiver" : "Activer"}
              </button>
            </div>
            <div className="space-y-2">{list.map((c, i) => categoryCard(c, i, list))}</div>
          </section>
        ))}
        {view.loose.length > 0 && (
          <section>
            <h2 className="mb-2 font-display text-lg font-bold text-ink">Sans famille</h2>
            <div className="space-y-2">{view.loose.map((c, i) => categoryCard(c, i, view.loose))}</div>
          </section>
        )}
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <form className="card grid gap-2 p-4"
          onSubmit={async (e) => { e.preventDefault(); if (await act(() => api.post("/admin/categories", { names: { fr: newCat.fr, en: newCat.en }, icon: newCat.icon, module: mod, parentId: newCat.parentId || null }), "Catégorie créée.")) setNewCat({ fr: "", en: "", icon: "tools", parentId: "" }); }}>
          <p className="font-semibold">Nouvelle catégorie {moduleLabel(mod)}</p>
          <input className="input" required placeholder="Nom (FR)" value={newCat.fr} onChange={(e) => setNewCat({ ...newCat, fr: e.target.value })} />
          <input className="input" required placeholder="Name (EN)" value={newCat.en} onChange={(e) => setNewCat({ ...newCat, en: e.target.value })} />
          <select className="input" aria-label="Famille" value={newCat.parentId} onChange={(e) => setNewCat({ ...newCat, parentId: e.target.value })}>
            <option value="">Sans famille</option>
            {view.families.map((f) => <option key={f.id} value={f.id}>{f.names.fr}</option>)}
          </select>
          <select className="input" aria-label="Icône" value={newCat.icon} onChange={(e) => setNewCat({ ...newCat, icon: e.target.value })}>
            {categoryIconKeys.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <button className="btn-primary"><Plus className="h-4 w-4" />Ajouter</button>
        </form>
        <form className="card grid content-start gap-2 p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act(() => api.post("/admin/categories", { names: { fr: newFamily.fr, en: newFamily.en }, icon: "grid", module: mod }), "Famille créée. Rangez-y des catégories avec la liste « Famille ».")) setNewFamily({ fr: "", en: "" });
          }}>
          <p className="font-semibold">Nouvelle famille {moduleLabel(mod)}</p>
          <input className="input" required placeholder="Nom (FR)" value={newFamily.fr} onChange={(e) => setNewFamily({ ...newFamily, fr: e.target.value })} />
          <input className="input" required placeholder="Name (EN)" value={newFamily.en} onChange={(e) => setNewFamily({ ...newFamily, en: e.target.value })} />
          <button className="btn-outline"><Plus className="h-4 w-4" />Ajouter la famille</button>
        </form>
      </div>

      {rename && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form className="card w-full max-w-md space-y-3 p-6"
            onSubmit={async (e) => { e.preventDefault(); if (await act(() => api.patch(`/admin/categories/${rename.id}`, { names: { fr: rename.fr, en: rename.en } }), "Nom mis à jour.")) setRename(null); }}>
            <h2 className="font-display text-lg font-bold text-ink">Renommer</h2>
            <input className="input" required value={rename.fr} onChange={(e) => setRename({ ...rename, fr: e.target.value })} />
            <input className="input" required value={rename.en} onChange={(e) => setRename({ ...rename, en: e.target.value })} />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-outline" onClick={() => setRename(null)}>Annuler</button>
              <button className="btn-primary">Enregistrer</button>
            </div>
          </form>
        </div>
      )}

      {edit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-4">
          <form className="card my-auto w-full max-w-lg space-y-3 p-6"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await act(() => api.patch(`/admin/trades/${edit.id}`, {
                names: { fr: edit.fr, en: edit.en }, keywords: edit.keywords || null, skills: edit.skills || null,
                requiredDocuments: edit.requiredDocuments, childCare: edit.childCare, regulated: edit.regulated, categoryId: edit.categoryId,
              }), "Métier enregistré.")) setEdit(null);
            }}>
            <h2 className="font-display text-lg font-bold text-ink">Modifier le métier</h2>
            <label className="block text-sm">Nom (FR)<input className="input mt-1" required value={edit.fr} onChange={(e) => setEdit({ ...edit, fr: e.target.value })} /></label>
            <label className="block text-sm">Name (EN)<input className="input mt-1" required value={edit.en} onChange={(e) => setEdit({ ...edit, en: e.target.value })} /></label>
            <label className="block text-sm">Mots-clés de recherche<input className="input mt-1" value={edit.keywords} onChange={(e) => setEdit({ ...edit, keywords: e.target.value })} /></label>
            <label className="block text-sm">Compétences proposées, séparées par des virgules<input className="input mt-1" value={edit.skills} onChange={(e) => setEdit({ ...edit, skills: e.target.value })} /></label>
            <label className="block text-sm">Catégorie
              <select className="input mt-1" value={edit.categoryId} onChange={(e) => setEdit({ ...edit, categoryId: e.target.value })}>
                {view.leaves.map((k) => <option key={k.id} value={k.id}>{moduleLabel(k.module)} › {k.names.fr}</option>)}
              </select>
            </label>
            <fieldset className="text-sm">
              <legend className="mb-1">Documents demandés en plus de la CNI</legend>
              {DOCS.map((d) => (
                <label key={d.key} className="mr-4 inline-flex items-center gap-1">
                  <input type="checkbox" checked={edit.requiredDocuments.includes(d.key)}
                    onChange={(e) => setEdit({ ...edit, requiredDocuments: e.target.checked ? [...edit.requiredDocuments, d.key] : edit.requiredDocuments.filter((x) => x !== d.key) })} />
                  {d.label}
                </label>
              ))}
            </fieldset>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.regulated} onChange={(e) => setEdit({ ...edit, regulated: e.target.checked })} />Métier réglementé</label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={edit.childCare} onChange={(e) => {
                if (!e.target.checked || window.confirm("Garde d'enfants : les 3 contrôles renforcés seront demandés, et les inscrits déjà validés sans eux repassent en validation.")) setEdit({ ...edit, childCare: e.target.checked });
              }} />Garde d'enfants (contrôles renforcés)
            </label>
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
