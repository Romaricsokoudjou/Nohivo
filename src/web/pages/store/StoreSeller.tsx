import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { CheckCircle2, FileSignature, Package } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { formatDate, formatDateTime } from "../../lib/jobs";
import { SellerDashboard } from "./StoreSellerOrders";
import {
  DOC_LABELS, SELLER_TYPE_LABELS, STATUS_LABELS, STATUS_TONE, percent, useStoreAction,
  type ShopStatus, type StoreContract, type StoreDocument, type StoreEvent, type StoreShop,
} from "../../lib/store";

interface MineResponse {
  shop: StoreShop | null;
  documents?: StoreDocument[];
  contracts?: StoreContract[];
  events?: StoreEvent[];
  missing?: string[];
}

/** Shops started with the former, longer file: they open in one step like a new shop. */
const QUICK_OPEN: ShopStatus[] = ["draft", "submitted", "pending_review", "incomplete", "under_review", "accepted", "contract_pending", "contract_signed"];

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

  // Opening a shop is as simple as creating an account: a name, a city and the contract, accepted by the seller.
  if (!data.shop || QUICK_OPEN.includes(data.shop.status)) return <QuickOpen shop={data.shop} />;

  const shop = data.shop;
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

      <Summary shop={shop} documents={data.documents ?? []} />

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
    [l("Documents", "Documents"), documents.length ? String(documents.length) : null],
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

/** One-step opening of a NOHIVO STORE shop: shop name, city, short description and the seller's acceptance of the contract. */
function QuickOpen({ shop }: { shop: StoreShop | null }) {
  const { user } = useAuth();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [tradeName, setTradeName] = useState(shop?.tradeName ?? "");
  const [city, setCity] = useState(shop?.city ?? "");
  const [description, setDescription] = useState(shop?.description ?? "");
  const [accept, setAccept] = useState(false);
  const [terms, setTerms] = useState<{ title: string; body: string } | null>(null);
  const readTerms = () => api.get<{ title: string; body: string }>(`/me/store/terms?nom=${encodeURIComponent(tradeName)}&ville=${encodeURIComponent(city)}`).then(setTerms).catch(() => setTerms(null));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    action.run(() => api.post("/me/store/open", { tradeName, city, description, accept: true }).then(() => window.location.assign("/store")));
  };
  return (
    <form onSubmit={submit} className="card mx-auto max-w-lg space-y-4 p-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">{l("Ouvrir ma boutique", "Open my shop")}</h1>
        <p className="mt-1 text-sm text-slate-600">{[user?.firstName, user?.lastName].filter(Boolean).join(" ")}</p>
      </div>
      <ul className="space-y-2 text-sm text-slate-700">
        <li className="flex gap-2"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />{l("Appareils neufs uniquement, garantie de 12 mois minimum", "New devices only, 12-month warranty minimum")}</li>
        <li className="flex gap-2"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />{l("Aucun abonnement, une commission sur chaque vente", "No subscription, a commission on each sale")}</li>
        <li className="flex gap-2"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />{l("Chaque produit est vérifié par NOHIVO avant d'être en vente", "Each product is checked by NOHIVO before it goes on sale")}</li>
      </ul>
      <Field label={l("Nom de la boutique", "Shop name")}>
        <input className="input" value={tradeName} onChange={(e) => setTradeName(e.target.value)} required minLength={2} maxLength={120} />
      </Field>
      <Field label={l("Ville", "City")}>
        <input className="input" value={city} onChange={(e) => setCity(e.target.value)} required minLength={2} maxLength={120} />
      </Field>
      <Field label={l("Présentation (facultatif)", "Description (optional)")}>
        <textarea className="input min-h-20" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
      </Field>
      <div className="space-y-2">
        <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700" onClick={readTerms}>
          <FileSignature className="h-4 w-4" aria-hidden="true" />{l("Lire le contrat vendeur", "Read the seller contract")}
        </button>
        {terms && <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-ivory p-3 font-sans text-xs text-slate-700">{terms.body}</pre>}
        <label className="flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" className="mt-1" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
          {l("J'accepte le contrat vendeur NOHIVO STORE", "I accept the NOHIVO STORE seller contract")}
        </label>
      </div>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <button className="btn-primary w-full" disabled={action.busy || !accept || tradeName.trim().length < 2 || city.trim().length < 2}>
        {l("Ouvrir ma boutique", "Open my shop")}
      </button>
    </form>
  );
}
