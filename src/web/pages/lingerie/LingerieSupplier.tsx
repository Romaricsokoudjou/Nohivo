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

interface Cat { code: string; nameFr: string; nameEn: string; adult: boolean }
interface MyArticle {
  id: string; name: string; status: string; categoryCode: string; categoryFr: string | null; authorizationNumber: string | null;
  currency: string; priceMinor: number | null; photos: { id: string; objectKey: string }[];
}

const errText = (e: unknown, l: (fr: string, en: string) => string) => {
  const code = e instanceof ApiRequestError ? e.code : "";
  if (code === "store_supplier_not_found") return l("Devenez d'abord fournisseur (votre NIF) depuis l'accueil de NOHIVO LINGERIE.", "Become a supplier first (your tax number) from the NOHIVO LINGERIE home.");
  if (code === "lingerie_authorization_missing") return l("Les cafés et bonbons demandent leur numéro d'autorisation sanitaire.", "Coffees and sweets need their health authorization number.");
  if (code === "too_many_photos") return l("10 photos au maximum.", "10 photos at most.");
  return l("Cela n'a pas marché. Réessayez.", "That did not work. Try again.");
};

/** « Mes articles »: publish an article with its photos in a category, or add a category; both show at once in NOHIVO. */
export function LingeriePublishPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user, loading } = useAuth();
  const action = useStoreAction();
  const [cats, setCats] = useState<Cat[]>([]);
  const [mine, setMine] = useState<MyArticle[] | null>(null);
  const [form, setForm] = useState({ categoryCode: "", name: "", brand: "", description: "", authorizationNumber: "", price: "", colors: "", sizes: "" });
  const [photos, setPhotos] = useState<File[]>([]);
  const [newCat, setNewCat] = useState({ name: "", adult: false, open: false });
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    api.get<{ categories: Cat[] }>("/me/lingerie/supplier/categories").then((r) => setCats(r.categories)).catch(() => setCats([]));
    api.get<{ products: MyArticle[] }>("/me/lingerie/supplier/products").then((r) => setMine(r.products)).catch(() => setMine([]));
  }, []);
  useEffect(() => { if (user) load(); }, [user, load]);
  if (loading) return <Spinner />;
  if (!user) return <div className="card mx-auto max-w-md p-6 text-center"><Link to="/connexion?next=/lingerie/publier" className="btn-primary inline-flex">{l("Se connecter", "Sign in")}</Link></div>;
  const edible = form.categoryCode === "lingerie-gourmandises";
  const publish = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const price = Number(form.price.replace(/\s/g, "").replace(",", "."));
    if (!price || price <= 0) { setErr(l("Indiquez le prix.", "Give the price.")); return; }
    const colors = form.colors.split(",").map((x) => x.trim()).filter(Boolean);
    const sizes = form.sizes.split(",").map((x) => x.trim()).filter(Boolean);
    const priceMinor = toMinor(price, "XAF");
    const variants = (colors.length ? colors : [null]).flatMap((color) => (sizes.length ? sizes : [null]).map((size) => ({ color: color ?? undefined, size: size ?? undefined, priceMinor }))).slice(0, 20);
    await action.run(async () => {
      try {
        const r = await api.post<{ id: string }>("/me/lingerie/supplier/products", {
          categoryCode: form.categoryCode, name: form.name, brand: form.brand, description: form.description,
          authorizationNumber: form.authorizationNumber, variants,
        });
        for (const f of photos) { const fd = new FormData(); fd.set("file", f); await api.post(`/me/lingerie/supplier/products/${r.id}/photos`, fd); }
      } catch (x) { setErr(errText(x, l)); load(); return "failed"; }
      setForm({ categoryCode: form.categoryCode, name: "", brand: "", description: "", authorizationNumber: "", price: "", colors: "", sizes: "" });
      setPhotos([]);
      load();
      return "ok";
    }, (r) => (r === "ok" ? l("Article en ligne dans NOHIVO.", "Article online in NOHIVO.") : undefined));
  };
  const addCategory = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    await action.run(async () => {
      const r = await api.post<{ code: string }>("/me/lingerie/supplier/categories", { name: newCat.name, adult: newCat.adult }).catch((x) => { setErr(errText(x, l)); return null; });
      if (!r) return "failed";
      setNewCat({ name: "", adult: false, open: false });
      load();
      setForm((f) => ({ ...f, categoryCode: r.code }));
      return "ok";
    }, (r) => (r === "ok" ? l("Catégorie ajoutée.", "Category added.") : undefined));
  };
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <form onSubmit={publish} className="card space-y-4 p-5">
        <h1 className="font-display text-2xl font-bold text-ink">{l("Publier un article", "Publish an article")}</h1>
        <Field label={l("Catégorie", "Category")}>
          <select className="input" value={form.categoryCode} onChange={(e) => setForm({ ...form, categoryCode: e.target.value })} required>
            <option value="">{l("Choisir", "Choose")}</option>
            {cats.map((c) => <option key={c.code} value={c.code}>{lang === "en" ? c.nameEn : c.nameFr}{c.adult ? " (18+)" : ""}</option>)}
          </select>
        </Field>
        {!newCat.open ? (
          <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700" onClick={() => setNewCat({ ...newCat, open: true })}><Plus className="h-4 w-4" aria-hidden="true" />{l("Ajouter une catégorie", "Add a category")}</button>
        ) : null}
        <Field label={l("Nom de l'article", "Article name")}><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} maxLength={160} /></Field>
        <Field label={l("Marque (facultatif)", "Brand (optional)")}><input className="input" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} maxLength={60} /></Field>
        <Field label={l("Description", "Description")}><textarea className="input min-h-24" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={4000} /></Field>
        {edible && <Field label={l("N° d'autorisation sanitaire", "Health authorization number")}><input className="input" value={form.authorizationNumber} onChange={(e) => setForm({ ...form, authorizationNumber: e.target.value })} required maxLength={80} /></Field>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={l("Prix client (FCFA)", "Client price (FCFA)")}><input className="input" inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required /></Field>
          <Field label={l("Couleurs (séparées par des virgules)", "Colours (comma separated)")}><input className="input" value={form.colors} onChange={(e) => setForm({ ...form, colors: e.target.value })} placeholder="Noir, Rouge" /></Field>
          <Field label={l("Tailles", "Sizes")}><input className="input" value={form.sizes} onChange={(e) => setForm({ ...form, sizes: e.target.value })} placeholder="S, M, L" /></Field>
        </div>
        <Field label={l("Photos (10 au maximum, sans nudité)", "Photos (10 at most, no nudity)")}>
          <input type="file" accept="image/*" multiple className="input" onChange={(e) => setPhotos([...(e.target.files ?? [])].slice(0, 10))} />
        </Field>
        {err && <Alert>{err}</Alert>}
        {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
        <p className="text-xs text-slate-500">{l("Vous recevez 90 % du prix à la livraison.", "You receive 90 % of the price at delivery.")}</p>
        <button className="btn-primary w-full" disabled={action.busy || !form.categoryCode}>{l("Mettre en ligne", "Put online")}</button>
      </form>

      {newCat.open && (
        <form onSubmit={addCategory} className="card space-y-3 p-5">
          <h2 className="font-display text-lg font-bold text-ink">{l("Nouvelle catégorie", "New category")}</h2>
          <Field label={l("Nom", "Name")}><input className="input" value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} required minLength={2} maxLength={60} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={newCat.adult} onChange={(e) => setNewCat({ ...newCat, adult: e.target.checked })} />{l("Réservée aux 18 ans et plus", "For people aged 18 and over")}</label>
          <div className="flex gap-2">
            <button type="button" className="btn-outline flex-1" onClick={() => setNewCat({ name: "", adult: false, open: false })}>{l("Annuler", "Cancel")}</button>
            <button className="btn-primary flex-1" disabled={action.busy}>{l("Ajouter", "Add")}</button>
          </div>
        </form>
      )}

      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold text-ink">{l("Mes articles en ligne", "My articles online")}</h2>
        {!mine ? <Spinner /> : mine.length === 0 ? <p className="text-sm text-slate-600">{l("Aucun article pour l'instant.", "No article yet.")}</p> : (
          <ul className="space-y-2">
            {mine.map((a) => (
              <li key={a.id} className="card flex items-center gap-3 p-3">
                {a.photos[0] ? <img src={fileUrl(a.photos[0].objectKey)!} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" /> : <span className="h-14 w-14 shrink-0 rounded-xl bg-slate-100" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink">{a.name}</span>
                  <span className="block text-xs text-slate-500">{a.categoryFr ?? ""}{a.priceMinor != null ? ` · ${formatMoney(a.priceMinor, a.currency, lang)}` : ""}{a.status !== "approved" ? ` · ${l("retiré par NOHIVO", "removed by NOHIVO")}` : ""}</span>
                </span>
                <button className="rounded-full p-2 text-slate-500 hover:bg-slate-100" aria-label={l("Retirer l'article", "Withdraw the article")} disabled={action.busy}
                  onClick={() => action.run(() => api.del(`/me/lingerie/supplier/products/${a.id}`).then(load), l("Article retiré.", "Article withdrawn."))}>
                  <Trash2 className="h-5 w-5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
