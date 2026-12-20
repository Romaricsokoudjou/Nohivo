import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { isPayoutPending, PayoutCodeBox, type PayoutPending } from "../../components/PayoutCode";
import { Link } from "react-router";
import { Check, CheckCircle2, FileSignature, FileText, Package, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { PhoneInput } from "../../components/PhoneInput";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useCountries, flag } from "../../lib/ref";
import { formatDate, formatDateTime } from "../../lib/jobs";
import { fold } from "../../lib/fold";
import { SellerDashboard } from "./StoreSellerOrders";
import {
  DOC_KINDS, DOC_LABELS, REQUIRED_DOCS, SELLER_TYPES, SELLER_TYPE_LABELS, STATUS_LABELS, STATUS_TONE, loadStoreSectors, missingLabel, percent, useStoreAction,
  type DocKind, type StoreSector, type ShopStatus, type StoreContract, type StoreDocument, type StoreEvent, type StoreShop,
} from "../../lib/store";

interface MineResponse {
  shop: StoreShop | null;
  documents?: StoreDocument[];
  contracts?: StoreContract[];
  events?: StoreEvent[];
  missing?: string[];
}

const EDITABLE: ShopStatus[] = ["draft", "incomplete"];

export function StatusChip({ status }: { status: ShopStatus }) {
  const { lang } = useI18n();
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_TONE[status]}`}>{STATUS_LABELS[status][lang === "en" ? "en" : "fr"]}</span>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card space-y-4 p-5">
      <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
      {children}
    </section>
  );
}

/** NOHIVO STORE seller space: the file, its documents, the contract and the status of the shop. */
export function StoreSellerPage() {
  const { user, loading } = useAuth();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [data, setData] = useState<MineResponse | null>(null);
  const action = useStoreAction();
  const load = useCallback(() => api.get<MineResponse>("/me/store").then(setData).catch(() => setData({ shop: null })), []);
  useEffect(() => { if (user) load(); }, [user, load]);

  if (loading) return <Spinner />;
  if (!user) {
    return (
      <div className="card mx-auto max-w-md space-y-4 p-6 text-center">
        <h1 className="font-display text-2xl font-bold text-ink">{l("Espace vendeurs", "Sellers' space")}</h1>
        <p className="text-slate-600">{l("Gérez votre boutique avec votre compte NOHIVO. Vos clients achètent dans l'application NOHIVO.", "Run your shop with your NOHIVO account. Your clients buy in the NOHIVO application.")}</p>
        <Link to="/connexion?next=/store" className="btn-primary inline-flex">{l("Se connecter", "Sign in")}</Link>
        <p className="text-sm"><Link to="/inscription?next=/store" className="font-semibold text-brand-700">{l("Créer un compte NOHIVO", "Create a NOHIVO account")}</Link></p>
      </div>
    );
  }
  if (!data) return <Spinner />;

  if (!data.shop) {
    return (
      <div className="card mx-auto max-w-lg space-y-4 p-6">
        <h1 className="font-display text-2xl font-bold text-ink">{l("Ouvrir ma boutique NOHIVO STORE", "Open my NOHIVO STORE shop")}</h1>
        <ul className="space-y-2 text-sm text-slate-700">
          <li className="flex gap-2"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />{l("Appareils neufs uniquement, garantie de 12 mois minimum", "New devices only, 12-month warranty minimum")}</li>
          <li className="flex gap-2"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />{l("Aucun abonnement, une commission sur chaque vente", "No subscription, a commission on each sale")}</li>
          <li className="flex gap-2"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />{l("Dossier vérifié par NOHIVO, puis contrat à signer", "File checked by NOHIVO, then a contract to sign")}</li>
        </ul>
        {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
        <button className="btn-primary w-full" disabled={action.busy} onClick={() => action.run(() => api.post("/me/store").then(load))}>
          {l("Commencer mon dossier", "Start my file")}
        </button>
      </div>
    );
  }

  const shop = data.shop;
  const editable = EDITABLE.includes(shop.status);
  const pending = (data.contracts ?? []).find((c) => c.status === "sent");
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{l("Boutique", "Shop")} {shop.code}</p>
            <h1 className="font-display text-2xl font-bold text-ink">{shop.tradeName || l("Ma boutique", "My shop")}</h1>
          </div>
          <StatusChip status={shop.status} />
        </div>
        <p className="text-sm text-slate-600">{l("Commission NOHIVO", "NOHIVO commission")} : <strong className="text-ink">{percent(shop.commissionBp)} %</strong></p>
        {shop.status === "incomplete" && (
          <Alert kind="info">
            {shop.reviewNote && <p>{shop.reviewNote}</p>}
            {shop.requestedDocuments.length > 0 && <p className="mt-1">{shop.requestedDocuments.map((d) => DOC_LABELS[d][lang === "en" ? "en" : "fr"]).join(", ")}</p>}
          </Alert>
        )}
        {shop.status === "refused" && shop.reviewNote && <Alert>{shop.reviewNote}</Alert>}
        {shop.status === "suspended" && shop.suspensionReason && <Alert>{shop.suspensionReason}</Alert>}
      </div>

      {shop.status === "active" && <SellerDashboard />}

      {shop.status === "active" && (
        <div className="grid gap-2 sm:grid-cols-4">
          {([["/store/vendeur/commandes", l("Commandes", "Orders")], ["/store/vendeur/sav", l("SAV", "After-sales")], ["/store/vendeur/avis", l("Avis clients", "Reviews")], ["/store/vendeur/promotions", l("Promotions", "Promotions")]] as const).map(([to, t]) => (
            <Link key={to} to={to} className="card p-4 text-center font-semibold text-ink transition hover:shadow-md">{t}</Link>
          ))}
        </div>
      )}

      {["accepted", "contract_pending", "contract_signed", "active"].includes(shop.status) && (
        <Link to="/store/vendeur/produits" className="card flex items-center justify-between gap-4 p-5 transition hover:shadow-md">
          <span>
            <span className="block font-display text-lg font-bold text-ink">{l("Mes produits et mes stocks", "My products and stock")}</span>
            <span className="block text-sm text-slate-600">{shop.status === "active" ? l("Catalogue, variantes, prix, stocks, IMEI", "Catalogue, variants, prices, stock, IMEI") : l("Préparez vos produits dès maintenant", "Prepare your products now")}</span>
          </span>
          <Package className="h-6 w-6 shrink-0 text-gold-600" aria-hidden="true" />
        </Link>
      )}

      {pending && <ContractToSign contract={pending} shop={shop} onSigned={load} />}

      <SectorsSection shop={shop} onSaved={load} />

      {editable ? (
        <>
          <ApplicationForm shop={shop} onSaved={load} />
          <Documents shop={shop} documents={data.documents ?? []} onChange={load} />
          <Section title={l("Envoyer le dossier", "Send the file")}>
            {(data.missing ?? []).length > 0 && (
              <ul className="space-y-1 text-sm text-amber-900">
                {data.missing!.map((m) => <li key={m}>• {missingLabel(m, lang)}</li>)}
              </ul>
            )}
            {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
            <button className="btn-primary w-full" disabled={action.busy || (data.missing ?? []).length > 0}
              onClick={() => action.run(() => api.post("/me/store/submit").then(load))}>
              {l("Soumettre mon dossier", "Submit my file")}
            </button>
          </Section>
        </>
      ) : (
        <Summary shop={shop} documents={data.documents ?? []} />
      )}

      {(data.contracts ?? []).some((c) => c.status === "signed") && (
        <Section title={l("Contrats signés", "Signed contracts")}>
          {data.contracts!.filter((c) => c.status === "signed").map((c) => (
            <details key={c.id} className="rounded-xl border border-slate-200 p-3">
              <summary className="cursor-pointer text-sm font-semibold text-ink">
                {c.title} · v{c.version} · {l("signé le", "signed on")} {formatDate(c.signedAt!, lang)} · {percent(c.commissionBp)} %
              </summary>
              <pre className="mt-3 max-h-96 overflow-y-auto whitespace-pre-wrap font-sans text-sm text-slate-700">{c.body}</pre>
              <p className="mt-2 break-all text-xs text-slate-400">SHA-256 {c.sha256}</p>
            </details>
          ))}
        </Section>
      )}

      {(data.events ?? []).length > 0 && (
        <Section title={l("Historique", "History")}>
          <ol className="space-y-2 text-sm">
            {data.events!.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline gap-2">
                <span className="text-xs text-slate-500">{formatDateTime(e.createdAt, lang)}</span>
                <span className="font-semibold text-ink">{STATUS_LABELS[e.toStatus][lang === "en" ? "en" : "fr"]}</span>
                {e.note && <span className="text-slate-600">{e.note}</span>}
              </li>
            ))}
          </ol>
        </Section>
      )}
    </div>
  );
}

/** The categories the supplier works in (one or more), with the restaurant's name for the Restaurant category. */
function SectorsSection({ shop, onSaved }: { shop: StoreShop; onSaved: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [sectors, setSectors] = useState<StoreSector[] | null>(null);
  const [chosen, setChosen] = useState<string[]>(shop.sectors ?? []);
  const [restaurant, setRestaurant] = useState<{ id: string | null; name: string } | null>(
    shop.restaurantName ? { id: shop.restaurantProId, name: shop.restaurantName } : null,
  );
  const [q, setQ] = useState("");
  useEffect(() => { loadStoreSectors().then(setSectors).catch(() => setSectors([])); }, []);
  if (!sectors) return null;
  const name = (s: StoreSector) => (lang === "en" ? s.nameEn : s.nameFr);
  const shown = sectors.filter((s) => !q || fold(name(s)).includes(fold(q)));
  const toggle = (code: string) => setChosen((c) => (c.includes(code) ? c.filter((x) => x !== code) : [...c, code]));
  const needsRestaurant = sectors.some((s) => s.restaurant && chosen.includes(s.code));
  const missingBrands = sectors.some((s) => s.needsBrands && chosen.includes(s.code) && !(shop.brands ?? []).some((b) => b.sector === s.code));
  const save = () => action.run(async () => {
    await api.put("/me/store/sectors", {
      sectors: chosen,
      restaurantName: needsRestaurant ? restaurant?.name : undefined,
      restaurantProId: needsRestaurant ? restaurant?.id ?? null : null,
    });
    onSaved();
  }, () => l("Enregistré.", "Saved."));
  return (
    <Section title={l("Catégories de produits", "Product categories")}>
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input className="input pl-9" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={l("Rechercher", "Search")} aria-label={l("Rechercher une catégorie", "Search a category")} />
      </label>
      <div className="flex flex-wrap gap-2">
        {shown.map((s) => {
          const on = chosen.includes(s.code);
          return (
            <button key={s.code} type="button" aria-pressed={on} onClick={() => toggle(s.code)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold transition ${on ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-brand-400"}`}>
              {on && <Check className="h-4 w-4" aria-hidden="true" />}{name(s)}
            </button>
          );
        })}
      </div>
      {sectors.filter((s) => s.needsBrands && chosen.includes(s.code)).map((s) => (
        <BrandsBox key={s.code} sector={s} brands={(shop.brands ?? []).filter((b) => b.sector === s.code)} onChange={onSaved} />
      ))}
      {needsRestaurant && <RestaurantPicker value={restaurant} onChange={setRestaurant} />}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <button type="button" className="btn-outline w-full" disabled={action.busy || chosen.length === 0 || (needsRestaurant && !restaurant) || missingBrands} onClick={() => void save()}>
        {l("Enregistrer", "Save")}
      </button>
    </Section>
  );
}

