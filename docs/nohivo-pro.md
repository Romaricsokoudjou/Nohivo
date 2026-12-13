# NOHIVO PRO

Application officielle des professionnels NOHIVO. Elle partage le Worker Cloudflare, la base Neon et les API de NOHIVO :
aucune base, aucun paiement et aucun service propres.

## Accès

- Web et iPhone : `https://nohivo.space/pro`. Installée depuis cette page, l'application s'appelle NOHIVO PRO
  (manifeste `public/pro.webmanifest`, icônes `public/icons/pro-*`), et s'ouvre sur `/pro?source=pro-app`.
- Un compte professionnel connecté voit toujours l'interface NOHIVO PRO (en-tête noir, logo PRO, barre du bas
  Accueil, Commandes, Messages, Revenus, Profil).
- L'application client NOHIVO reste sans aucun lien vers NOHIVO PRO.

## Statuts du compte professionnel

| Clé API | Libellé | Règle |
|---|---|---|
| `incomplete` | Inscription incomplète | dossier non envoyé, aucun document |
| `documents_submitted` | Documents soumis | dossier non envoyé, au moins un document |
| `pending_review` | En attente de vérification | dossier envoyé (`verification_status = pending`) |
| `in_review` | Vérification en cours | un administrateur a ouvert l'examen |
| `approved` | Compte approuvé | seul statut visible des clients |
| `rejected` | Compte refusé | motif obligatoire |
| `suspended` | Compte suspendu | `users.status = suspended` |
| `disabled` | Compte désactivé | `users.status = disabled` |

Calcul unique : `src/worker/lib/proAccount.ts` (TypeScript et SQL).

Un professionnel qui propose des services n'est visible des clients (recherche, page publique, demande, message)
qu'une fois son compte approuvé. Restaurants, loueurs et agences restent visibles par leurs éléments approuvés
un par un (menu, annonces), et les professeurs par leurs offres de cours approuvées.

