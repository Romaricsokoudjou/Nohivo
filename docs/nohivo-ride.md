# NOHIVO RIDE

NOHIVO RIDE est l'interface des chauffeurs (NOHIVO GO) et des livreurs (NOHIVO DELIVERY).
Slogan : « Votre activité, votre liberté. »

Ce n'est pas un second système : RIDE utilise la même base, les mêmes comptes, le même portefeuille,
le même parrainage et la même administration que NOHIVO, NOHIVO PRO et NOHIVO ADMIN.
Le profil chauffeur est une ligne de la table `couriers` attachée au compte NOHIVO (`users`).

## Adresse et installation

- `/ride` : accueil RIDE. Visiteur : écran d'accueil. Connecté sans profil chauffeur : inscription.
  Puis statut du compte, documents et, une fois le compte actif, tableau de bord.
- `/partenaire` (ancien espace partenaire) redirige vers `/ride`.
- Interface RIDE (en-tête anthracite, vert NOHIVO, logo RIDE, barre du bas Tableau de bord, Portefeuille, Messages) :
  sur les pages `/ride`, dans l'application installée depuis RIDE (`/ride?source=ride-app`, sessionStorage),
  dans l'application Android RIDE (agent utilisateur `NohivoRideApp`) et pendant une connexion ou inscription
  lancée depuis RIDE (`?next=/ride`, `?type=driver`).
- Manifeste `public/ride.webmanifest`, icônes `public/icons/ride-*.png`. Le Worker réécrit le manifeste et le titre
  des pages `/ride` (HTMLRewriter) pour que « Sur l'écran d'accueil » installe NOHIVO RIDE.

## Comptes et identifiants

- Inscription depuis RIDE : `POST /auth/register` avec `accountType: "driver"` : identifiant `PR` (compteur commun
  à toute la plateforme), compte client ordinaire, pas de rôle `pro` (NOHIVO PRO exclut les chauffeurs).
- Un membre déjà inscrit (UL, PR, AD) se connecte avec le même compte : aucun doublon. Il garde son identifiant,
  qui est aussi son code de parrainage.
- Inscription du profil (`PUT /mobility/courier`) : ville, adresse ou zone de résidence (obligatoire),
  véhicule, services, et code de parrainage obligatoire = identifiant d'un membre actif (nom affiché pendant la saisie).
  Ce membre est enregistré dans `couriers.recommended_by` ; s'il est lui-même chauffeur, il devient le parrain
  chauffeur (`referrals`, programme `driver`). L'application demande aussi la photo de profil et propose la
  confirmation du téléphone par code SMS (même mécanisme que NOHIVO PRO).

## Les six statuts

Calculés (`src/worker/lib/rideAccount.ts`), jamais stockés en double :

