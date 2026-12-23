import { useCallback, useState } from "react";
import { api, ApiRequestError } from "./api";
import { useI18n } from "./i18n";
import { planErrors } from "./storeInstallments";

/** NOHIVO STORE: shared types and labels of the seller space and of the administration. */

export type ShopStatus =
  | "draft" | "submitted" | "pending_review" | "incomplete" | "under_review" | "accepted" | "refused"
  | "suspended" | "contract_pending" | "contract_signed" | "active";

export type SellerType = "physical_shop" | "authorized_distributor" | "importer" | "wholesaler" | "company";
export type DocKind = "identity" | "rccm" | "tax" | "activity_proof" | "shop_photo" | "provenance" | "other";

export const SELLER_TYPES: SellerType[] = ["physical_shop", "authorized_distributor", "importer", "wholesaler", "company"];
export const DOC_KINDS: DocKind[] = ["identity", "rccm", "activity_proof", "shop_photo", "provenance", "tax", "other"];
export const REQUIRED_DOCS: DocKind[] = ["identity", "rccm", "activity_proof", "shop_photo", "provenance"];

type T = { fr: string; en: string };

export const STATUS_LABELS: Record<ShopStatus, T> = {
  draft: { fr: "Brouillon", en: "Draft" },
  submitted: { fr: "Dossier soumis", en: "File submitted" },
  pending_review: { fr: "En attente de vérification", en: "Awaiting review" },
  incomplete: { fr: "Documents incomplets", en: "Documents missing" },
  under_review: { fr: "Vérification en cours", en: "Under review" },
  accepted: { fr: "Accepté", en: "Accepted" },
  refused: { fr: "Refusé", en: "Refused" },
  suspended: { fr: "Suspendu", en: "Suspended" },
  contract_pending: { fr: "Contrat à signer", en: "Contract to sign" },
  contract_signed: { fr: "Contrat signé", en: "Contract signed" },
  active: { fr: "Boutique activée", en: "Shop activated" },
};

export const STATUS_TONE: Record<ShopStatus, string> = {
  draft: "bg-slate-100 text-slate-700",
  submitted: "bg-sky-100 text-sky-800",
  pending_review: "bg-sky-100 text-sky-800",
  incomplete: "bg-amber-100 text-amber-900",
  under_review: "bg-sky-100 text-sky-800",
  accepted: "bg-emerald-100 text-emerald-800",
  refused: "bg-red-100 text-red-800",
  suspended: "bg-red-100 text-red-800",
  contract_pending: "bg-amber-100 text-amber-900",
  contract_signed: "bg-emerald-100 text-emerald-800",
  active: "bg-emerald-600 text-white",
};

export const SELLER_TYPE_LABELS: Record<SellerType, T> = {
  physical_shop: { fr: "Boutique physique", en: "Physical shop" },
  authorized_distributor: { fr: "Distributeur agréé", en: "Authorized distributor" },
  importer: { fr: "Importateur", en: "Importer" },
  wholesaler: { fr: "Grossiste", en: "Wholesaler" },
  company: { fr: "Entreprise de vente électronique", en: "Electronics retail company" },
};

export const DOC_LABELS: Record<DocKind, T> = {
  identity: { fr: "Pièce d'identité du responsable", en: "Manager's ID document" },
  rccm: { fr: "RCCM ou registre du commerce", en: "Trade register (RCCM or equivalent)" },
  tax: { fr: "Identifiant fiscal", en: "Tax identification" },
  activity_proof: { fr: "Justificatif d'activité", en: "Proof of business activity" },
  shop_photo: { fr: "Photos de la boutique", en: "Shop photos" },
  provenance: { fr: "Provenance des marchandises", en: "Proof of goods origin" },
  other: { fr: "Autre document", en: "Other document" },
};

export const FIELD_LABELS: Record<string, T> = {
  sellerType: { fr: "Type de vendeur", en: "Seller type" },
  firstName: { fr: "Prénom du responsable", en: "Manager's first name" },
  lastName: { fr: "Nom du responsable", en: "Manager's last name" },
  phone: { fr: "Téléphone", en: "Phone" },
  email: { fr: "E-mail", en: "E-mail" },
  countryCode: { fr: "Pays", en: "Country" },
  city: { fr: "Ville", en: "City" },
  address: { fr: "Adresse du responsable", en: "Manager's address" },
  companyName: { fr: "Nom de l'entreprise", en: "Company name" },
  tradeName: { fr: "Nom commercial de la boutique", en: "Shop trade name" },
  rccm: { fr: "Numéro RCCM ou équivalent", en: "RCCM or equivalent number" },
  shopAddress: { fr: "Adresse de la boutique", en: "Shop address" },
  payoutMethod: { fr: "Mode de paiement du vendeur", en: "Payout method" },
  payoutDetails: { fr: "Coordonnées de paiement", en: "Payout details" },
  sectors: { fr: "Catégories de produits", en: "Product categories" },
  restaurantName: { fr: "Nom du restaurant", en: "Restaurant name" },
  brands: { fr: "Vos marques (motos électriques)", en: "Your brands (electric motorbikes)" },
};