## API (préfixe `/api/v1`)

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/me/pro/home` | Accueil NOHIVO PRO : identifiant PR, statut, demande de documents, dossier, compteurs, revenus du mois |
| GET | `/me/pro/checklist` | Dossier et statut du compte |
| POST | `/me/pro/submit-verification` | Envoi ou renvoi du dossier (lève la demande de documents) |
| GET | `/admin/verifications?status=&q=&account=` | Liste ; `q` cherche par identifiant PR, nom, e-mail, téléphone, ville ou pays |
| POST | `/admin/verifications/:proId/start-review` | Passe le dossier en « Vérification en cours » |
| POST | `/admin/verifications/:proId/request-info` | `{ message, documents[] }` : renvoie le dossier au professionnel avec le motif |
| POST | `/admin/verifications/:proId/decision` | `{ decision: approved \| rejected, reason }` |
| POST | `/admin/users/:id/status` | Suspension, désactivation, réactivation (existant) |

Chaque action administrateur est inscrite au journal d'audit et notifie le professionnel.

### Inscription complète (lot 2)

| Méthode | Chemin | Rôle |
|---|---|---|
| PUT | `/me/pro` | Champs ajoutés, facultatifs (absents = inchangés) : `neighborhood`, `spokenLanguages` (codes `fr`, `en`, `dua`...), `birthDate` (`AAAA-MM-JJ`, 18 ans minimum, reste privée) |
| GET | `/me/phone` | `{ phone, verified, smsAvailable, canVerify }` |
| POST | `/me/phone/verify/request` | `{ phone }` : envoie un code à 6 chiffres par SMS (1 par minute, 5 par heure, valable 10 minutes) |
| POST | `/me/phone/verify/complete` | `{ code }` : le numéro devient le téléphone de connexion, marqué confirmé |

Dossier : la date de naissance et au moins une langue parlée sont obligatoires (élément `personal`), le quartier fait
partie du lieu d'intervention. Le téléphone confirmé par SMS est conseillé (élément `phone`).

SMS : le fournisseur se choisit par secrets Cloudflare, sans changer le code. Twilio (`TWILIO_ACCOUNT_SID`,
`TWILIO_AUTH_TOKEN`, `TWILIO_FROM`) ou Africa's Talking (`AT_USERNAME`, `AT_API_KEY`, `AT_SENDER_ID` facultatif).
Sans eux, la confirmation par SMS est affichée « en attente d'intégration » en production ; hors production, le code
revient dans la réponse pour les tests.

### Prestations et tarifs (lot 3)

| Méthode | Chemin | Rôle |
|---|---|---|
| PUT | `/me/pro/prices` | `{ prices: [{ id?, tradeId?, label, unit, amountMinor?, description?, conditions? }] }` : liste complète, dans l'ordre d'affichage. Un `id` existant est modifié (son masquage éventuel reste), sans `id` = nouvelle prestation, absente = supprimée. `unit` : `fixed` (forfait), `from` (à partir de), `hourly`, `daily`, `per_job`, `on_quote` (sur devis, sans montant) |
| GET | `/pros/:slug?currency=EUR` | Prestations visibles avec description et conditions ; `approx` donne le montant approximatif dans la devise du visiteur |
| GET | `/admin/services` | Toutes les prestations (`q` : prestation, professionnel ou identifiant PR ; `hidden=1/0` ; `country`) |
| POST | `/admin/services/:id/hide` | `{ reason }` (5 caractères minimum) : la prestation disparaît du profil public et du « prix à partir de » ; le professionnel est notifié avec le motif |
| POST | `/admin/services/:id/unhide` | Rend la prestation visible, le professionnel est notifié |

Les montants restent dans la devise du pays du professionnel. Page d'administration : `/admin/prestations`
(permission `moderation.manage`).

### Commandes (lot 4)

Suivi d'une intervention : `pending` (en attente) puis `accepted` (intervention programmée), `on_the_way` (en route),
`arrived` (arrivé sur place), `in_progress` (en cours), `completed` (terminée, à confirmer par le client), `confirmed`.
Annulation avec motif possible jusqu'au début de l'intervention ; `disputed` = litige.

| Méthode | Chemin | Rôle |
|---|---|---|
| POST | `/requests` | Champs facultatifs `lat`, `lng` : position exacte partagée par le client (intervention à domicile) |
| GET | `/requests?as=pro` | Ajoute `distanceKm` (adresse du pro jusqu'au client, si la position est partagée) |
| GET | `/requests/:id` | Ajoute `declineReason`, `clientLat`, `clientLng`, `proLat`, `proLng`, `distanceKm` ; réservation : `etaMinutes`, `onTheWayAt`, `arrivedAt` |
| POST | `/requests/:id/decline` | `{ reason }` désormais obligatoire (3 caractères minimum), montré au client |
| POST | `/bookings/:id/on-the-way` | `{ etaMinutes? }` (1 à 600) : le client est prévenu avec l'heure d'arrivée estimée |
| POST | `/bookings/:id/arrived` | Le pro est sur place, le client est prévenu |

Écrans : onglets Nouvelles, Programmées, En cours, Terminées, Annulées et litiges dans « Commandes » ; carte du lieu
(Google Maps si la clé est configurée, sinon OpenStreetMap) et bouton « Itinéraire » sur la commande.

### Revenus (lot 5)

`GET /pro/earnings` (clés existantes `totals` et `commissions` conservées) ajoute :
`currency`, `summary` (`today`, `week`, `month`, `total` : chiffre d'affaires confirmé, commission, nombre d'interventions,
calculés dans le fuseau horaire du pays ; `walletMinor` payé via le portefeuille, `cashMinor` encaissé directement,
`awaitingConfirmationMinor` terminé mais pas encore confirmé, `heldMinor` payé d'avance et conservé par NOHIVO,
`disputedMinor`), `daily` (30 jours), `monthly` (12 mois), `recent` (50 dernières interventions avec prix, commission
et mode de paiement) et `walletBalanceMinor`. Les retraits passent par le portefeuille existant (`/portefeuille`).

### Réputation (lot 6)

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/me/pro/reputation` | Indicateurs des 12 derniers mois et 50 derniers avis |
| POST | `/reviews/:id/reply` | `{ reply }` : réponse publique du pro (existant). Aucune route ne permet au pro de modifier ou supprimer un avis ; seul l'administrateur peut masquer un avis abusif |
| GET | `/admin/verifications/:proId` | Ajoute `reputation` au dossier |

