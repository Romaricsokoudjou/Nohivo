/** Categories and motifs of the NOHIVO RIDE report form, as the client sees them. Keys are stored with the report. */
export interface ReportCategory { key: string; fr: string; en: string; motifs: { key: string; fr: string; en: string }[] }

export const REPORT_CATEGORIES: ReportCategory[] = [
  { key: "behaviour", fr: "Comportement du chauffeur", en: "Driver's behaviour", motifs: [
    { key: "impoli_ou_irrespectueux", fr: "Impoli ou irrespectueux", en: "Rude or disrespectful" },
    { key: "insultes_ou_propos_deplaces", fr: "Insultes ou propos déplacés", en: "Insults or inappropriate remarks" },
    { key: "comportement_agressif", fr: "Comportement agressif", en: "Aggressive behaviour" },
    { key: "menaces_ou_intimidation", fr: "Menaces ou intimidation", en: "Threats or intimidation" },
    { key: "harcelement", fr: "Harcèlement", en: "Harassment" },
    { key: "harcelement_sexuel", fr: "Harcèlement sexuel", en: "Sexual harassment" },
    { key: "discrimination", fr: "Discrimination", en: "Discrimination" },
    { key: "sollicitation_personnelle_non_desiree", fr: "Sollicitation personnelle non désirée", en: "Unwanted personal advances" },
    { key: "demande_d_argent_supplementaire", fr: "Demande d'argent supplémentaire", en: "Asked for extra money" },
    { key: "refus_de_respecter_mes_instructions", fr: "Refus de respecter mes instructions", en: "Refused to follow my instructions" },
    { key: "autre_comportement_inapproprie", fr: "Autre comportement inapproprié", en: "Other inappropriate behaviour" },
  ] },
  { key: "vehicle", fr: "État et propreté du véhicule", en: "Vehicle condition and cleanliness", motifs: [
    { key: "vehicule_sale", fr: "Véhicule sale", en: "Dirty vehicle" },
    { key: "mauvaise_odeur", fr: "Mauvaise odeur", en: "Bad smell" },
    { key: "sieges_sales_ou_dechires", fr: "Sièges sales ou déchirés", en: "Dirty or torn seats" },
    { key: "interieur_mal_entretenu", fr: "Intérieur mal entretenu", en: "Poorly kept interior" },
    { key: "climatisation_non_fonctionnelle", fr: "Climatisation non fonctionnelle", en: "Air conditioning not working" },
    { key: "vitres_endommagees", fr: "Vitres endommagées", en: "Damaged windows" },
    { key: "portes_defectueuses", fr: "Portes défectueuses", en: "Faulty doors" },
    { key: "ceintures_de_securite_defectueuses", fr: "Ceintures de sécurité défectueuses", en: "Faulty seat belts" },
    { key: "pneus_en_mauvais_etat", fr: "Pneus en mauvais état", en: "Tyres in poor condition" },
    { key: "vehicule_presentant_un_probleme_mecanique", fr: "Véhicule présentant un problème mécanique", en: "Vehicle with a mechanical problem" },
    { key: "vehicule_different_de_celui_affiche", fr: "Véhicule différent de celui affiché", en: "Different vehicle from the one shown" },
    { key: "plaque_d_immatriculation_differente", fr: "Plaque d'immatriculation différente", en: "Different number plate" },
    { key: "vehicule_surcharge", fr: "Véhicule surchargé", en: "Overloaded vehicle" },
    { key: "autre_probleme_concernant_le_vehicule", fr: "Autre problème concernant le véhicule", en: "Other vehicle problem" },
  ] },
  { key: "driving", fr: "Conduite dangereuse", en: "Dangerous driving", motifs: [
    { key: "exces_de_vitesse", fr: "Excès de vitesse", en: "Speeding" },
    { key: "conduite_imprudente", fr: "Conduite imprudente", en: "Reckless driving" },
    { key: "utilisation_du_telephone_au_volant", fr: "Utilisation du téléphone au volant", en: "Using the phone while driving" },
    { key: "non_respect_du_code_de_la_route", fr: "Non-respect du Code de la route", en: "Not following the highway code" },
    { key: "freinages_brusques", fr: "Freinages brusques", en: "Sudden braking" },
    { key: "depassements_dangereux", fr: "Dépassements dangereux", en: "Dangerous overtaking" },
    { key: "conduite_sous_influence_suspectee", fr: "Conduite sous influence suspectée", en: "Suspected driving under the influence" },
    { key: "refus_de_porter_la_ceinture", fr: "Refus de porter la ceinture", en: "Refused to wear a seat belt" },
    { key: "itineraire_dangereux", fr: "Itinéraire dangereux", en: "Dangerous route" },
    { key: "conduite_agressive", fr: "Conduite agressive", en: "Aggressive driving" },
    { key: "transport_de_personnes_non_autorisees", fr: "Transport de personnes non autorisées", en: "Carrying unauthorised people" },
    { key: "autre_probleme_de_conduite", fr: "Autre problème de conduite", en: "Other driving problem" },
  ] },
  { key: "pickup", fr: "Problème de prise en charge", en: "Pick-up problem", motifs: [
    { key: "chauffeur_ne_s_est_pas_presente", fr: "Chauffeur ne s'est pas présenté", en: "Driver did not show up" },
    { key: "chauffeur_arrive_en_retard", fr: "Chauffeur arrivé en retard", en: "Driver arrived late" },
    { key: "chauffeur_introuvable", fr: "Chauffeur introuvable", en: "Could not find the driver" },
    { key: "chauffeur_au_mauvais_endroit", fr: "Chauffeur au mauvais endroit", en: "Driver at the wrong place" },
    { key: "chauffeur_refuse_de_me_prendre", fr: "Chauffeur refuse de me prendre", en: "Driver refused to take me" },
    { key: "chauffeur_demande_d_annuler_la_course", fr: "Chauffeur demande d'annuler la course", en: "Driver asked me to cancel" },
    { key: "chauffeur_a_annule_sans_raison", fr: "Chauffeur a annulé sans raison", en: "Driver cancelled for no reason" },
    { key: "chauffeur_ne_correspond_pas_au_profil_affiche", fr: "Chauffeur ne correspond pas au profil affiché", en: "Driver does not match the profile shown" },
    { key: "vehicule_ne_correspond_pas_a_la_reservation", fr: "Véhicule ne correspond pas à la réservation", en: "Vehicle does not match the booking" },
    { key: "autre_probleme_de_prise_en_charge", fr: "Autre problème de prise en charge", en: "Other pick-up problem" },
  ] },
  { key: "trip", fr: "Problème pendant le trajet", en: "Problem during the trip", motifs: [
    { key: "mauvaise_destination", fr: "Mauvaise destination", en: "Wrong destination" },
    { key: "detour_injustifie", fr: "Détour injustifié", en: "Unjustified detour" },
    { key: "arret_non_autorise", fr: "Arrêt non autorisé", en: "Unauthorised stop" },
    { key: "refus_de_suivre_l_itineraire", fr: "Refus de suivre l'itinéraire", en: "Refused to follow the route" },
    { key: "course_terminee_avant_destination", fr: "Course terminée avant destination", en: "Trip ended before the destination" },
    { key: "chauffeur_refuse_de_continuer", fr: "Chauffeur refuse de continuer", en: "Driver refused to continue" },
    { key: "presence_d_un_autre_passager_non_autorise", fr: "Présence d'un autre passager non autorisé", en: "Another unauthorised passenger" },
    { key: "comportement_inapproprie_pendant_le_trajet", fr: "Comportement inapproprié pendant le trajet", en: "Inappropriate behaviour during the trip" },
    { key: "autre_probleme_pendant_le_trajet", fr: "Autre problème pendant le trajet", en: "Other problem during the trip" },
  ] },
  { key: "payment", fr: "Problème de paiement et de facturation", en: "Payment and billing problem", motifs: [
    { key: "prix_superieur_au_montant_affiche", fr: "Prix supérieur au montant affiché", en: "Price higher than shown" },
    { key: "demande_de_paiement_supplementaire", fr: "Demande de paiement supplémentaire", en: "Asked for an extra payment" },
    { key: "refus_du_paiement_electronique", fr: "Refus du paiement électronique", en: "Refused electronic payment" },
    { key: "paiement_effectue_mais_non_reconnu", fr: "Paiement effectué mais non reconnu", en: "Payment made but not acknowledged" },
    { key: "double_facturation", fr: "Double facturation", en: "Charged twice" },
    { key: "frais_supplementaires_injustifies", fr: "Frais supplémentaires injustifiés", en: "Unjustified extra fees" },
    { key: "refus_de_rendre_la_monnaie", fr: "Refus de rendre la monnaie", en: "Refused to give change" },
    { key: "desaccord_sur_le_prix", fr: "Désaccord sur le prix", en: "Disagreement over the price" },
    { key: "autre_probleme_de_paiement", fr: "Autre problème de paiement", en: "Other payment problem" },
  ] },
  { key: "safety", fr: "Sécurité et incidents graves", en: "Safety and serious incidents", motifs: [
    { key: "tentative_de_vol", fr: "Tentative de vol", en: "Attempted theft" },
    { key: "vol_d_un_objet_personnel", fr: "Vol d'un objet personnel", en: "Theft of a personal item" },
    { key: "agression_physique", fr: "Agression physique", en: "Physical assault" },
    { key: "menace_de_violence", fr: "Menace de violence", en: "Threat of violence" },
    { key: "harcelement_sexuel", fr: "Harcèlement sexuel", en: "Sexual harassment" },
    { key: "attouchements_non_consentis", fr: "Attouchements non consentis", en: "Non-consensual touching" },
    { key: "tentative_d_enlevement", fr: "Tentative d'enlèvement", en: "Attempted kidnapping" },
    { key: "abandon_dans_un_endroit_dangereux", fr: "Abandon dans un endroit dangereux", en: "Left in a dangerous place" },
    { key: "accident_de_circulation", fr: "Accident de circulation", en: "Road accident" },
    { key: "transport_d_objets_dangereux", fr: "Transport d'objets dangereux", en: "Carrying dangerous items" },
    { key: "autre_incident_de_securite", fr: "Autre incident de sécurité", en: "Other safety incident" },
  ] },
  { key: "lost_items", fr: "Objets perdus ou endommagés", en: "Lost or damaged items", motifs: [
    { key: "telephone_oublie", fr: "Téléphone oublié", en: "Phone left behind" },
    { key: "sac_oublie", fr: "Sac oublié", en: "Bag left behind" },
    { key: "bagage_oublie", fr: "Bagage oublié", en: "Luggage left behind" },
    { key: "document_oublie", fr: "Document oublié", en: "Document left behind" },
    { key: "argent_oublie", fr: "Argent oublié", en: "Money left behind" },
    { key: "objet_personnel_endommage", fr: "Objet personnel endommagé", en: "Personal item damaged" },
    { key: "chauffeur_refuse_de_restituer_un_objet", fr: "Chauffeur refuse de restituer un objet", en: "Driver refuses to return an item" },
    { key: "autre_objet_perdu", fr: "Autre objet perdu", en: "Other lost item" },
  ] },
  { key: "service", fr: "Problèmes liés au service client", en: "Customer service problems", motifs: [
    { key: "chauffeur_ne_repond_pas_aux_appels", fr: "Chauffeur ne répond pas aux appels", en: "Driver does not answer calls" },
    { key: "chauffeur_ne_repond_pas_aux_messages", fr: "Chauffeur ne répond pas aux messages", en: "Driver does not answer messages" },
    { key: "mauvaise_communication", fr: "Mauvaise communication", en: "Poor communication" },
    { key: "refus_d_assistance", fr: "Refus d'assistance", en: "Refused to help" },
    { key: "manque_de_professionnalisme", fr: "Manque de professionnalisme", en: "Lack of professionalism" },
    { key: "autre_probleme_de_service", fr: "Autre problème de service", en: "Other service problem" },
  ] },
  { key: "other", fr: "Autres réclamations", en: "Other complaints", motifs: [
    { key: "probleme_non_repertorie", fr: "Problème non répertorié", en: "Problem not listed" },
    { key: "je_souhaite_faire_une_suggestion", fr: "Je souhaite faire une suggestion", en: "I want to make a suggestion" },
    { key: "je_souhaite_signaler_un_comportement_suspect", fr: "Je souhaite signaler un comportement suspect", en: "I want to report suspicious behaviour" },
    { key: "je_souhaite_demander_une_verification_du_chauffeur", fr: "Je souhaite demander une vérification du chauffeur", en: "I want the driver to be checked" },
    { key: "autre", fr: "Autre", en: "Other" },
  ] },
];

/** Label of a category or a motif in the reader's language; the key itself when unknown. */
export function reportLabel(category: string | null, motif: string | null, lang: string): string {
  const c = REPORT_CATEGORIES.find((x) => x.key === category);
  if (!c) return "";
  const m = c.motifs.find((x) => x.key === motif);
  const pick = (v: { fr: string; en: string }) => (lang === "en" ? v.en : v.fr);
  return m ? `${pick(c)} · ${pick(m)}` : pick(c);
}

export const REPORT_URGENCIES = ["normal", "important", "urgent"] as const;
export type ReportUrgency = (typeof REPORT_URGENCIES)[number];
export function urgencyLabel(u: string, lang: string) {
  const fr: Record<string, string> = { normal: "Normal", important: "Important", urgent: "Urgent" };
  const en: Record<string, string> = { normal: "Normal", important: "Important", urgent: "Urgent" };
  return (lang === "en" ? en : fr)[u] ?? u;
}
