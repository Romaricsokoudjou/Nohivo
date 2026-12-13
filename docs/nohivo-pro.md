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

## Déploiement

1. Sauvegarde : créer une branche Neon de la base de production.
2. Appliquer `db/migrations/0027_nohivo_pro_statuts.sql` (ajouts seulement : une valeur d'énumération, des colonnes).
3. Fusionner sur `main` : Cloudflare redéploie automatiquement.

Tests : `PSQL_URL=... node tests/nohivo-pro.mjs http://localhost:8787`.