Indicateurs : taux de réponse (demandes traitées par devis, acceptation ou refus), délai de réponse médian, taux
d'acceptation, taux d'annulation côté professionnel (une annulation du client ne compte pas contre le pro),
interventions menées à bien, ponctualité (arrivée signalée au plus tard 15 min après l'heure prévue), litiges, notes
et répartition. Indice de fiabilité sur 100 à partir de 3 rendez-vous : rendez-vous tenus 35 %, notes 30 %,
réponses 20 %, ponctualité 15 % (une mesure absente est retirée et les autres repondérées).

Périmètre : les chauffeurs de course et les livreurs (DELIVERY, GO) ne font pas partie de NOHIVO PRO ; leur application
viendra séparément.

Entreprises et équipes : tout professionnel ouvre « Entreprise et équipe » depuis le menu NOHIVO PRO
(création de l'entreprise, agences, membres, affectation des interventions : API `/me/company`, existante).

## Déploiement

1. Sauvegarde : créer une branche Neon de la base de production.
2. Appliquer les migrations non encore passées, dans l'ordre : `0027_nohivo_pro_statuts.sql`, `0028_nohivo_pro_inscription.sql`, `0029_nohivo_pro_prestations.sql` (en production depuis le 13 décembre 2026), puis `0030_nohivo_pro_commandes.sql` (ajouts seulement : des valeurs d'énumération, des colonnes, un index).
3. Fusionner sur `main` : Cloudflare redéploie automatiquement.

Tests : `PSQL_URL=... node tests/nohivo-pro.mjs http://localhost:8787` et `tests/nohivo-pro-commandes.mjs`.

## Lot 7 : notifications par e-mail et SMS

Chaque notification est d'abord écrite dans l'application (`lib/notify.ts`). Une tâche planifiée qui tourne chaque minute
(`wrangler.jsonc`, déclencheur `* * * * *` ; les autres tâches gardent leur rythme de 10 minutes) relaie les notifications
importantes des professionnels (`lib/proNotifications.ts`) :

- par e-mail (Resend, secret `RESEND_API_KEY`) : nouvelles demandes et commandes, annulations, paiements, avis,
  réclamations, décisions sur le compte (vérification, suspension, réactivation), prestations masquées ou rétablies ;
- par SMS (Twilio ou Africa's Talking, voir `lib/sms.ts`) : seulement l'urgent (nouvelles demandes et commandes,
  annulations, décisions sur le compte).

Règles :

- seuls les comptes professionnels sont concernés ; chauffeurs, livreurs, messages et tâches d'administration ne sont pas relayés ;
- l'e-mail part seulement vers une adresse vérifiée, le SMS seulement vers un numéro vérifié ;
- chaque canal est actif par défaut et peut être coupé dans Paramètres > Notifications (`GET/PUT /api/v1/me/pro/notification-channels`) ;
- un canal sans fournisseur configuré est affiché « en attente d'intégration » et n'envoie rien ;
- une notification n'est relayée qu'une fois (`notifications.relay_state`), et jamais plus d'une heure après sa création ;
- chaque envoi est journalisé dans `notification_deliveries` (envoyé ou échec), visible du professionnel (20 derniers).

Migration : `0032_nohivo_pro_notifications.sql` (ajouts seulement). Tests : `tests/nohivo-pro-notifications.mjs`
(serveur lancé avec `wrangler dev --test-scheduled`) et `src/worker/lib/proNotifications.test.ts`.
