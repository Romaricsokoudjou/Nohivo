import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { Bell, ImagePlus, Inbox, Menu, Package, Plus, Trash2, Wallet } from "lucide-react";
import { Logo } from "../../components/Logo";
import { MobileMenu, type MenuItem } from "../../components/MobileMenu";
import { ScrollToTop } from "../../components/ScrollToTop";
import { InstallHint } from "../../components/InstallHint";
import { Alert, Field, Spinner } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useAppInstallMetadata } from "../../lib/proApp";
import { api, ApiRequestError, fileUrl, formatMoney, toMinor } from "../../lib/api";
import { useStoreAction } from "../../lib/store";
import { AgeDoor } from "./Lingerie";

/**
 * NOHIVO LINGERIE: the suppliers' application of the Lingerie department (Romaric, 2026-12-23 : « Un fournisseur doit
 * s'inscrire dans l'application … et il sera opérationnel sur Nohivo » ; « permet de s'inscrire, et d'ajouter les images des
 * accessoires et des produits dans les catégories des existants, et aussi … ajouter une catégorie, qui sera directement
 * visible dans Nohivo »). Clients buy in the NOHIVO application (Boutique › Lingerie). The account is the NOHIVO account.
 */
export function LingerieLayout() {
  const { user, logout } = useAuth();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const navigate = useNavigate();
  useAppInstallMetadata("lingerie", { fullPage: true });
  const [open, setOpen] = useState(false);
  const menuEntry = useRef(false);
  const openMenu = () => {
    window.history.pushState({ ...window.history.state, nohivoMenu: true }, "");
    menuEntry.current = true;
    setOpen(true);
  };
  const closeMenu = useCallback(() => {
    setOpen(false);
    if (menuEntry.current) { menuEntry.current = false; window.history.back(); }
  }, []);
  const leaveMenu = useCallback(() => { menuEntry.current = false; setOpen(false); }, []);
  useEffect(() => {
    const onPop = () => { if (menuEntry.current) { menuEntry.current = false; setOpen(false); } };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const menuItems: MenuItem[] = [
    { to: "/lingerie", label: l("Demandes et commandes", "Requests and orders"), icon: Inbox, end: true },
    { to: "/lingerie/publier", label: l("Mes articles", "My articles"), icon: ImagePlus },
    { to: "/lingerie/produits", label: l("Articles que je fournis", "Articles I supply"), icon: Package },
    ...(user ? [{ to: "/lingerie/portefeuille", label: l("Portefeuille", "Wallet"), icon: Wallet }] : []),
  ];
  const tab = ({ isActive }: { isActive: boolean }) =>
    `flex flex-col items-center gap-0.5 px-3 py-1 text-[0.7rem] font-semibold ${isActive ? "text-gold-300" : "text-white/70"}`;
  return (
    <div className={`min-h-screen bg-ivory sm:pb-0 ${user ? "pb-20" : ""}`}>
      <ScrollToTop />
      <header className="sticky top-0 z-30 bg-brand-950 text-white" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Link to="/lingerie" aria-label="NOHIVO LINGERIE"><Logo light lingerie /></Link>
          <div className="flex items-center gap-2">
            {user ? (
              <>
                <Link to="/notifications" className="rounded-full p-2 text-white/80 hover:bg-white/10" aria-label={l("Notifications", "Notifications")}>
                  <Bell className="h-5 w-5" aria-hidden="true" />
                </Link>
                <Link to="/lingerie/compte" aria-label={l("Mon compte", "My account")} className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-800 text-xs font-bold text-gold-300 ring-2 ring-gold-300/60">
                  {(user.firstName[0] ?? "").toUpperCase()}{(user.lastName?.[0] ?? "").toUpperCase()}
                </Link>
              </>
            ) : (
              <Link to="/connexion?next=/lingerie" className="rounded-full bg-gradient-to-b from-gold-300 to-gold-500 px-4 py-2 text-sm font-bold text-[#070a09]">
                {l("Se connecter", "Sign in")}
              </Link>
            )}
            <button className="rounded-full p-2 text-white hover:bg-white/10" onClick={openMenu} aria-label="Menu" aria-expanded={open}>
              <Menu className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <MobileMenu
        open={open}
        items={menuItems}
        onClose={closeMenu}
        onLeave={leaveMenu}
        signedIn={!!user}
        showRegister
        store
        lingerie
        always
        settingsPath="/lingerie/parametres"
        accountPath="/lingerie/compte"
        onLogout={async () => { leaveMenu(); await logout(); navigate("/lingerie", { replace: true }); }}
      />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <AdultGate><Outlet /></AdultGate>
      </main>
      {user && <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-white/10 bg-brand-950 pt-2 sm:hidden"
        style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }} aria-label="NOHIVO LINGERIE">
        <NavLink to="/lingerie" end className={tab}><Inbox className="h-5 w-5" aria-hidden="true" />{l("Demandes", "Requests")}</NavLink>
        <NavLink to="/lingerie/publier" className={tab}><ImagePlus className="h-5 w-5" aria-hidden="true" />{l("Articles", "Articles")}</NavLink>
        <NavLink to="/lingerie/portefeuille" className={tab}><Wallet className="h-5 w-5" aria-hidden="true" />{l("Portefeuille", "Wallet")}</NavLink>
      </nav>}
      <InstallHint app="lingerie" />
    </div>
  );
}

