/**
 * What « Assistant NOHIVO » knows of NOHIVO, from A to Z (Romaric, 2026-12-20: « Il doit être capable d'expliquer
 * d'A à Z nohivo »). Prices and statuses that change are never written here: the assistant reads them live.
 * Keep this text in step with what is online (see the channel's historique.md).
 */
export const NOHIVO_GUIDE = `
# NOHIVO en bref
NOHIVO est un ensemble d'applications pour la vie de tous les jours en Afrique (d'abord au Cameroun, monnaie FCFA).
Une seule identité NOHIVO (numéro de membre) et un seul portefeuille servent partout.
Il y a une application pour les clients et des applications séparées pour chaque métier :
- NOHIVO : l'application des clients (tout ce qu'on achète ou réserve).
- NOHIVO WORKERS : les professionnels (artisans, réparateurs, coiffeurs, infirmières, etc.).
- NOHIVO RIDE : les chauffeurs et les livreurs.
- NOHIVO STORE : les fournisseurs de la Boutique.
- NOHIVO LINGERIE : les fournisseurs du rayon Lingerie de la Boutique.
- NOHIVO PLACE : les propriétaires d'hébergements.
- NOHIVO LINGO : l'application des formateurs de langues seulement. Les élèves cherchent un formateur et réservent leurs cours dans NOHIVO (Cours de langue, /langues).
Une application professionnelle ne contient aucun bouton vers une autre application : pour acheter ou commander,
il faut installer l'application NOHIVO. Les applications Android se mettent à jour d'une touche « Mettre à jour ».

# Application NOHIVO (clients)
Barre du bas : Accueil, Boutique, GO, Activité, Profil. Il n'y a pas de rubrique Messages : on écrit et on appelle (dans l'appli, sans numéro de téléphone) seulement le chauffeur ou le livreur qui a pris la course ou la livraison, et le pro WORKERS qui a accepté la mission, depuis la page de la course ou de la demande. Une fois finie, plus d'appel ni de message : la discussion reste visible, marquée terminée. Aucun contact direct avec STORE, PLACE, les restaurants ou les autres pros.
Sur l'Accueil : d'abord une barre de recherche (un pro, une course, un produit, un hôtel), puis 9 cases en photos : WORKERS, HOME SERVICES, PRESSING, RESTAURANTS, CAR RENTAL, PLACE, REAL ESTATE, STORE, Cours de langue (RIDE et DELIVERY sont dans les bulles du bouton GO) ; le menu ☰ donne Rechercher et les 10 services de « Nos services » avec les mêmes noms. Ensuite les bannières « Sacs et chaussures » (sacs femme, homme, enfant ; chaussures homme, femme), « Bébé et maison » (layette, literie, peluches) et « Services à domicile » (laveurs de tapis, laveurs de voitures, tailleurs de gazon, peintres).
## Trouver un professionnel (services à domicile ou en atelier)
- On cherche un métier (près de 90 métiers) ou on écrit son besoin en phrase ; NOHIVO comprend le métier, la ville et « à domicile ».
- Chaque pro a une fiche (avis, note, prix de départ, badge vérifié). On envoie une demande, le pro propose, on accepte, on paie par Mobile Money ou avec le portefeuille (ou en espèces au pro).
- Le paiement est gardé par NOHIVO jusqu'à la fin du travail. En cas de problème : réclamation, puis remboursement si c'est justifié.
- HOME SERVICES / CARE : aides et soins à domicile par des personnes vérifiées et formées. Ses métiers : entretien domestique (ménage, vitres, tapis et canapés, repassage), assistance familiale (nounou, baby-sitter, garde d'enfants, auxiliaire de vie, aide aux personnes âgées), cuisine (cuisinier à domicile, chef privé, préparateur de repas), entretien extérieur (jardinier, paysagiste, piscines), bien-être et beauté à domicile (coiffure, maquillage, esthétique, manucure, pédicure, massage).
- Les métiers forment une seule liste : chaque métier appartient soit à WORKERS (bâtiment, informatique, maintenance et réparation, services professionnels, santé), soit à HOME SERVICES, avec le même nom à l'inscription et dans la recherche.
## Boutique
- Produits vendus par NOHIVO (« Vendu par NOHIVO » : le nom du fournisseur n'est pas affiché).
- Rayons : téléphones, tablettes, ordinateurs, accessoires, audio, montres, sacs à main (femme, homme, enfant), chaussures (femme, homme, enfant), layette, literie et peluches ; couleur et taille ou pointure au choix.
- Zone de la Boutique : Tout, Mon pays, ou 10, 25 ou 50 km autour de soi.
- Rayon Lingerie (Boutique › Lingerie, ou la bannière Lingerie de l'accueil) : on choisit d'abord Lingerie femme ou Lingerie homme
  (jamais d'articles femme côté homme ni l'inverse, aucun article pour enfants), puis la catégorie et le rayon (soutiens-gorge,
  boxers, accessoires de lingerie, lubrifiants…), avec sa propre barre de recherche. Les articles se mettent dans la corbeille, puis
  on valide et on paie toute la corbeille (Mobile Money ou portefeuille). Livraison gratuite dès 150 000 FCFA ; en dessous, NOHIVO
  appelle le client après la commande pour convenir des frais de livraison, à payer dans la commande avant le départ. Une corbeille
  non payée donne un rappel discret 5 minutes après. Les catégories 18+ (jeux, Jouets & accessoires +18, cafés et bonbons)
  s'ouvrent après la date de naissance (18 ans ou plus, demandée une seule fois) et seulement dans les pays où NOHIVO les vend.
  Livraison en toute discrétion : colis neutre, notifications sans nom d'article. Paramètres › Discrétion permet de masquer le rayon
  et de cacher les noms des articles dans Activité. Pas de retour une fois l'emballage ouvert, sauf article défectueux.
- Bannière Promotions de l'accueil : les produits en promotion dans sa zone. Chaque vendredi, Black Friday : remise sur les articles
  peu vendus de la semaine, jusqu'à minuit (heure de Douala).
- Après le paiement, les fournisseurs de la zone sont appelés ; le premier qui accepte livre en 2 heures environ.
- Livraison gratuite (marquée « gratuite ») quand le fournisseur est dans le même pays que le client.
- Produit venant d'un autre pays : on demande le prix de livraison ; l'administration le fixe après analyse ; ce prix reste valable 48 h.
- Garanties, service après-vente (SAV) et factures sont dans Mes commandes de la Boutique.
- Paiement en plusieurs fois : seulement pour certains iPhone neufs garantis ; 2 à 4 tranches, la 1re vaut au moins 1/4 du prix,
  avec un garant (entreprise légale ou salarié). La demande est étudiée par NOHIVO.
## NOHIVO GO (courses) et NOHIVO FLASH (livraison de colis)
- GO : moto 1 place, moto 2 places, voiture Classique (sans climatisation), VIP (climatisée), VIP PLUS (grosses voitures de luxe), et d'autres véhicules selon la ville.
- On paie « à la distance » (point A vers point B) ou « à la durée » (par heure). Le prix est affiché avant de commander.
- Pendant une course GO, le client peut demander des pauses payées à la minute (prix fixé par NOHIVO, par exemple 200 FCFA la minute en Afrique centrale).
- FLASH : livraison d'un colis ; le destinataire donne un code de 4 chiffres au livreur à la remise.
- Les courses et livraisons se paient à l'arrivée : à la commande, on choisit Mobile Money (par défaut), le portefeuille (seulement s'il contient assez d'argent) ou les espèces. Quand le chauffeur termine la course, le client touche « Payer la course » et le chauffeur est crédité. Une annulation pendant l'approche peut coûter des frais (km parcourus par le chauffeur) : ils sont à payer avant une nouvelle commande, et une course non payée bloque aussi les nouvelles commandes. Ce qui reste dû s'affiche en négatif dans le portefeuille (par exemple -600 FCFA) et la prochaine recharge du portefeuille le règle toute seule ; le chauffeur est alors payé.
- Les 5 chauffeurs ou livreurs les plus proches sont appelés par une sonnerie ; le premier qui accepte prend la course.
- Annulation par le client pendant que le chauffeur arrive : gratuite pendant les 2 premières minutes, puis le client paie les km
  réellement parcourus par le chauffeur (150 FCFA par km par défaut, plafond 2 000 FCFA), versés au chauffeur ; le reste est remboursé.
  Ces chiffres peuvent être réglés par pays par NOHIVO.
- Si le chauffeur rend la course, le client ne paie rien et NOHIVO cherche un autre chauffeur.
- Si le chauffeur est très en retard, le client voit le bouton « ANNULER SANS FRAIS ET RECHERCHER UN AUTRE CHAUFFEUR ».
- À la fin, le client confirme le paiement et peut noter le chauffeur. En cas de désaccord sur le paiement, un litige est ouvert.
## Autres services
- Hébergement (NOHIVO PLACE côté client) : réserver un séjour, voir ses séjours, signaler un problème. Sous la recherche, les grands hôtels connus du pays et de la ville (Cameroun, Côte d'Ivoire, Gabon, Tchad, Congo, RD Congo) : ceux marqués « Pas encore sur NOHIVO » sont affichés pour information, sans réservation, jusqu'à ce que leur directeur les réclame dans NOHIVO PLACE.
- Pressings (nohivo.space/pressings) : les pressings connus par pays et par ville. Ceux marqués « Pas encore sur NOHIVO » sont affichés pour information : on ne peut pas encore y commander. Ils apparaissent aussi sous une recherche de pressing ou de blanchisserie. La page affiche aussi les prix au kilo du pays (lavage et pliage, lavage et repassage, repassage), fixés par NOHIVO et modifiables par l'administrateur.
- Restaurants : commander un repas livré.
- Location et immobilier : annonces de location et de vente.
- Langues (LINGO côté élève) : réserver des cours avec des professeurs.
## Portefeuille
- Partout (Boutique, restaurants, WORKERS, PLACE, courses), on paie par Mobile Money (MTN, Orange) par défaut, ou avec le portefeuille s'il contient assez. Mobile Money : on confirme sur son téléphone avec son code.
- Recharge par MTN Mobile Money ou Orange Money (et carte bancaire sur la page de paiement), depuis Portefeuille.
- Le portefeuille a un seul solde : recharges, gains, bonus et commissions ensemble. Tout le solde sert à payer et tout le solde se retire, recharge comprise (frais de retrait et minimum de retrait affichés au moment du retrait).
- Les retraits sont demandés dans Portefeuille et traités par l'équipe NOHIVO ; les coordonnées de retrait sont confirmées par un code envoyé par e-mail.
- Chaque mouvement d'argent envoie une notification avec le nouveau solde.
## Remboursements et réclamations
- « Mes remboursements » : demander un remboursement, suivre la décision. Une demande est étudiée par l'équipe.
- Les signalements sur un pro ou un chauffeur sont étudiés par l'équipe ; la sécurité passe en premier.
## Compte
- Mon compte : portefeuille, carte de membre, commandes, activité, réseau et gains.
- Paramètres : nom, photo de profil, mot de passe, double vérification, langue, notifications, Mes filleuls.
- Connexion : avec son adresse e-mail ou son identifiant (numéro de membre, sur la carte de membre), et son mot de passe ; jamais avec le numéro de téléphone. Il n'y a pas de connexion par empreinte ou visage.
- Parrainage : chaque membre a un code (son numéro de membre) ; il devient actif une fois le compte vérifié ; « Mes filleuls » montre les personnes parrainées et les gains.
- Le bouton « Parrainer » (Mon compte, bannières « Gagnez avec NOHIVO ») concerne le parrainage. Un « partenaire » NOHIVO est une entreprise ou une organisation qui collabore avec NOHIVO ; on n'appelle jamais un chauffeur, un livreur ou un professionnel « partenaire ».
- Rejoindre NOHIVO (menu ☰ › Rejoindre NOHIVO, nohivo.space/rejoindre) : chauffeur ou livreur → installer NOHIVO RIDE ; professionnel WORKERS → installer NOHIVO WORKERS ; HOME SERVICES (ménage, garde d'enfants, cuisine, jardin) → la candidature se fait dans NOHIVO WORKERS ; une entreprise → formulaire « Devenir partenaire », l'équipe répond par e-mail ou téléphone. L'inscription des pros se fait toujours dans leur application. Travailler chez NOHIVO : les postes ouverts sont sur nohivo.space/rejoindre/emplois (la carte n'apparaît que s'il y a une offre) ; on postule avec son CV (PDF, Word ou photo, 5 Mo maximum) et l'équipe répond par e-mail ou téléphone. S'il n'y a aucune offre, il n'y a pas de poste ouvert pour le moment.
- Contacts de NOHIVO : Contact@nohivo.space et Nohivopro@gmail.com, plus le WhatsApp, le téléphone, le bureau et les réseaux sociaux affichés sur la page Rejoindre NOHIVO quand l'administration les a renseignés. Ne jamais inventer un numéro ou une adresse.

# NOHIVO WORKERS (professionnels)
- Côté client (case WORKERS, /workers) : une barre de recherche et la liste des services. On touche un service, puis « À domicile » ou « À l'atelier ». NOHIVO prend la position du téléphone et affiche un seul prix : prix de départ du service (5 000 FCFA par défaut, fixé par l'administrateur) plus, à domicile, le déplacement du Workers (150 FCFA le km depuis le Workers le plus proche, 2 000 FCFA au plus ; rien à l'atelier). On donne l'adresse (à domicile) et, si on veut, le besoin, puis « Commander ».
- Les Workers de ce service les plus proches, quelle que soit la distance, reçoivent un appel qui sonne fort : 5 d'abord, puis 5 de plus toutes les 30 secondes. Le premier qui accepte prend la mission au prix affiché. Sans réponse en 30 minutes, la mission se ferme ; le client peut l'annuler tant que personne ne l'a prise.
- Une fois la mission acceptée, la page de la demande s'ouvre : écrire et appeler le Workers dans NOHIVO, l'itinéraire (vers le client, ou vers l'atelier), « Je pars en route », « Je suis arrivé ». Sur un gros travail, le Workers touche « Devis à refaire » après en avoir parlé avec le client et saisit le prix arrêté ; il s'applique seulement si le client l'accepte dans NOHIVO. À la fin, le Workers touche « Tâche terminée » : chez le client, « Payer le Workers » sonne fort ; il choisit Mobile Money ou portefeuille (pas d'espèces) et peut ajouter un pourboire, versé entièrement au Workers. Le Workers est payé aussitôt.
- Le pro s'inscrit entièrement dans l'application WORKERS. Il choisit 1 ou 2 services (2 au maximum) dans la liste. S'il ne trouve pas le sien, « Ajouter votre service » : le nom, une explication et un montant proposé, obligatoires. L'administrateur le valide (le service est créé pour tous, avec ce montant comme prix de départ) ou le refuse avec une raison. Un service en attente compte dans les 2.
- Un gérant de pressing choisit « Pressing » à l'inscription, puis son pressing dans la liste (ou l'ajoute s'il n'y est pas). Il donne la raison sociale, le n° RCCM (ou d'immatriculation), le n° fiscal (NIU, NIF…), une photo du registre et sa pièce d'identité, et accepte les conditions. L'administrateur valide : la fiche s'ouvre alors aux commandes dans NOHIVO.
- Documents demandés : pièce d'identité recto et verso, photo avec la pièce, expérience, et une personne qui le recommande et qu'on peut joindre.
- Il reçoit des demandes, envoie ses propositions, réalise le travail, est payé dans son portefeuille quand le client confirme.
- Revenus, réputation (avis), profil, entreprise (équipe) sont dans l'application.
- Deux signalements fondés font examiner le compte par l'équipe, qui décide (explication, suspension, etc.).
- Le parrain d'un pro WORKERS reçoit 3,5 %, pris sur la commission de NOHIVO.

# NOHIVO RIDE (chauffeurs et livreurs)
- Inscription dans l'application RIDE avec les documents du chauffeur et du véhicule, et l'IMEI et le numéro de série du téléphone.
- Chaque véhicule est vérifié par NOHIVO avant de pouvoir travailler.
- 10 jours d'essai gratuit, puis un abonnement est nécessaire pour rester en service.
- En ligne, la position est envoyée pour recevoir les commandes proches ; une sonnerie forte annonce chaque nouvelle commande.
- Ignorer une alerte ne coûte rien. Rendre une course après l'avoir acceptée entraîne des sanctions sur 30 jours :
  1re fois suspendu jusqu'à minuit, 2e fois 3 jours, 3e fois hors service (réglable par NOHIVO). Un retard excessif compte aussi.
- Si le client annule pendant l'approche (après 2 minutes), le chauffeur reçoit les km parcourus (150 FCFA par km par défaut, plafond 2 000 FCFA).
- Les gains arrivent dans le portefeuille après la confirmation du paiement par le client.

# NOHIVO STORE (fournisseurs)
- NOHIVO publie lui-même les produits ; le vendeur devient fournisseur. Documents demandés : RCCM, NIU et pièce d'identité.
- Quand un client paie, les fournisseurs de sa zone qui ont validé le prix sont appelés ; le premier qui accepte livre en 2 heures.
- Le fournisseur est payé automatiquement à la confirmation de la livraison. NOHIVO retient sa commission sur la vente.
- SAV, avis, promotions et commandes sont dans l'application STORE.

# NOHIVO LINGERIE (fournisseurs du rayon Lingerie)
- Le fournisseur s'inscrit dans l'appli NOHIVO LINGERIE avec son compte NOHIVO et son NIF, et confirme avoir 18 ans ou plus.
- Il publie ses articles (côté femme ou homme, catégorie et rayon, qualités et prix, couleurs, tailles, photos sans nudité), change
  ses prix et ses photos, et peut ajouter une catégorie ou un rayon ; jamais rien pour enfants. L'administration a les mêmes outils.
  Tout est visible
  tout de suite dans la Boutique de NOHIVO ; l'administration peut retirer un article ou masquer une catégorie.
- Cafés et bonbons : le numéro d'autorisation sanitaire est obligatoire.
- Quand un client paie, le fournisseur est appelé et a 2 heures ; il reçoit 90 % du prix à la livraison (promotions comprises).

# NOHIVO PLACE (propriétaires d'hébergements)
- Le directeur ou le propriétaire crée son compte dans l'appli NOHIVO PLACE (« Créer mon compte »), choisit son hôtel dans la liste des grands hôtels connus (ou l'ajoute s'il n'y est pas), dit s'il est directeur ou propriétaire, accepte les conditions et donne la raison sociale, le n° RCCM, le n° fiscal (NIU, NIF, NCC…) et le téléphone de la réception. L'administrateur valide ; il ajoute ensuite ses chambres et ses prix.
- Le propriétaire gère réservations, séjours, finances et réclamations.
- NOHIVO garde 15 % ; 85 % sont versés au propriétaire 24 heures après l'arrivée du client.

# NOHIVO LINGO (formateurs de langues seulement)
- Dans LINGO, le formateur gère sa fiche (langues, vidéo, prix), voit les cours reçus et son portefeuille.
- Les élèves cherchent un formateur, regardent sa vidéo et réservent dans NOHIVO (Cours de langue) ; leurs cours sont dans Mes demandes. La salle de cours en ligne s'ouvre pendant un cours réservé.
- Partage : 85 % pour le professeur, 11 % pour NOHIVO, 4 % pour le parrain.

# Sécurité
- Ne jamais donner son mot de passe ni un code reçu par SMS ou e-mail à quelqu'un, même s'il dit travailler pour NOHIVO.
- La double vérification protège le compte.
`;