/** The brands a supplier sells in a category that needs them (electric motorbikes): one brand per addition. */
function BrandsBox({ sector, brands, onChange }: { sector: StoreSector; brands: { id: string; name: string }[]; onChange: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [name, setName] = useState("");
  const add = () => action.run(async () => {
    await api.post("/me/store/brands", { sector: sector.code, name: name.trim() });
    setName("");
    onChange();
  });
  const remove = (id: string) => action.run(async () => {
    await api.del(`/me/store/brands/${id}`);
    onChange();
  });
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-4">
      <p className="text-sm font-semibold text-ink">{l("Ajouter vos marques", "Add your brands")} · {lang === "en" ? sector.nameEn : sector.nameFr}</p>
      {brands.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {brands.map((b) => (
            <li key={b.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1 text-sm font-semibold text-ink">
              {b.name}
              <button type="button" className="rounded-full p-1 text-slate-500 hover:bg-slate-200" aria-label={l(`Retirer ${b.name}`, `Remove ${b.name}`)} disabled={action.busy} onClick={() => void remove(b.id)}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 2) void add(); }}>
        <input className="input min-w-0 flex-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={l("Nom de la marque", "Brand name")} aria-label={l("Nom de la marque", "Brand name")} />
        <button type="submit" className="btn-outline shrink-0" disabled={action.busy || name.trim().length < 2}>
          <Plus className="h-4 w-4" aria-hidden="true" />{l("Ajouter", "Add")}
        </button>
      </form>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
    </div>
  );
}

/** Picks a restaurant already on NOHIVO, or adds its name when it is not in the list. */
function RestaurantPicker({ value, onChange }: { value: { id: string | null; name: string } | null; onChange: (v: { id: string | null; name: string } | null) => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [q, setQ] = useState("");
  const [list, setList] = useState<{ id: string; name: string; city: string | null }[]>([]);
  useEffect(() => {
    if (value) return;
    let alive = true;
    const t = setTimeout(() => {
      api.get<{ restaurants: { id: string; name: string; city: string | null }[] }>(`/me/store/restaurants${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`)
        .then((r) => { if (alive) setList(r.restaurants); })
        .catch(() => null);
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [q, value]);
  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
        <p className="text-sm"><span className="text-slate-500">{l("Restaurant", "Restaurant")} : </span><strong className="text-ink">{value.name}</strong></p>
        <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => onChange(null)}>{l("Changer", "Change")}</button>
      </div>
    );
  }
  const typed = q.trim();
  const exact = list.some((r) => fold(r.name) === fold(typed));
  return (
    <div className="space-y-2">
      <Field label={l("Votre restaurant", "Your restaurant")}>
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={l("Rechercher", "Search")} maxLength={160} />
      </Field>
      <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
        {list.map((r) => (
          <li key={r.id}>
            <button type="button" className="w-full px-4 py-2.5 text-left text-sm hover:bg-slate-50" onClick={() => onChange({ id: r.id, name: r.name })}>
              <span className="font-semibold text-ink">{r.name}</span>{r.city && <span className="text-slate-500"> · {r.city}</span>}
            </button>
          </li>
        ))}
        {typed.length >= 2 && !exact && (
          <li>
            <button type="button" className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-semibold text-brand-700 hover:bg-slate-50" onClick={() => onChange({ id: null, name: typed })}>
              <Plus className="h-4 w-4" aria-hidden="true" />{l(`Ajouter « ${typed} »`, `Add “${typed}”`)}
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

function ApplicationForm({ shop, onSaved }: { shop: StoreShop; onSaved: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const countries = useCountries();
  const action = useStoreAction();
  const [f, setF] = useState({
    sellerType: shop.sellerType ?? "", firstName: shop.firstName ?? "", lastName: shop.lastName ?? "", phone: shop.phone ?? "",
    email: shop.email ?? "", countryCode: shop.countryCode ?? "", city: shop.city ?? "", address: shop.address ?? "",
    companyName: shop.companyName ?? "", tradeName: shop.tradeName ?? "", rccm: shop.rccm ?? "", taxId: shop.taxId ?? "",
    shopAddress: shop.shopAddress ?? "", description: shop.description ?? "", payoutMethod: shop.payoutMethod ?? "",
  });
  const [payout, setPayout] = useState<Record<string, string>>(shop.payoutDetails ?? {});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const setP = (k: string) => (e: { target: { value: string } }) => setPayout((p) => ({ ...p, [k]: e.target.value }));
  // New or changed payout details: a code is sent by e-mail and must be entered before the file is saved.
  const [pending, setPending] = useState<PayoutPending | null>(null);
  const [code, setCode] = useState("");
  useEffect(() => { setPending(null); setCode(""); }, [f.payoutMethod, payout]);
  const save = (withCode: boolean) => action.run(async () => {
    const r = await api.put("/me/store/application", {
      ...f, sellerType: f.sellerType || null, countryCode: f.countryCode || null, payoutMethod: f.payoutMethod || null, payoutDetails: payout,
      payoutCode: withCode && code ? code : undefined,
    });
    if (isPayoutPending(r)) { setPending(r); return r; }
    setPending(null);
    setCode("");
    onSaved();
    return r;
  }, (r) => isPayoutPending(r)
    ? l("Un code de confirmation vient de vous être envoyé par e-mail pour vos coordonnées de paiement.", "A confirmation code has just been sent to you by e-mail for your payout details.")
    : l("Enregistré.", "Saved."));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(!!pending);
  };
  return (
    <form onSubmit={submit} className="space-y-5">
      <Section title={l("Responsable", "Manager")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={l("Prénom", "First name")}><input className="input" value={f.firstName} onChange={set("firstName")} maxLength={80} /></Field>
          <Field label={l("Nom", "Last name")}><input className="input" value={f.lastName} onChange={set("lastName")} maxLength={80} /></Field>
          <Field label={l("Téléphone", "Phone")}><PhoneInput value={f.phone} onChange={(v) => setF((p) => ({ ...p, phone: v }))} country={f.countryCode || undefined} /></Field>
          <Field label={l("E-mail", "E-mail")}><input className="input" type="email" value={f.email} onChange={set("email")} maxLength={254} /></Field>
          <Field label={l("Pays", "Country")}>
            <select className="input" value={f.countryCode} onChange={set("countryCode")}>
              <option value="">—</option>
              {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
            </select>
          </Field>
          <Field label={l("Ville", "City")}><input className="input" value={f.city} onChange={set("city")} maxLength={120} /></Field>
        </div>
        <Field label={l("Adresse", "Address")}><input className="input" value={f.address} onChange={set("address")} maxLength={255} /></Field>
      </Section>
      <Section title={l("Entreprise et boutique", "Company and shop")}>
        <Field label={l("Type de vendeur", "Seller type")}>
          <select className="input" value={f.sellerType} onChange={set("sellerType")}>
            <option value="">—</option>
            {SELLER_TYPES.map((t) => <option key={t} value={t}>{SELLER_TYPE_LABELS[t][lang === "en" ? "en" : "fr"]}</option>)}
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={l("Nom de l'entreprise", "Company name")}><input className="input" value={f.companyName} onChange={set("companyName")} maxLength={160} /></Field>
          <Field label={l("Nom commercial de la boutique", "Shop trade name")}><input className="input" value={f.tradeName} onChange={set("tradeName")} maxLength={120} /></Field>
          <Field label={l("RCCM ou équivalent", "RCCM or equivalent")}><input className="input" value={f.rccm} onChange={set("rccm")} maxLength={80} /></Field>
          <Field label={l("Identifiant fiscal (si applicable)", "Tax ID (if applicable)")}><input className="input" value={f.taxId} onChange={set("taxId")} maxLength={80} /></Field>
        </div>
        <Field label={l("Adresse physique de la boutique", "Shop physical address")}><input className="input" value={f.shopAddress} onChange={set("shopAddress")} maxLength={255} /></Field>
        <Field label={l("Présentation de la boutique", "About the shop")}><textarea className="input min-h-24" value={f.description} onChange={set("description")} maxLength={2000} /></Field>
      </Section>
      <Section title={l("Paiement du vendeur", "Seller payout")}>
        <Field label={l("Recevoir mes paiements par", "Receive my payouts by")}>
          <select className="input" value={f.payoutMethod} onChange={(e) => { set("payoutMethod")(e); setPayout({}); }}>
            <option value="">—</option>
            <option value="mobile_money">Mobile Money</option>
            <option value="bank">{l("Virement bancaire", "Bank transfer")}</option>
          </select>
        </Field>
        {f.payoutMethod === "mobile_money" && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={l("Opérateur", "Operator")}><input className="input" value={payout.operator ?? ""} onChange={setP("operator")} placeholder="MTN, Orange…" maxLength={120} /></Field>
            <Field label={l("Numéro", "Number")}><input className="input" inputMode="tel" value={payout.number ?? ""} onChange={setP("number")} maxLength={120} /></Field>
            <Field label={l("Titulaire", "Holder")}><input className="input" value={payout.holder ?? ""} onChange={setP("holder")} maxLength={120} /></Field>
          </div>
        )}
        {f.payoutMethod === "bank" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={l("Banque", "Bank")}><input className="input" value={payout.bank ?? ""} onChange={setP("bank")} maxLength={120} /></Field>
            <Field label={l("Titulaire du compte", "Account holder")}><input className="input" value={payout.holder ?? ""} onChange={setP("holder")} maxLength={120} /></Field>
            <Field label={l("Numéro de compte", "Account number")}><input className="input" value={payout.account ?? ""} onChange={setP("account")} maxLength={120} /></Field>
            <Field label="IBAN / SWIFT"><input className="input" value={payout.iban ?? ""} onChange={setP("iban")} maxLength={120} /></Field>
          </div>
        )}
        {pending && <PayoutCodeBox pending={pending} code={code} setCode={setCode} busy={action.busy} onResend={() => { setCode(""); void save(false); }} />}
      </Section>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <button className="btn-outline w-full" disabled={action.busy || (!!pending && code.length !== 6)}>
        {pending ? l("Confirmer et enregistrer", "Confirm and save") : l("Enregistrer", "Save")}
      </button>
    </form>
  );
}

function Documents({ shop, documents, onChange }: { shop: StoreShop; documents: StoreDocument[]; onChange: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const upload = (kind: DocKind, file: File | undefined) => {
    if (!file) return;
    const form = new FormData();
    form.set("kind", kind);
    form.set("file", file);
    action.run(() => api.post("/me/store/documents", form).then(onChange));
  };
  return (
    <Section title={l("Documents", "Documents")}>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <ul className="divide-y divide-slate-100">
        {DOC_KINDS.map((kind) => {
          const mine = documents.filter((d) => d.kind === kind);
          const asked = shop.requestedDocuments.includes(kind);
          return (
            <li key={kind} className="py-3">
              <div className="flex items-center justify-between gap-3">
                <p className={`text-sm font-semibold ${asked ? "text-amber-800" : "text-ink"}`}>
                  {DOC_LABELS[kind][lang === "en" ? "en" : "fr"]}{REQUIRED_DOCS.includes(kind) && <span className="text-red-600"> *</span>}
                </p>
                <label className="btn-outline cursor-pointer px-3 py-1.5 text-sm">
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only">{l("Ajouter", "Add")}</span>
                  <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden" disabled={action.busy}
                    onChange={(e) => { upload(kind, e.target.files?.[0]); e.target.value = ""; }} />
                </label>
              </div>
              {mine.map((d) => (
                <div key={d.id} className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-ivory px-3 py-2 text-sm">
                  <a href={`/api/v1/me/store/documents/${d.id}/file`} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2 text-brand-700">
                    <FileText className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{d.fileName}</span>
                  </a>
                  <span className="flex items-center gap-2">
                    {d.status === "rejected" && <span className="text-xs font-semibold text-red-700">{l("Refusé", "Rejected")}</span>}
                    {d.status === "approved" && <span className="text-xs font-semibold text-emerald-700">{l("Validé", "Approved")}</span>}
                    {d.status !== "approved" && (
                      <button type="button" className="rounded p-1 text-slate-500 hover:text-red-700" aria-label={l("Supprimer", "Delete")}
                        onClick={() => action.run(() => api.del(`/me/store/documents/${d.id}`).then(onChange))}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Summary({ shop, documents }: { shop: StoreShop; documents: StoreDocument[] }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const rows: [string, string | null][] = [
    [l("Responsable", "Manager"), [shop.firstName, shop.lastName].filter(Boolean).join(" ")],
    [l("Entreprise", "Company"), shop.companyName],
    [l("Type", "Type"), shop.sellerType ? SELLER_TYPE_LABELS[shop.sellerType][lang === "en" ? "en" : "fr"] : null],
    ["RCCM", shop.rccm],
    [l("Adresse de la boutique", "Shop address"), [shop.shopAddress, shop.city, shop.countryName].filter(Boolean).join(", ")],
    [l("Dossier envoyé", "File sent"), shop.submittedAt ? formatDate(shop.submittedAt, lang) : null],
    [l("Documents", "Documents"), String(documents.length)],
  ];
  return (
    <Section title={l("Mon dossier", "My file")}>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-semibold text-ink">{v}</dd></div>
        ))}
      </dl>
    </Section>
  );
}

function ContractToSign({ contract, shop, onSigned }: { contract: StoreContract; shop: StoreShop; onSigned: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [name, setName] = useState("");
  const [accept, setAccept] = useState(false);
  const expected = [shop.firstName, shop.lastName].filter(Boolean).join(" ");
  return (
    <Section title={l("Contrat à signer", "Contract to sign")}>
      <p className="text-sm text-slate-600">{contract.title} · v{contract.version} · {percent(contract.commissionBp)} %</p>
      <pre className="max-h-[28rem] overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-4 font-sans text-sm text-slate-800">{contract.body}</pre>
      <label className="flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" className="mt-1" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
        {l("J'ai lu le contrat et j'accepte ses conditions.", "I have read the contract and accept its terms.")}
      </label>
      <Field label={l(`Signature : écrivez « ${expected} »`, `Signature: type "${expected}"`)}>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={160} autoComplete="name" />
      </Field>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <button className="btn-primary w-full" disabled={action.busy || !accept || name.trim().length < 3}
        onClick={() => action.run(() => api.post("/me/store/contract/sign", { contractId: contract.id, signerName: name.trim(), accept: true }).then(onSigned))}>
        <FileSignature className="h-4 w-4" aria-hidden="true" />{l("Signer le contrat", "Sign the contract")}
      </button>
    </Section>
  );
}
