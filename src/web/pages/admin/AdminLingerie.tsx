import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import { Alert, Spinner } from "../../components/ui";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useStoreAction } from "../../lib/store";
import { LingerieCatalogEditor } from "../lingerie/LingerieSupplier";
import { formatDateTime } from "../../lib/jobs";

/**
 * ADMIN › Lingerie (Romaric, 2026-12-23): the adult categories of the Lingerie department, country by country, and the
 * categories themselves (a supplier's category too: hide it, rename it, or mark it for adults).
 */
interface Rule { adult: boolean; closed: string[] }
interface Cat { code: string; parent: string; family: string | null; audience: string | null; nameFr: string; adult: boolean; active: boolean; bySupplier: boolean; products: number }

export function AdminLingeriePage() {
  const action = useStoreAction();
  const [data, setData] = useState<{ rules: Record<string, Rule>; countries: { code: string; name: string }[]; categories: Cat[] } | null>(null);
  const [rules, setRules] = useState<Record<string, Rule>>({});
  const load = useCallback(() => api.get<{ rules: Record<string, Rule>; countries: { code: string; name: string }[]; categories: Cat[] }>("/admin/lingerie/rules")
    .then((r) => { setData(r); setRules(r.rules ?? {}); }), []);
  useEffect(() => { void load(); }, [load]);
  if (!data) return <Spinner />;
  // Closed per country by family (2nd level); its sub-categories and rayons follow.
  const adultCats = data.categories.filter((c) => c.adult && !c.family);
  const byCode = new Map(data.categories.map((c) => [c.code, c]));
  const depth = (c: Cat) => { let d = 0; for (let k = byCode.get(c.parent); k; k = byCode.get(k.parent)) d++; return d; };
  // Tree order: each family followed by what is below it.
  const ordered: Cat[] = [];
  const walk = (parent: string) => data.categories.filter((c) => c.parent === parent).forEach((c) => { ordered.push(c); walk(c.code); });
  walk("lingerie");
  const rule = (cc: string): Rule => rules[cc] ?? { adult: false, closed: [] };
  const setRule = (cc: string, r: Rule) => setRules({ ...rules, [cc]: r });
  const save = () => action.run(() => api.put("/admin/lingerie/rules", { rules }).then(load), "Enregistré.");
  const cat = (code: string, body: Partial<{ active: boolean; adult: boolean }>) => action.run(() => api.put(`/admin/lingerie/categories/${code}`, body).then(load), "Catégorie mise à jour.");
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-ink">NOHIVO LINGERIE</h1>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <section className="card space-y-3 p-5">
        <h2 className="font-display text-lg font-bold text-ink">Catégories 18+ par pays</h2>
        <ul className="divide-y divide-slate-100">
          {data.countries.map((co) => {
            const r = rule(co.code);
            return (
              <li key={co.code} className="space-y-2 py-3">
                <label className="flex items-center justify-between gap-3 text-sm font-semibold text-ink">
                  {co.name}
                  <input type="checkbox" className="h-5 w-5" checked={r.adult} onChange={(e) => setRule(co.code, { ...r, adult: e.target.checked })} aria-label={`18+ ouvert : ${co.name}`} />
                </label>
                {r.adult && (
                  <div className="flex flex-wrap gap-2">
                    {adultCats.map((c) => {
                      const open = !r.closed.includes(c.code);
                      return (
                        <button key={c.code} type="button" onClick={() => setRule(co.code, { ...r, closed: open ? [...r.closed, c.code] : r.closed.filter((x) => x !== c.code) })}
                          className={`rounded-full px-3 py-1.5 text-xs font-semibold ${open ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>
                          {c.nameFr} · {open ? "Ouvert" : "Fermé"}
                        </button>
                      );
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <button className="btn-primary" disabled={action.busy} onClick={save}>Enregistrer</button>
      </section>
      <section className="card space-y-3 p-5">
        <h2 className="font-display text-lg font-bold text-ink">Catégories du rayon Lingerie</h2>
        <ul className="divide-y divide-slate-100">
          {ordered.map((c) => (
            <li key={c.code} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" style={{ paddingLeft: `${depth(c) * 16}px` }}>
              <span>
                <span className={depth(c) ? "text-ink" : "font-semibold text-ink"}>{c.nameFr}</span>
                {!depth(c) && c.audience && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs">{c.audience === "femme" ? "Femme" : "Homme"}</span>}
                <span className="ml-2 text-xs text-slate-500">{c.products} article{c.products > 1 ? "s" : ""}{c.bySupplier ? " · ajoutée par un fournisseur" : ""}</span>
              </span>
              <span className="flex gap-2">
                {!depth(c) && <button className="btn-outline px-3 py-1 text-xs" disabled={action.busy} onClick={() => cat(c.code, { adult: !c.adult })}>{c.adult ? "18+ : oui" : "18+ : non"}</button>}
                <button className="btn-outline px-3 py-1 text-xs" disabled={action.busy} onClick={() => cat(c.code, { active: !c.active })}>{c.active ? "Masquer" : "Remettre"}</button>
              </span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-500">Articles, photos, prix et nouvelles catégories : ADMIN › NOHIVO LINGERIE · Articles.</p>
      </section>
    </div>
  );
}

/**
 * ADMIN › Promotions (Romaric : « L'administrateur peut écrire le nom d'un produit dans sa barre de recherche, et choisis une
 * option promo, il peut aussi arrêter la promotion »), with the Friday Black Friday.
 */
interface Found { id: string; name: string; code: string; brand: string; currency: string; priceMinor: number | null; promoBp: number; photoKey: string | null }
interface Live { id: string; title: string; kind: string; percentBp: number; startsAt: string; endsAt: string; zone: { countries?: string[] } | null; productId: string | null; productName: string | null; photoKey: string | null }

export function AdminPromotionsPage() {
  const action = useStoreAction();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [picked, setPicked] = useState<Found | null>(null);
  const [promo, setPromo] = useState({ percent: "15", days: "7", countries: "" });
  const [live, setLive] = useState<Live[] | null>(null);
  const [bf, setBf] = useState<{ enabled: boolean; percentBp: number; maxSold: number } | null>(null);
  const loadLive = useCallback(() => api.get<{ promotions: Live[]; blackFriday: { enabled: boolean; percentBp: number; maxSold: number } }>("/admin/promotions")
    .then((r) => { setLive(r.promotions); setBf(r.blackFriday); }), []);
  useEffect(() => { void loadLive(); }, [loadLive]);
  const search = (e: FormEvent) => { e.preventDefault(); if (q.trim()) api.get<{ products: Found[] }>(`/admin/promotions/products?q=${encodeURIComponent(q.trim())}`).then((r) => setFound(r.products)); };
  const start = (e: FormEvent) => {
    e.preventDefault();
    if (!picked) return;
    const countries = promo.countries.split(",").map((x) => x.trim().toUpperCase()).filter((x) => x.length === 2);
    action.run(() => api.post("/admin/promotions", { productId: picked.id, percent: Number(promo.percent), days: Number(promo.days), countries: countries.length ? countries : undefined })
      .then(() => { setPicked(null); return loadLive(); }), "Promotion lancée.");
  };
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-ink">Promotions</h1>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <form onSubmit={search} className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2">
        <Search className="h-5 w-5 text-slate-400" aria-hidden="true" />
        <input className="min-w-0 flex-1 bg-transparent outline-none" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom du produit" aria-label="Nom du produit" />
        <button className="btn-primary px-4 py-1.5 text-sm">Chercher</button>
      </form>
      {found && (
        <ul className="space-y-2">
          {found.length === 0 && <li className="text-sm text-slate-600">Aucun produit.</li>}
          {found.map((p) => (
            <li key={p.id} className="card flex items-center gap-3 p-3">
              {p.photoKey ? <img src={fileUrl(p.photoKey)!} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <span className="h-12 w-12 rounded-lg bg-slate-100" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-ink">{p.name}</span>
                <span className="block text-xs text-slate-500">{p.brand}{p.priceMinor != null ? ` · ${formatMoney(p.priceMinor, p.currency, "fr")}` : ""}{p.promoBp ? ` · −${p.promoBp / 100} % en cours` : ""}</span>
              </span>
              <button className="btn-primary px-3 py-1.5 text-sm" onClick={() => setPicked(p)}>Promo</button>
            </li>
          ))}
        </ul>
      )}
      {picked && (
        <form onSubmit={start} className="card space-y-3 p-5">
          <h2 className="font-display text-lg font-bold text-ink">Promo : {picked.name}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm">Remise (%)<input className="input" inputMode="numeric" value={promo.percent} onChange={(e) => setPromo({ ...promo, percent: e.target.value })} /></label>
            <label className="block text-sm">Nombre de jours<input className="input" inputMode="numeric" value={promo.days} onChange={(e) => setPromo({ ...promo, days: e.target.value })} /></label>
            <label className="block text-sm">Pays (ex. CM, CA), vide = votre zone<input className="input uppercase" value={promo.countries} onChange={(e) => setPromo({ ...promo, countries: e.target.value })} /></label>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn-outline flex-1" onClick={() => setPicked(null)}>Annuler</button>
            <button className="btn-primary flex-1" disabled={action.busy}>Lancer la promo</button>
          </div>
        </form>
      )}
      <section className="card space-y-3 p-5">
        <h2 className="font-display text-lg font-bold text-ink">En cours</h2>
        {!live ? <Spinner /> : live.length === 0 ? <p className="text-sm text-slate-600">Aucune promotion en cours.</p> : (
          <ul className="divide-y divide-slate-100">
            {live.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-ink">{p.productName ?? p.title}</span>
                  <span className="block text-xs text-slate-500">{p.kind === "black_friday" ? "Black Friday" : "Promo"} · −{p.percentBp / 100} % · jusqu'au {new Date(p.endsAt).toLocaleString("fr-FR")}{p.zone?.countries?.length ? ` · ${p.zone.countries.join(", ")}` : " · partout"}</span>
                </span>
                <button className="btn-outline shrink-0 px-3 py-1 text-xs" disabled={action.busy} onClick={() => action.run(() => api.post(`/admin/promotions/${p.id}/stop`).then(loadLive), "Promotion arrêtée.")}>Arrêter</button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {bf && (
        <section className="card space-y-3 p-5">
          <h2 className="font-display text-lg font-bold text-ink">Black Friday chaque vendredi</h2>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={bf.enabled} onChange={(e) => setBf({ ...bf, enabled: e.target.checked })} />Actif</label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">Remise (%)<input className="input" inputMode="numeric" value={bf.percentBp / 100} onChange={(e) => setBf({ ...bf, percentBp: Number(e.target.value || 0) * 100 })} /></label>
            <label className="block text-sm">Vendu au plus (fois dans la semaine)<input className="input" inputMode="numeric" value={bf.maxSold} onChange={(e) => setBf({ ...bf, maxSold: Number(e.target.value || 0) })} /></label>
          </div>
          <p className="text-xs text-slate-500">Remise partagée : le fournisseur reçoit 90 % du prix réduit.</p>
          <button className="btn-primary" disabled={action.busy} onClick={() => action.run(() => api.put("/admin/promotions/black-friday", { enabled: bf.enabled, percent: Math.round(bf.percentBp / 100), maxSold: bf.maxSold }).then(loadLive), "Enregistré.")}>Enregistrer</button>
        </section>
      )}
    </div>
  );
}

/** ADMIN › NOHIVO LINGERIE · Articles: the same tools as a supplier, on every article (Romaric, 16:25). */
export function AdminLingerieArticlesPage() {
  return <LingerieCatalogEditor base="/admin/lingerie" admin />;
}

interface AdminBasket {
  id: string; number: string; deliveryState: "free" | "discuss" | "due" | "paid"; feeMinor: number | null; itemsMinor: number; freeFromMinor: number | null;
  currency: string; note: string | null; createdAt: string; clientName: string; clientMemberId: string; deliveryName: string; deliveryPhone: string;
  deliveryCity: string; deliveryCountry: string; deliveryAddress: string; orders: { id: string; number: string; status: string; productName: string; quantity: number }[];
}

const BASKET_STATES: Record<AdminBasket["deliveryState"], string> = { discuss: "À appeler", due: "Frais à payer par le client", paid: "Frais payés", free: "Livraison gratuite" };

/**
 * ADMIN › Corbeilles LINGERIE (Romaric, 2026-12-23 : « Nohivo entrera en contact avec le client après la commande validée pour
 * discuter les frais de livraison si l'achat est moins de 150 000 FCFA »): call the client, enter the agreed fee (0 = offered).
 */
export function AdminBasketsPage() {
  const action = useStoreAction();
  const [state, setState] = useState<"discuss" | "due" | "paid" | "free" | "all">("discuss");
  const [rows, setRows] = useState<AdminBasket[] | null>(null);
  const [fee, setFee] = useState<Record<string, { amount: string; note: string }>>({});
  const load = useCallback(() => api.get<{ baskets: AdminBasket[] }>(`/admin/store/baskets?state=${state}`).then((r) => setRows(r.baskets)).catch(() => setRows([])), [state]);
  useEffect(() => { void load(); }, [load]);
  const save = (b: AdminBasket) => {
    const f = fee[b.id] ?? { amount: "", note: "" };
    const amount = Number(f.amount.replace(/\s/g, ""));
    if (!(amount >= 0) || f.amount.trim() === "") return;
    void action.run(() => api.post(`/admin/store/baskets/${b.id}/fee`, { feeMinor: Math.round(amount), note: f.note || undefined }).then(load), "Frais enregistrés, client prévenu.");
  };
  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-bold text-ink">Corbeilles NOHIVO LINGERIE</h1>
      <p className="text-sm text-slate-600">Sous le seuil de livraison gratuite, appelez le client, puis indiquez les frais convenus (0 = livraison offerte). La commande part une fois les frais réglés.</p>
      <div className="flex flex-wrap gap-2">
        {(["discuss", "due", "paid", "free", "all"] as const).map((s) => (
          <button key={s} onClick={() => setState(s)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${state === s ? "bg-ink text-white" : "bg-white text-ink ring-1 ring-slate-200"}`}>
            {s === "all" ? "Toutes" : BASKET_STATES[s]}
          </button>
        ))}
      </div>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-6 text-center text-slate-600">Aucune corbeille ici.</p> : (
        <ul className="space-y-3">
          {rows.map((b) => (
            <li key={b.id} className="card space-y-2 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink">{b.number} · {formatMoney(b.itemsMinor, b.currency, "fr")}</span>
                <span className="rounded-full bg-gold-50 px-2 py-0.5 text-xs font-semibold text-ink">{BASKET_STATES[b.deliveryState]}{b.feeMinor != null && b.deliveryState !== "free" ? ` · ${formatMoney(b.feeMinor, b.currency, "fr")}` : ""}</span>
              </div>
              <p className="text-slate-700">{b.deliveryName} · <a className="font-semibold text-brand-700" href={`tel:${b.deliveryPhone}`}>{b.deliveryPhone}</a> · {b.deliveryAddress}, {b.deliveryCity} ({b.deliveryCountry})</p>
              <p className="text-xs text-slate-500">{b.clientName} · {b.clientMemberId} · {formatDateTime(b.createdAt, "fr")}</p>
              <ul className="text-xs text-slate-600">{b.orders.map((o) => <li key={o.id}>{o.number} · {o.productName} × {o.quantity} · {o.status}</li>)}</ul>
              {(b.deliveryState === "discuss" || b.deliveryState === "due") && (
                <div className="flex flex-wrap gap-2">
                  <input className="input w-36" inputMode="numeric" placeholder="Frais (FCFA)" value={fee[b.id]?.amount ?? ""} onChange={(e) => setFee({ ...fee, [b.id]: { amount: e.target.value, note: fee[b.id]?.note ?? "" } })} />
                  <input className="input min-w-0 flex-1" placeholder="Note pour le client (facultatif)" maxLength={300} value={fee[b.id]?.note ?? ""} onChange={(e) => setFee({ ...fee, [b.id]: { amount: fee[b.id]?.amount ?? "", note: e.target.value } })} />
                  <button className="btn-primary" disabled={action.busy} onClick={() => save(b)}>Enregistrer</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
