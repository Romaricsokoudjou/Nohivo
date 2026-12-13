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

## Administration

`/admin/livreurs` : filtres par statut (avec compteurs), recherche par nom, identifiant PR, téléphone ou plaque,
dossier avec zone de résidence, recommandation, téléphone confirmé, dates d'expiration, historique des décisions.
Décisions (`POST /admin/mobility/couriers/:id/decision`) : `approved`, `rejected`, `request_info` (message et documents
demandés), `suspend`, `disable`, `reactivate`. Motif obligatoire sauf pour approuver ou réactiver. Chaque décision
est inscrite au journal d'audit et notifiée au chauffeur (notification et push).

## Base de données

Migration `0031_nohivo_ride_comptes.sql`, uniquement des ajouts : colonnes `couriers.ride_status`, `status_reason`,
`status_changed_at`, `status_changed_by`, `submitted_at`, `info_request`, `info_requested_at`, `info_request_documents`,
`residence_area`, `recommended_by`, et `courier_documents.expires_at`.

## Tests

`tests/nohivo-ride.mjs` (avec `wrangler dev`) : `PSQL_URL=postgres://... node tests/nohivo-ride.mjs http://localhost:8787`.

## Lots suivants

2. Véhicules multiples (9 catégories, photos, documents, validation par véhicule, catégories par pays, tarifs au km).
3. Tableau de bord et NOHIVO GO : revenus jour/semaine/mois, carte, arrivée au point de départ, position en direct.
4. NOHIVO DELIVERY : photo du colis, signature, contacts, livraisons multiples.
5. Commissions par service et par pays (abonnement 30 jours conservé avec la répartition 80/13/3,5/3,5).
6. Parrainage et évaluations dans les deux sens.
7. Sécurité : SOS, partage de position, incidents, historique des connexions, alertes d'expiration.
8. Administration (rôles, carte en direct, statistiques, export) et application Android com.nohivo.ride.