/** Suppliers of NOHIVO LINGERIE are adults: the same 18+ door as the clients, once. */
function AdultGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [adult, setAdult] = useState<boolean | null>(null);
  const check = useCallback(() => {
    if (!user) { setAdult(true); return; }
    api.get<{ adultConfirmed: boolean }>("/me/lingerie/privacy").then((r) => setAdult(r.adultConfirmed)).catch(() => setAdult(true));
  }, [user]);
  useEffect(() => { check(); }, [check]);
  if (adult === null) return <Spinner />;
  if (!adult) return <AgeDoor onDone={check} />;
  return <>{children}</>;
}

export interface LCat { code: string; parent: string; family: string; nameFr: string; nameEn: string; adult: boolean; audience: Side | null; leaf: boolean }
type Side = "femme" | "homme";
interface Version { id: string; quality: string | null; color: string | null; size: string | null; priceMinor: number; active: boolean }
interface MyArticle {
  id: string; name: string; status: string; categoryCode: string; categoryFr: string | null; authorizationNumber: string | null; audience: Side | null;
  currency: string; priceMinor: number | null; photos: { id: string; objectKey: string }[]; variants: Version[];
}

const errText = (e: unknown, l: (fr: string, en: string) => string) => {
  const code = e instanceof ApiRequestError ? e.code : "";
  if (code === "store_supplier_not_found") return l("Devenez d'abord fournisseur (votre NIF) depuis l'accueil de NOHIVO LINGERIE.", "Become a supplier first (your tax number) from the NOHIVO LINGERIE home.");
  if (code === "lingerie_authorization_missing") return l("Les cafés et bonbons demandent leur numéro d'autorisation sanitaire.", "Coffees and sweets need their health authorization number.");
  if (code === "lingerie_no_minors") return l("NOHIVO LINGERIE n'accepte aucun article ni catégorie pour enfants.", "NOHIVO LINGERIE accepts no article or category for children.");
  if (code === "lingerie_side_mismatch") return l("Ce rayon est de l'autre côté : un article femme va dans Lingerie femme, un article homme dans Lingerie homme.", "This rayon belongs to the other side.");
  if (code === "store_category_invalid") return l("Choisissez un rayon jusqu'au bout.", "Choose a rayon down to the last level.");
  if (code === "store_last_variant") return l("Gardez au moins une version en vente.", "Keep at least one version on sale.");
  if (code === "too_many_photos") return l("10 photos au maximum.", "10 photos at most.");
  return l("Cela n'a pas marché. Réessayez.", "That did not work. Try again.");
};

const SIDES: { side: Side; fr: string; en: string }[] = [{ side: "femme", fr: "Lingerie femme", en: "Women's" }, { side: "homme", fr: "Lingerie homme", en: "Men's" }];