export function missingLabel(key: string, lang: string) {
  const en = lang === "en";
  if (key.startsWith("doc:")) {
    const d = DOC_LABELS[key.slice(4) as DocKind];
    return d ? (en ? d.en : d.fr) : key;
  }
  const f = FIELD_LABELS[key];
  return f ? (en ? f.en : f.fr) : key;
}

export const percent = (bp: number) => {
  const v = bp / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, "");
};

export interface StoreShop {
  id: string;
  code: string;
  ownerId: string;
  status: ShopStatus;
  sellerType: SellerType | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
  address: string | null;
  companyName: string | null;
  tradeName: string | null;
  slug: string | null;
  rccm: string | null;
  taxId: string | null;
  shopAddress: string | null;
  description: string | null;
  payoutMethod: "mobile_money" | "bank" | null;
  payoutDetails: Record<string, string>;
  commissionBp: number;
  reviewNote: string | null;
  requestedDocuments: DocKind[];
  submittedAt: string | null;
  reviewedAt: string | null;
  activatedAt: string | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  sectors: string[];
  restaurantName: string | null;
  restaurantProId: string | null;
  brands: { id: string; sector: string; name: string }[];
  brandsNeeded: string[];
  createdAt: string;
}

export interface StoreDocument {
  id: string;
  kind: DocKind;
  fileName: string;
  contentType: string;
  size: number;
  status: "pending" | "approved" | "rejected";
  reviewNote: string | null;
  createdAt: string;
}

export interface StoreContract {
  id: string;
  status: "sent" | "signed" | "void";
  body: string;
  sha256: string;
  commissionBp: number;
  sentAt: string;
  signedAt: string | null;
  signerName: string | null;
  version: number;
  title: string;
}

export interface StoreEvent {
  id: string;
  fromStatus: ShopStatus | null;
  toStatus: ShopStatus;
  note: string | null;
  createdAt: string;
  actorName: string;
}

