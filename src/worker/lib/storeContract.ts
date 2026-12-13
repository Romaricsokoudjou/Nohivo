/**
 * Commercial contract of NOHIVO STORE.
 *
 * The administration keeps versions of the template in store_contract_versions. When a contract is sent to a shop,
 * the template is filled with the shop's identity and its commission, and that full text is frozen in store_contracts
 * with its SHA-256 fingerprint: later edits of the template never change a contract that was already sent or signed.
 *
 * This first version is a working draft. It must be reviewed by a lawyer before the first real signature.
 */

export const DEFAULT_CONTRACT_TITLE = "Contrat commercial vendeur NOHIVO STORE";

export const DEFAULT_CONTRACT_BODY = `CONTRAT COMMERCIAL VENDEUR – NOHIVO STORE

Entre les soussignés :

NOHIVO, exploitant de la plateforme NOHIVO et de la place de marché NOHIVO STORE (nohivo.space), ci-après « NOHIVO » ;

Et {{seller_company}}, nom commercial « {{seller_trade_name}} », {{seller_type}}, immatriculé sous le numéro {{seller_rccm}}{{seller_tax_id}}, dont l'établissement est situé {{seller_shop_address}}, {{seller_city}}, {{seller_country}}, représenté par {{seller_representative}}, ci-après « le Vendeur ». Boutique NOHIVO STORE n° {{shop_code}}.

Article 1 – Objet
Le présent contrat fixe les conditions dans lesquelles le Vendeur propose et vend ses produits aux clients de NOHIVO STORE, place de marché contrôlée de l'écosystème NOHIVO.

Article 2 – Conditions d'utilisation de la place de marché
Le Vendeur utilise son compte NOHIVO pour accéder à son espace vendeur. Il s'engage à fournir des informations exactes et à jour, à respecter les règles de publication de NOHIVO et à ne pas contourner la plateforme pour conclure une vente avec un client rencontré sur NOHIVO STORE. NOHIVO peut contrôler, masquer ou suspendre toute fiche produit.

Article 3 – Commission
Pour chaque vente réalisée sur NOHIVO STORE, NOHIVO perçoit une commission de {{commission_percent}} % du prix de vente éligible. Le Vendeur reçoit {{seller_percent}} % de ce prix. La livraison au client est prise en charge par NOHIVO : elle n'est facturée ni au client ni au Vendeur. La commission est calculée automatiquement à chaque transaction. Tout changement du taux est notifié au Vendeur et formalisé par un nouveau contrat ou un avenant.

Article 4 – Absence d'abonnement
Aucun abonnement mensuel ni frais d'inscription mensuel n'est demandé au Vendeur.

Article 5 – Produits neufs uniquement
Le Vendeur ne propose que des produits neufs, authentiques et de provenance vérifiable. Sont strictement interdits : les appareils d'occasion, reconditionnés ou remis à neuf, les produits contrefaits, volés ou sans provenance vérifiable.

Article 6 – Garantie minimale de 12 mois
Chaque appareil vendu bénéficie d'une garantie constructeur ou commerciale d'au moins douze (12) mois. Le Vendeur indique pour chaque produit la durée, le type et le fournisseur de la garantie, les conditions de prise en charge et les exclusions éventuelles.

Article 7 – Authenticité et provenance
Le Vendeur est responsable de l'authenticité des produits qu'il vend. Il fournit à NOHIVO, sur simple demande, les justificatifs d'achat, d'authenticité et de provenance. NOHIVO peut suspendre immédiatement un produit suspect.

Article 8 – Conditions de vente et facturation
Le Vendeur confirme la disponibilité de chaque commande, prépare le produit et transmet à NOHIVO sa facture correspondant à la transaction. NOHIVO établit la facture destinée au client selon le modèle commercial et fiscal applicable, sans que cela fasse de NOHIVO le propriétaire du produit, sauf mention contraire.

Article 9 – Livraison
NOHIVO coordonne et prend en charge l'acheminement des commandes jusqu'au client, par ses services logistiques ou par un transporteur agréé, sans frais pour le Vendeur. Le Vendeur suit l'état de la livraison sans pouvoir modifier les informations de réception du client.

Article 10 – Retours et remboursements
Les retours, remplacements et remboursements suivent la politique de retour affichée sur la fiche produit et les règles de NOHIVO STORE. Lorsqu'un remboursement est validé, le montant reversé au Vendeur et la commission correspondante sont annulés ou corrigés.

Article 11 – Litiges
En cas de réclamation d'un client, NOHIVO instruit le dossier, peut demander une expertise et propose une solution. Le Vendeur coopère de bonne foi et répond dans les délais demandés.

Article 12 – Délais de paiement
Le montant dû au Vendeur est versé sur son portefeuille NOHIVO après la confirmation de réception par le client et l'expiration éventuelle du délai de retour, selon les règles affichées dans son espace vendeur. Le Vendeur peut ensuite le retirer vers son compte Mobile Money ou bancaire.

Article 13 – Suspension et résiliation
NOHIVO peut suspendre la boutique en cas de manquement, notamment la vente d'un produit interdit, des réclamations répétées ou des informations fausses. Chaque partie peut résilier le contrat par notification écrite. Les commandes en cours restent exécutées.

Article 14 – Données personnelles
Le Vendeur n'utilise les données des clients que pour exécuter leurs commandes. Il ne peut ni les conserver à d'autres fins ni les transmettre à des tiers.

Article 15 – Droit applicable
Le présent contrat est régi par le droit applicable au pays d'établissement de NOHIVO. Les parties recherchent d'abord une solution amiable.

Fait électroniquement le jour de la signature par le Vendeur.
Version {{contract_version}}.`;

