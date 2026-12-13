# NOHIVO ADMIN

Application officielle des administrateurs NOHIVO. Tout le contrôle et la gestion générale de la plateforme y sont
centralisés. Elle partage le Worker Cloudflare, la base Neon et les API de NOHIVO (préfixe `/api/v1/admin`) :
aucune base ni aucun service propres.

## Accès

- Web, ordinateur et téléphone : `https://nohivo.space/admin`. Installée depuis cette page, l'application s'appelle
  NOHIVO ADMIN (manifeste `public/admin.webmanifest`, icônes `public/icons/admin-*`) et s'ouvre sur
  `/admin?source=admin-app`.
- Connexion propre à l'application (`src/web/pages/admin/AdminLogin.tsx`). Un compte sans rôle administrateur est
  refusé (« Accès réservé aux administrateurs ») et n'est jamais renvoyé vers NOHIVO, NOHIVO PRO ou NOHIVO RIDE.
- Cadre propre (`src/web/pages/admin/AdminLayout.tsx`) : menu à gauche sur ordinateur, menu coulissant sur téléphone,
  sans l'en-tête, la barre du bas ni le pied de page des autres applications.
- Le menu est classé par domaine (Pilotage, Vérifications et contenus, Utilisateurs et territoires, Activité et
  litiges, Chauffeurs et livreurs, Finances, Contrôle) et ne montre que les écrans permis par le rôle du compte.

## Séparation des applications

- NOHIVO (clients), NOHIVO PRO et NOHIVO RIDE n'ont aucun lien, menu ni redirection vers l'administration.
- La connexion des autres applications n'envoie plus un administrateur vers `/admin`.
- Les droits restent vérifiés côté serveur, écran par écran (`admin_role_permissions`).