const ERRORS: Record<string, T> = {
  // NOHIVO LINGERIE: the corbeille and the rule « aucun article pour enfants ».
  basket_lingerie_only: { fr: "La corbeille sert aux articles de la Lingerie.", en: "The basket is for Lingerie articles." },
  basket_currency_mixed: { fr: "Votre corbeille contient déjà des articles dans une autre monnaie.", en: "Your basket already holds articles in another currency." },
  basket_empty: { fr: "Votre corbeille est vide.", en: "Your basket is empty." },
  basket_delivery_not_due: { fr: "Aucun frais de livraison à payer pour l'instant.", en: "No delivery fee to pay for now." },
  basket_nothing_to_deliver: { fr: "Plus aucun article de cette corbeille n'est à livrer.", en: "No article of this basket is left to deliver." },
  basket_delivery_settled: { fr: "Les frais de livraison de cette corbeille sont déjà réglés.", en: "This basket's delivery fee is already settled." },
  basket_delivery_fee_pending: { fr: "Frais de livraison pas encore réglés avec le client.", en: "Delivery fee not settled with the client yet." },
  lingerie_no_minors: { fr: "NOHIVO LINGERIE n'accepte aucun article ni catégorie pour enfants.", en: "NOHIVO LINGERIE accepts no article or category for children." },
  lingerie_adult_required: { fr: "Confirmez d'abord avoir 18 ans ou plus.", en: "First confirm you are 18 or over." },
  lingerie_closed_here: { fr: "Cet article n'est pas vendu dans votre pays.", en: "This article is not sold in your country." },
  lingerie_authorization_missing: { fr: "Le numéro d'autorisation est obligatoire pour les cafés et bonbons.", en: "The authorization number is required for coffees and sweets." },
  ...planErrors,
  store_request_taken: { fr: "Un autre fournisseur a déjà confirmé cette commande.", en: "Another supplier already confirmed this order." },
  store_supplier_not_found: { fr: "Inscrivez-vous d'abord comme fournisseur.", en: "Sign up as a supplier first." },
  store_supplier_not_active: { fr: "Votre compte fournisseur est suspendu.", en: "Your supplier account is suspended." },
  store_supplier_missing: { fr: "Aucun fournisseur n'a encore mis ce produit à disposition.", en: "No supplier has made this product available yet." },
  store_last_variant: { fr: "Il reste une seule version : supprimez plutôt le produit.", en: "Only one version is left: delete the product instead." },
  store_supplier_not_offering: { fr: "Ce fournisseur n'a pas coché ce produit.", en: "This supplier did not tick this product." },
  store_claim_open: { fr: "Une demande SAV est ouverte sur cette commande : le paiement du vendeur attend sa décision.", en: "An after-sales request is open on this order: the seller's payout waits for its decision." },
  store_claim_already_open: { fr: "Une demande est déjà ouverte pour cette commande.", en: "A request is already open for this order." },
  store_claim_closed: { fr: "Cette demande est terminée.", en: "This request is closed." },
  store_claim_not_allowed: { fr: "Cette demande n'est pas possible à cette étape de la commande.", en: "This request is not possible at this stage of the order." },
  store_return_period_over: { fr: "Le délai de retour est passé.", en: "The return period is over." },
  store_warranty_over: { fr: "La garantie n'est plus valable.", en: "The warranty is no longer valid." },
  store_refund_after_payout: { fr: "Le vendeur a déjà été payé : pas de remboursement automatique.", en: "The seller was already paid: no automatic refund." },
  store_refund_too_high: { fr: "Le remboursement dépasse le montant payé.", en: "The refund is more than the amount paid." },
  store_review_exists: { fr: "Vous avez déjà donné votre avis.", en: "You already reviewed this order." },
  store_review_not_allowed: { fr: "Vous pourrez donner votre avis après la réception.", en: "You can review after reception." },
  store_promotion_dates_invalid: { fr: "Vérifiez les dates de la promotion.", en: "Check the promotion dates." },
  store_own_product: { fr: "Vous ne pouvez pas acheter un produit de votre propre boutique.", en: "You can't buy a product from your own shop." },
  store_delivery_unavailable: { fr: "La livraison n'est pas encore ouverte dans cette ville.", en: "Delivery is not open in this city yet." },
  store_out_of_stock: { fr: "Il n'en reste plus assez en stock.", en: "Not enough left in stock." },
  insufficient_funds: { fr: "Solde du portefeuille insuffisant. Rechargez-le puis réessayez.", en: "Not enough in your wallet. Top it up and try again." },
  store_order_cannot_cancel: { fr: "La commande ne peut plus être annulée à cette étape.", en: "The order can no longer be cancelled at this stage." },
  store_serials_required: { fr: "Choisissez le numéro IMEI ou de série de chaque appareil remis.", en: "Pick the IMEI or serial number of each device handed over." },
  store_serials_unavailable: { fr: "Un des numéros choisis n'est plus disponible.", en: "One of the chosen numbers is no longer available." },
  store_seller_invoice_required: { fr: "Ajoutez votre facture.", en: "Add your invoice." },
  store_handover_code_invalid: { fr: "Code de remise incorrect.", en: "Wrong handover code." },
  store_payout_not_due: { fr: "Le délai de retour n'est pas encore passé.", en: "The return period is not over yet." },
  store_invoice_not_ready: { fr: "La facture n'est pas encore prête.", en: "The invoice is not ready yet." },
  store_shop_locked: { fr: "Le dossier ne peut plus être modifié à cette étape.", en: "The file can no longer be changed at this stage." },
  store_file_incomplete: { fr: "Le dossier n'est pas complet.", en: "The file is not complete." },
  store_signer_name_mismatch: { fr: "Écrivez exactement le prénom et le nom du responsable du dossier.", en: "Type exactly the first and last name of the file's manager." },
  store_contract_not_pending: { fr: "Ce contrat n'attend plus de signature.", en: "This contract no longer awaits a signature." },
  store_status_conflict: { fr: "Cette action n'est pas possible au statut actuel.", en: "This action is not possible at the current status." },
  store_note_required: { fr: "Écrivez la raison.", en: "Write the reason." },
  store_commission_invalid: { fr: "Taux de commission invalide.", en: "Invalid commission rate." },
  file_type_not_allowed: { fr: "Format accepté : PDF, JPG, PNG ou WEBP.", en: "Accepted formats: PDF, JPG, PNG or WEBP." },
  file_too_large: { fr: "Fichier trop lourd (10 Mo au plus).", en: "File too large (10 MB at most)." },
  too_many_documents: { fr: "Nombre maximal de documents atteint.", en: "Maximum number of documents reached." },
  forbidden: { fr: "Votre rôle ne permet pas cette action.", en: "Your role does not allow this action." },
  store_shop_not_ready: { fr: "Votre boutique doit d'abord être acceptée.", en: "Your shop must be accepted first." },
  store_shop_not_active: { fr: "La boutique doit être activée pour envoyer des produits au contrôle.", en: "The shop must be activated to send products for checking." },
  store_product_locked: { fr: "Ce produit ne peut pas être modifié à cette étape.", en: "This product cannot be changed at this stage." },
  store_product_incomplete: { fr: "La fiche produit n'est pas complète.", en: "The product sheet is not complete." },
  store_category_invalid: { fr: "Catégorie invalide.", en: "Invalid category." },
  store_sector_invalid: { fr: "Catégorie invalide.", en: "Invalid category." },
  store_restaurant_invalid: { fr: "Ce restaurant n'est plus disponible. Choisissez-en un autre ou ajoutez son nom.", en: "This restaurant is no longer available. Pick another one or add its name." },
  store_brands_required: { fr: "Ajoutez au moins une marque pour les motos électriques.", en: "Add at least one brand for electric motorbikes." },
  store_too_many_brands: { fr: "Nombre maximal de marques atteint.", en: "Maximum number of brands reached." },
  store_brand_not_found: { fr: "Marque introuvable.", en: "Brand not found." },
  store_restaurant_name_required: { fr: "Choisissez votre restaurant ou ajoutez son nom.", en: "Pick your restaurant or add its name." },
  store_brand_invalid: { fr: "Marque invalide.", en: "Invalid brand." },
  store_brand_exists: { fr: "Cette marque existe déjà.", en: "This brand already exists." },
  store_delivery_invalid: { fr: "Le délai de livraison maximum doit être au moins égal au minimum.", en: "The maximum delivery time must be at least the minimum." },
  store_spec_invalid: { fr: "Une caractéristique technique est invalide.", en: "A technical specification is invalid." },
  store_stock_below_reserved: { fr: "Le stock ne peut pas descendre sous les unités réservées par des commandes.", en: "Stock cannot go below the units reserved by orders." },
  store_quantity_invalid: { fr: "Quantité invalide.", en: "Invalid quantity." },
  store_imei_invalid: { fr: "IMEI invalide (15 chiffres).", en: "Invalid IMEI (15 digits)." },
  store_serial_taken: { fr: "Ce numéro est déjà déclaré sur NOHIVO STORE.", en: "This number is already declared on NOHIVO STORE." },
  too_many_photos: { fr: "Nombre maximal de photos atteint.", en: "Maximum number of photos reached." },
  image_type_not_allowed: { fr: "Format accepté : JPG, PNG ou WEBP.", en: "Accepted formats: JPG, PNG or WEBP." },
};