export interface ContractShop {
  code: string;
  companyName: string | null;
  tradeName: string | null;
  sellerType: string | null;
  rccm: string | null;
  taxId: string | null;
  shopAddress: string | null;
  city: string | null;
  countryName: string | null;
  firstName: string | null;
  lastName: string | null;
  commissionBp: number;
}

const SELLER_TYPES_FR: Record<string, string> = {
  physical_shop: "boutique physique",
  authorized_distributor: "distributeur agréé",
  importer: "importateur",
  wholesaler: "grossiste",
  company: "entreprise de vente électronique",
};

/** Percent with up to two decimals, French style: 1500 -> "15", 1250 -> "12,5". */
export function percentText(bp: number) {
  const v = bp / 100;
  return (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, "")).replace(".", ",");
}

/** The registration phrase of the template, left out when the seller gave no registration number (none is asked). */
const REGISTRATION_PHRASE = ", immatriculé sous le numéro {{seller_rccm}}{{seller_tax_id}}";

export function renderContract(template: string, shop: ContractShop, version: number) {
  if (!shop.rccm) template = template.split(REGISTRATION_PHRASE).join(shop.taxId ? ", identifiant fiscal {{seller_tax_id_value}}" : "");
  // Address, city and country joined without empty parts; the whole phrase goes when none is known.
  template = template.split("{{seller_shop_address}}, {{seller_city}}, {{seller_country}}").join("{{seller_location}}");
  const location = [shop.shopAddress, shop.city, shop.countryName].filter(Boolean).join(", ");
  if (!location) template = template.split(", dont l'établissement est situé {{seller_location}}").join("");
  const values: Record<string, string> = {
    seller_company: shop.companyName || shop.tradeName || "",
    seller_trade_name: shop.tradeName || shop.companyName || "",
    seller_type: SELLER_TYPES_FR[shop.sellerType ?? ""] ?? "vendeur",
    seller_rccm: shop.rccm || "(non communiqué)",
    seller_tax_id: shop.taxId ? `, identifiant fiscal ${shop.taxId}` : "",
    seller_tax_id_value: shop.taxId || "",
    seller_shop_address: shop.shopAddress || "",
    seller_location: location,
    seller_city: shop.city || "",
    seller_country: shop.countryName || "",
    seller_representative: [shop.firstName, shop.lastName].filter(Boolean).join(" "),
    shop_code: shop.code,
    commission_percent: percentText(shop.commissionBp),
    seller_percent: percentText(10000 - shop.commissionBp),
    contract_version: String(version),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in values ? values[k] : m));
}