| Statut | Règle |
| --- | --- |
| En attente de vérification | `verification_status` pending ou in_review |
| Vérification refusée | rejected |
| Documents incomplets | draft (dossier pas envoyé, ou documents demandés par l'administration) |
| Compte vérifié et actif | approved |
| Compte suspendu | `couriers.ride_status = 'suspended'` ou compte NOHIVO suspendu |
| Compte désactivé | `couriers.ride_status = 'disabled'` ou compte NOHIVO désactivé |

La suspension ou la désactivation touche l'activité chauffeur seule : le compte NOHIVO (client, portefeuille) reste ouvert.

Un chauffeur ne peut passer en ligne, voir les offres, accepter une mission ou payer son abonnement que si son compte
est actif et qu'aucun document validé n'a expiré (`requireCourier(c, true)`).

## Documents

Types : carte d'identité ou passeport, permis de conduire, photo récente du conducteur (ces trois-là obligatoires),
justificatif de domicile, assurance, carte grise, visite technique, autre.
Identité, permis, assurance, carte grise et visite technique portent une date d'expiration (`courier_documents.expires_at`) ;
une copie déjà expirée est refusée. Un document validé expiré bloque les missions jusqu'à la validation d'une nouvelle copie.

## Véhicules (lot 2)

Un chauffeur peut avoir jusqu'à 10 véhicules, en 9 catégories : moto, tricycle, voiture (`car`), berline (`sedan`),
SUV (`suv`), minibus (`minibus`), fourgonnette (`panel_van`), camionnette (`van`), camion (`truck`). Les valeurs `car` et
`van` gardent leur sens d'avant, si bien que les tarifs et courses existants ne changent pas.

- NOHIVO GO (passagers) : moto, voiture, berline, SUV, minibus seulement (places max. 1, 4, 4, 6, 15).
  NOHIVO DELIVERY : toutes les catégories.
- Le premier véhicule est donné à l'inscription, mis en service et contrôlé avec le dossier : l'approbation du compte le valide.
- Les véhicules suivants (« Mes véhicules » dans RIDE) : catégorie, marque, modèle, couleur, année, plaque, places,
  charge utile ; puis carte grise, assurance et photo du véhicule (visite technique facultative), rattachées au véhicule ;
  « Envoyer en contrôle » ; l'administration valide (documents approuvés et valides) ou refuse avec un motif.
- Un seul véhicule en service à la fois, choisi parmi les véhicules validés, jamais pendant une mission.
  Ses informations sont recopiées dans `couriers.vehicle_type`, `vehicle_label`, `plate` : la recherche de chauffeurs,
  les offres et la formule d'abonnement (GO hors moto = formule voiture) lisent le véhicule en service.
- Un véhicule validé ne se modifie plus (on en ajoute un autre) ; un véhicule rangé peut être retiré (il reste dans l'historique).
- Documents expirés : seuls ceux du chauffeur et du véhicule en service bloquent les missions.
- Sans véhicule en service validé, pas de mise en ligne ni de mission (`vehicle_not_approved`).
- Tarifs : `/admin/tarifs-courses` propose les 9 catégories, avec le prix au km par pays ou par ville ;
  un tarif GO est refusé pour une catégorie qui ne transporte pas de passagers.

## Tableau de bord et missions (lot 3)

- « Mes revenus » : aujourd'hui, cette semaine, ce mois (nombre de missions, distance) et les 7 derniers jours,
  calculés côté serveur dans le fuseau horaire de la ville (`GET /mobility/courier/earnings`). Le montant d'une mission
  est la part du chauffeur quand elle est réglée par le portefeuille, sinon le prix moins la part NOHIVO due.
- « Ma position » : carte quand le chauffeur est en ligne. Pendant qu'il est en ligne ou en mission, l'application
  envoie sa position (`POST /mobility/courier/location`, au plus une fois toutes les 8 secondes ; le serveur ignore
  une position imprécise de plus de 1 km ou envoyée moins de 3 secondes après la précédente).
- NOHIVO GO : bouton « Je suis arrivé » (DELIVERY : « Je suis arrivé au point de retrait ») une fois la course acceptée
  (`POST /mobility/rides/:id/arrived`). Le client reçoit une notification et une alerte push, et voit un bandeau.
- Le client voit le chauffeur se déplacer sur la carte en direct, seulement entre l'acceptation et la fin de la course,
  et seulement si la position date de moins de 10 minutes. Si le chauffeur renonce à la course, sa position et
  l'arrivée sont effacées de la course.

## Administration

Aucun lien ni écran d'administration dans NOHIVO RIDE : tout se fait dans l'administration (future application NOHIVO ADMIN).

`/admin/livreurs` : filtres par statut (avec compteurs), recherche par nom, identifiant PR, téléphone ou plaque,
dossier avec zone de résidence, recommandation, téléphone confirmé, dates d'expiration, historique des décisions.
Décisions (`POST /admin/mobility/couriers/:id/decision`) : `approved`, `rejected`, `request_info` (message et documents
demandés), `suspend`, `disable`, `reactivate`. Motif obligatoire sauf pour approuver ou réactiver. Chaque décision
est inscrite au journal d'audit et notifiée au chauffeur (notification et push).
Onglet « Véhicules à contrôler » ; dans le dossier, documents du chauffeur puis chaque véhicule avec ses documents et
la décision (`POST /admin/mobility/vehicles/:id/decision`, `approved` ou `rejected` avec motif).

## Base de données

Migration `0031_nohivo_ride_comptes.sql`, uniquement des ajouts : colonnes `couriers.ride_status`, `status_reason`,
`status_changed_at`, `status_changed_by`, `submitted_at`, `info_request`, `info_requested_at`, `info_request_documents`,
`residence_area`, `recommended_by`, et `courier_documents.expires_at`.

Migration `0032_nohivo_ride_vehicules.sql`, uniquement des ajouts : 5 valeurs du type `vehicle_type`, table
`courier_vehicles`, colonnes `couriers.active_vehicle_id` et `courier_documents.vehicle_id`. Chaque chauffeur existant
reçoit son véhicule actuel comme premier véhicule, avec le statut de son dossier.

Migration `0037_nohivo_ride_position.sql`, uniquement des ajouts : colonnes `rides.arrived_at`, `courier_lat`,
`courier_lng`, `courier_located_at` et `couriers.last_lat`, `last_lng`, `last_located_at`.

## Tests

`tests/nohivo-ride.mjs`, `tests/nohivo-ride-vehicules.mjs` et `tests/nohivo-ride-mission.mjs` (avec `wrangler dev`) :
`PSQL_URL=postgres://... node tests/nohivo-ride.mjs http://localhost:8787`.

## Lots suivants

4. NOHIVO DELIVERY : photo du colis, signature, contacts, livraisons multiples.
5. Commissions par service et par pays (abonnement 30 jours conservé avec la répartition 80/13/3,5/3,5).
6. Parrainage et évaluations dans les deux sens.
7. Sécurité : SOS, partage de position, incidents, historique des connexions, alertes d'expiration.
8. Administration (rôles, carte en direct, statistiques, export) et application Android com.nohivo.ride.