/** Category picker, one level after the other (family, sub-category, rayon), only the categories of the side chosen. */
function CategoryPicker({ cats, side, value, onChange }: { cats: LCat[]; side: Side | ""; value: string; onChange: (code: string) => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const mine = cats.filter((c) => !side || !c.audience || c.audience === side);
  const byCode = new Map(mine.map((c) => [c.code, c]));
  const path: string[] = [];
  for (let k = byCode.get(value); k; k = byCode.get(k.parent)) path.unshift(k.code);
  const levels: { parent: string; chosen: string }[] = [{ parent: "lingerie", chosen: path[0] ?? "" }];
  path.forEach((code, i) => { if (!byCode.get(code)?.leaf) levels.push({ parent: code, chosen: path[i + 1] ?? "" }); });
  return (
    <div className="space-y-2">
      {levels.map((lv, i) => {
        const options = mine.filter((c) => c.parent === lv.parent);
        if (!options.length) return null;
        return (
          <select key={lv.parent} className="input" value={lv.chosen} required onChange={(e) => onChange(e.target.value || (i > 0 ? levels[i].parent : ""))}
            aria-label={i === 0 ? l("Catégorie", "Category") : l("Rayon", "Rayon")}>
            <option value="">{i === 0 ? l("Choisir la catégorie", "Choose the category") : l("Choisir le rayon", "Choose the rayon")}</option>
            {options.map((c) => <option key={c.code} value={c.code}>{lang === "en" ? c.nameEn : c.nameFr}{c.adult && i === 0 ? " (18+)" : ""}</option>)}
          </select>
        );
      })}
    </div>
  );
}

/** Prices of each version of an article, and its photos. */
function ArticleEditor({ base, a, onDone }: { base: string; a: MyArticle; onDone: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [prices, setPrices] = useState<Record<string, string>>(Object.fromEntries(a.variants.map((v) => [v.id, String(v.priceMinor)])));
  const [off, setOff] = useState<Record<string, boolean>>(Object.fromEntries(a.variants.map((v) => [v.id, !v.active])));
  const [err, setErr] = useState<string | null>(null);
  const save = () => {
    setErr(null);
    const variants = a.variants.map((v) => ({ id: v.id, priceMinor: toMinor(Number(prices[v.id].replace(/\s/g, "").replace(",", ".")) || v.priceMinor, a.currency), active: !off[v.id] }));
    void action.run(() => api.put(`${base}/products/${a.id}/prices`, { variants }).then(onDone).catch((x) => { setErr(errText(x, l)); throw x; }), l("Prix enregistrés.", "Prices saved."));
  };
  const addPhoto = (f: File | undefined) => {
    if (!f) return;
    const fd = new FormData(); fd.set("file", f);
    void action.run(() => api.post(`${base}/products/${a.id}/photos`, fd).then(onDone).catch((x) => { setErr(errText(x, l)); throw x; }));
  };
  return (
    <div className="space-y-3 border-t border-slate-100 pt-3">
      <div className="flex flex-wrap gap-2">
        {a.photos.map((ph) => (
          <span key={ph.id} className="relative">
            <img src={fileUrl(ph.objectKey)!} alt="" className="h-16 w-16 rounded-xl object-cover" />
            <button type="button" className="absolute -right-1 -top-1 rounded-full bg-white p-1 shadow" aria-label={l("Retirer la photo", "Remove the photo")}
              onClick={() => void action.run(() => api.del(`${base}/products/${a.id}/photos/${ph.id}`).then(onDone))}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></button>
          </span>
        ))}
        {a.photos.length < 10 && (
          <label className="flex h-16 w-16 cursor-pointer items-center justify-center rounded-xl border border-dashed border-slate-300 text-slate-500">
            <ImagePlus className="h-5 w-5" aria-hidden="true" /><span className="sr-only">{l("Ajouter une photo", "Add a photo")}</span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => addPhoto(e.target.files?.[0])} />
          </label>
        )}
      </div>
      <ul className="space-y-2">
        {a.variants.map((v) => (
          <li key={v.id} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate">{[v.quality, v.color, v.size].filter(Boolean).join(" · ") || l("Standard", "Standard")}</span>
            <input className="input w-28 py-1.5" inputMode="decimal" value={prices[v.id]} onChange={(e) => setPrices({ ...prices, [v.id]: e.target.value })} aria-label={l("Prix", "Price")} />
            <label className="flex items-center gap-1 text-xs text-slate-600"><input type="checkbox" checked={!off[v.id]} onChange={(e) => setOff({ ...off, [v.id]: !e.target.checked })} />{l("En vente", "On sale")}</label>
          </li>
        ))}
      </ul>
      {err && <Alert>{err}</Alert>}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <button type="button" className="btn-primary w-full" disabled={action.busy} onClick={save}>{l("Enregistrer les prix", "Save the prices")}</button>
    </div>
  );
}

/**
 * Articles of NOHIVO LINGERIE, for a supplier (their own, base /me/lingerie/supplier) and for the administration (every one,
 * base /admin/lingerie): « l'administrateur doit être capable, d'ajouter des découvertes, d'ajouter une catégorie, d'ajouter
 * les photos, et de mettre les prix, de même que le fournisseur peut le faire aussi » (Romaric, 16:25). Women's or men's,
 * never both; never anything for children.
 */
export function LingerieCatalogEditor({ base, admin = false }: { base: string; admin?: boolean }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [cats, setCats] = useState<LCat[]>([]);
  const [mine, setMine] = useState<MyArticle[] | null>(null);
  const [q, setQ] = useState("");
  const [side, setSide] = useState<Side | "">("");
  const [form, setForm] = useState({ categoryCode: "", name: "", brand: "", description: "", authorizationNumber: "", colors: "", sizes: "" });
  const [qualities, setQualities] = useState<{ quality: string; price: string }[]>([{ quality: "", price: "" }]);
  const [photos, setPhotos] = useState<File[]>([]);
  const [newCat, setNewCat] = useState({ name: "", adult: false, open: false, parentCode: "", side: "" as Side | "" });
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    api.get<{ categories: LCat[] }>(`${base}/categories`).then((r) => setCats(r.categories)).catch(() => setCats([]));
    api.get<{ products: MyArticle[] }>(`${base}/products${q ? `?q=${encodeURIComponent(q)}` : ""}`).then((r) => setMine(r.products)).catch(() => setMine([]));
  }, [base, q]);
  useEffect(() => { load(); }, [load]);
  const family = cats.find((c) => c.code === form.categoryCode)?.family;
  const edible = family === "lingerie-gourmandises";
  const leaf = !!cats.find((c) => c.code === form.categoryCode)?.leaf;
  const publish = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!side) { setErr(l("Choisissez Lingerie femme ou Lingerie homme.", "Choose women's or men's.")); return; }
    const lines = qualities.map((x) => ({ quality: x.quality.trim(), price: Number(x.price.replace(/\s/g, "").replace(",", ".")) })).filter((x) => x.price > 0);
    if (!lines.length) { setErr(l("Indiquez au moins un prix.", "Give at least one price.")); return; }
    const colors = form.colors.split(",").map((x) => x.trim()).filter(Boolean);
    const sizes = form.sizes.split(",").map((x) => x.trim()).filter(Boolean);
    const variants = lines.flatMap((ln) => (colors.length ? colors : [""]).flatMap((color) => (sizes.length ? sizes : [""]).map((size) => ({
      quality: ln.quality || undefined, color: color || undefined, size: size || undefined, priceMinor: toMinor(ln.price, "XAF"),
    })))).slice(0, 40);
    await action.run(async () => {
      try {
        const r = await api.post<{ id: string }>(`${base}/products`, {
          categoryCode: form.categoryCode, audience: side, name: form.name, brand: form.brand, description: form.description,
          authorizationNumber: form.authorizationNumber, variants,
        });
        for (const f of photos) { const fd = new FormData(); fd.set("file", f); await api.post(`${base}/products/${r.id}/photos`, fd); }
      } catch (x) { setErr(errText(x, l)); load(); return "failed"; }
      setForm({ ...form, name: "", brand: "", description: "", authorizationNumber: "", colors: "", sizes: "" });
      setQualities([{ quality: "", price: "" }]);
      setPhotos([]);
      load();
      return "ok";
    }, (r) => (r === "ok" ? l("Article en ligne dans NOHIVO.", "Article online in NOHIVO.") : undefined));
  };
  const addCategory = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    await action.run(async () => {
      const r = await api.post<{ code: string }>(admin ? "/admin/lingerie/categories" : `${base}/categories`, {
        name: newCat.name, adult: newCat.adult, parentCode: newCat.parentCode || undefined, audience: admin && !newCat.parentCode && newCat.side ? newCat.side : undefined,
      }).catch((x) => { setErr(errText(x, l)); return null; });
      if (!r) return "failed";
      setNewCat({ name: "", adult: false, open: false, parentCode: "", side: "" });
      load();
      setForm((f) => ({ ...f, categoryCode: r.code }));
      return "ok";
    }, (r) => (r === "ok" ? l("Catégorie ajoutée.", "Category added.") : undefined));
  };
  const parents = cats.filter((c) => c.parent === "lingerie" || cats.find((p) => p.code === c.parent)?.parent === "lingerie");
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <form onSubmit={publish} className="card space-y-4 p-5">
        <h1 className="font-display text-2xl font-bold text-ink">{l("Publier un article", "Publish an article")}</h1>
        <div className="grid grid-cols-2 gap-2">
          {SIDES.map((x) => (
            <button key={x.side} type="button" onClick={() => { setSide(x.side); setForm({ ...form, categoryCode: "" }); }}
              className={`rounded-2xl px-3 py-3 font-display text-base font-bold ${side === x.side ? "bg-brand-950 text-white" : "border border-slate-200 bg-white text-ink"}`}>
              {lang === "en" ? x.en : x.fr}
            </button>
          ))}
        </div>
        {side && <CategoryPicker cats={cats} side={side} value={form.categoryCode} onChange={(code) => setForm({ ...form, categoryCode: code })} />}
        {!newCat.open ? (
          <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700" onClick={() => setNewCat({ ...newCat, open: true })}><Plus className="h-4 w-4" aria-hidden="true" />{l("Ajouter une catégorie", "Add a category")}</button>
        ) : null}
        <Field label={l("Nom de l'article", "Article name")}><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} maxLength={160} /></Field>
        <Field label={l("Marque (facultatif)", "Brand (optional)")}><input className="input" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} maxLength={60} /></Field>
        <Field label={l("Description", "Description")}><textarea className="input min-h-24" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={4000} /></Field>
        {edible && <Field label={l("N° d'autorisation sanitaire", "Health authorization number")}><input className="input" value={form.authorizationNumber} onChange={(e) => setForm({ ...form, authorizationNumber: e.target.value })} required maxLength={80} /></Field>}
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-ink">{l("Qualités et prix client (FCFA)", "Qualities and client prices (FCFA)")}</legend>
          {qualities.map((x, i) => (
            <div key={i} className="flex gap-2">
              <input className="input flex-1" value={x.quality} placeholder={l("Qualité (ex. Standard, Premium)", "Quality (e.g. Standard, Premium)")} maxLength={40}
                onChange={(e) => setQualities(qualities.map((y, k) => (k === i ? { ...y, quality: e.target.value } : y)))} />
              <input className="input w-32" inputMode="decimal" value={x.price} placeholder={l("Prix", "Price")} required={i === 0}
                onChange={(e) => setQualities(qualities.map((y, k) => (k === i ? { ...y, price: e.target.value } : y)))} />
              {qualities.length > 1 && <button type="button" className="p-2 text-slate-500" aria-label={l("Retirer", "Remove")} onClick={() => setQualities(qualities.filter((_, k) => k !== i))}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>}
            </div>
          ))}
          {qualities.length < 5 && <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700" onClick={() => setQualities([...qualities, { quality: "", price: "" }])}><Plus className="h-4 w-4" aria-hidden="true" />{l("Ajouter une qualité", "Add a quality")}</button>}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={l("Couleurs (séparées par des virgules)", "Colours (comma separated)")}><input className="input" value={form.colors} onChange={(e) => setForm({ ...form, colors: e.target.value })} placeholder="Noir, Rouge" /></Field>
          <Field label={l("Tailles", "Sizes")}><input className="input" value={form.sizes} onChange={(e) => setForm({ ...form, sizes: e.target.value })} placeholder="S, M, L" /></Field>
        </div>
        <Field label={l("Photos (10 au maximum, sans nudité, jamais d'enfant)", "Photos (10 at most, no nudity, never a child)")}>
          <input type="file" accept="image/*" multiple className="input" onChange={(e) => setPhotos([...(e.target.files ?? [])].slice(0, 10))} />
        </Field>
        {err && <Alert>{err}</Alert>}
        {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
        {!admin && <p className="text-xs text-slate-500">{l("Vous recevez 90 % du prix à la livraison.", "You receive 90 % of the price at delivery.")}</p>}
        <button className="btn-primary w-full" disabled={action.busy || !leaf || !side}>{l("Mettre en ligne", "Put online")}</button>
      </form>

      {newCat.open && (
        <form onSubmit={addCategory} className="card space-y-3 p-5">
          <h2 className="font-display text-lg font-bold text-ink">{l("Nouvelle catégorie", "New category")}</h2>
          <Field label={l("Nom", "Name")}><input className="input" value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} required minLength={2} maxLength={60} /></Field>
          <Field label={l("Placée sous", "Placed under")}>
            <select className="input" value={newCat.parentCode} onChange={(e) => setNewCat({ ...newCat, parentCode: e.target.value })}>
              <option value="">{l("Nouvelle catégorie principale", "New main category")}</option>
              {parents.map((c) => <option key={c.code} value={c.code}>{c.parent === "lingerie" ? "" : "— "}{lang === "en" ? c.nameEn : c.nameFr}</option>)}
            </select>
          </Field>
          {admin && !newCat.parentCode && (
            <Field label={l("Côté", "Side")}>
              <select className="input" value={newCat.side} onChange={(e) => setNewCat({ ...newCat, side: e.target.value as Side | "" })}>
                <option value="">{l("Les deux côtés (chaque article choisit le sien)", "Both sides (each article picks its own)")}</option>
                <option value="femme">{l("Lingerie femme seulement", "Women's only")}</option>
                <option value="homme">{l("Lingerie homme seulement", "Men's only")}</option>
              </select>
            </Field>
          )}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={newCat.adult} onChange={(e) => setNewCat({ ...newCat, adult: e.target.checked })} />{l("Réservée aux 18 ans et plus", "For people aged 18 and over")}</label>
          <p className="text-xs text-slate-500">{l("Aucune catégorie pour enfants dans NOHIVO LINGERIE.", "No category for children in NOHIVO LINGERIE.")}</p>
          <div className="flex gap-2">
            <button type="button" className="btn-outline flex-1" onClick={() => setNewCat({ name: "", adult: false, open: false, parentCode: "", side: "" })}>{l("Annuler", "Cancel")}</button>
            <button className="btn-primary flex-1" disabled={action.busy}>{l("Ajouter", "Add")}</button>
          </div>
        </form>
      )}

      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold text-ink">{admin ? l("Articles de NOHIVO LINGERIE", "NOHIVO LINGERIE articles") : l("Mes articles en ligne", "My articles online")}</h2>
        {admin && <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={l("Rechercher un article", "Search an article")} />}
        {!mine ? <Spinner /> : mine.length === 0 ? <p className="text-sm text-slate-600">{l("Aucun article pour l'instant.", "No article yet.")}</p> : (
          <ul className="space-y-2">
            {mine.map((a) => (
              <li key={a.id} className="card space-y-2 p-3">
                <div className="flex items-center gap-3">
                  {a.photos[0] ? <img src={fileUrl(a.photos[0].objectKey)!} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" /> : <span className="h-14 w-14 shrink-0 rounded-xl bg-slate-100" />}
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === a.id ? null : a.id)}>
                    <span className="block truncate font-semibold text-ink">{a.name}</span>
                    <span className="block text-xs text-slate-500">{a.audience === "homme" ? l("Homme", "Men") : a.audience === "femme" ? l("Femme", "Women") : ""} · {a.categoryFr ?? ""}{a.priceMinor != null ? ` · ${formatMoney(a.priceMinor, a.currency, lang)}` : ""}{a.status !== "approved" ? ` · ${l("retiré", "removed")}` : ""}</span>
                  </button>
                  <button className="rounded-full p-2 text-slate-500 hover:bg-slate-100" aria-label={l("Retirer l'article", "Withdraw the article")} disabled={action.busy}
                    onClick={() => action.run(() => api.del(`${base}/products/${a.id}`).then(load), l("Article retiré.", "Article withdrawn."))}>
                    <Trash2 className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
                {open === a.id && <ArticleEditor base={base} a={a} onDone={load} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** « Mes articles » of a supplier. */
export function LingeriePublishPage() {
  const { lang } = useI18n();
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <div className="card mx-auto max-w-md p-6 text-center"><Link to="/connexion?next=/lingerie/publier" className="btn-primary inline-flex">{lang === "en" ? "Sign in" : "Se connecter"}</Link></div>;
  return <LingerieCatalogEditor base="/me/lingerie/supplier" />;
}