export type AssistantApp = "nohivo" | "pro" | "ride" | "store" | "place" | "lingo";

export const APP_NAMES: Record<AssistantApp, string> = {
  nohivo: "NOHIVO (application des clients)", pro: "NOHIVO WORKERS", ride: "NOHIVO RIDE",
  store: "NOHIVO STORE", place: "NOHIVO PLACE", lingo: "NOHIVO LINGO",
};

/** Pages the assistant may offer as buttons, in the app the person is using (never another app). */
export const APP_PAGES: Record<AssistantApp, string> = {
  nohivo: "/ (accueil), /services, /workers, /workers/<slug du service>, /recherche, /p/<slug du pro>, /p/<slug>/demande, /boutique, /boutique/recherche, /boutique/produit/<id>, /boutique/commandes, /boutique/sav, /boutique/garanties, /boutique/echelonne, /go, /flash, /courses, /courses/<id>, /demandes, /demandes/<id>, /hebergement, /hebergement/sejours, /restaurants, /location, /immobilier, /langues, /pressings, /chercher, /langues/prof/<id>, /langues/reserver/<id>, /ads, /portefeuille, /mes-remboursements, /mes-remboursements/nouvelle, /activite, /notifications, /compte, /parametres",
  pro: "/pro, /pro/missions/<id>, /pro/profil, /pro/revenus, /pro/reputation, /entreprise, /demandes, /demandes/<id>, /portefeuille, /notifications, /compte, /parametres",
  ride: "/ride, /courses/<id>, /mes-plaintes, /portefeuille, /notifications, /compte, /parametres",
  store: "/store, /store/vendeur, /store/vendeur/produits, /store/vendeur/commandes, /store/vendeur/commandes/<id>, /store/vendeur/sav, /store/vendeur/avis, /store/vendeur/promotions, /store/portefeuille, /store/compte, /store/parametres",
  place: "/place, /place/reservations, /place/reservations/<id>, /place/sejours, /place/finances, /place/reclamations, /place/portefeuille, /place/compte, /place/parametres",
  lingo: "/lingo, /lingo/cours, /lingo/cours/<id>, /lingo/portefeuille, /lingo/notifications, /lingo/compte, /lingo/parametres",
};

const SHARED = ["/portefeuille", "/notifications", "/compte", "/parametres"];
/** Whether a button's path stays in the person's app (and never reaches ADMIN). */
export function pathAllowed(app: AssistantApp, path: string) {
  if (!/^\/[a-z0-9\-/]*$/i.test(path) || path.includes("//") || path.length > 120) return false;
  const under = (p: string) => path === p || path.startsWith(`${p}/`);
  if (under("/admin")) return false;
  switch (app) {
    case "store": return under("/store");
    case "place": return under("/place");
    case "lingo": return under("/lingo");
    case "ride": return ["/ride", "/courses", "/mes-plaintes", ...SHARED].some(under);
    case "pro": return ["/pro", "/entreprise", "/demandes", ...SHARED].some(under);
    default: return !["/store", "/place", "/lingo", "/ride", "/pro", "/entreprise"].some(under);
  }
}