/** Runs an action and keeps a message, with the STORE error texts first. */
export function useStoreAction() {
  const { lang, errorText } = useI18n();
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<unknown>, success?: string | ((result: unknown) => string | undefined)) => {
    setMsg(null);
    setBusy(true);
    try {
      const result = await fn();
      const text = typeof success === "function" ? success(result) : success;
      if (text) setMsg({ kind: "success", text });
      return true;
    } catch (e) {
      const err = e as ApiRequestError;
      const own = ERRORS[err.code];
      const text = own ? (lang === "en" ? own.en : own.fr) : err.issues?.length ? errorText("validation_failed") : errorText(err.code);
      const missing = (err.data?.missing as string[] | undefined) ?? [];
      const values = (err.data?.values as string[] | undefined) ?? [];
      setMsg({ kind: "error", text: missing.length ? `${text} ${missing.map((m) => missingLabel(m, lang)).join(", ")}.` : values.length ? `${text} ${values.join(", ")}` : text });
      return false;
    } finally {
      setBusy(false);
    }
  }, [lang, errorText]);
  return { msg, setMsg, busy, run };
}

export interface StoreSector { code: string; nameFr: string; nameEn: string; adult: boolean; restaurant: boolean; needsBrands: boolean }

let sectorsCache: Promise<StoreSector[]> | null = null;
/** The categories a STORE supplier can work in (the adult one is not offered to minors). */
export function loadStoreSectors(): Promise<StoreSector[]> {
  sectorsCache ??= api.get<{ sectors: StoreSector[] }>("/me/store/sectors").then((r) => r.sectors).catch((e) => {
    sectorsCache = null;
    throw e;
  });
  return sectorsCache;
}
