# NOHIVO

Le bon professionnel, partout dans le monde.

NOHIVO est une marketplace internationale qui met en relation les particuliers et les entreprises avec des professionnels, artisans, techniciens et prestataires de services. Premier marché : Cameroun (Douala).

## Architecture

- **Cloudflare Workers** : un seul Worker sert l'API (`/api/v1`, Hono) et l'application web (React, Vite, Tailwind) en fichiers statiques.
- **Neon Postgres** avec PostGIS, `pg_trgm` et `unaccent`, accédé via **Cloudflare Hyperdrive**. ORM : Drizzle.
- **Cloudflare R2** : bucket `nohivo-files` (`public/` pour les photos, `private/` pour les documents de vérification).
- **Cron** quotidien : mise à jour des taux de change.
- **Resend** (optionnel) : envoi des e-mails de vérification.

Montants stockés en unités mineures avec leur code ISO 4217, dates en UTC.

## Structure

```
src/worker/        API (routes, sessions, droits, base de données)
src/web/           Application React (pages client, pro, administration)
db/migrations/     Migrations SQL
db/seed/           Données de référence (pays, villes, devises, métiers, rôles, commissions)
scripts/           Migration, données de référence, création d'administrateur
tests/e2e.mjs      Tests de bout en bout de l'API
```

## Développement local

Prérequis : Node 22+, PostgreSQL 16+ avec PostGIS.

```bash
npm install
createdb nohivo
psql nohivo -c "create extension postgis; create extension pg_trgm; create extension unaccent"
export DATABASE_URL=postgresql://nohivo:nohivo@localhost/nohivo
npm run db:migrate
npm run db:seed
```

Fichier `.dev.vars` (non versionné) :

```
APP_ENV="development"
APP_URL="http://localhost:5173"
```

Lancer l'API et l'interface dans deux terminaux :

```bash
npm run dev:api   # Worker sur http://localhost:8787
npm run dev       # Interface sur http://localhost:5173
```

Tests de bout en bout (API lancée) :

```bash
PSQL_URL=$DATABASE_URL node tests/e2e.mjs http://localhost:8787
```

## Compte administrateur

Le mot de passe administrateur n'est jamais écrit dans le code ni dans un fichier. Il est fourni par variable d'environnement au moment de la création :

```bash
ADMIN_EMAIL=... ADMIN_PASSWORD=... ADMIN_FIRST_NAME=... ADMIN_LAST_NAME=... \
DATABASE_URL=... npm run admin:create
```

Le script crée le compte (ou met à jour son mot de passe s'il existe déjà) avec le rôle `super_admin`. `ADMIN_ROLE` permet de choisir un autre rôle : `moderator`, `finance`, `support`, `catalog_manager`.

## Déploiement sur Cloudflare

### Automatique (GitHub Actions)

Chaque push sur `main` lance `.github/workflows/deploy.yml` : création du bucket R2 et de la configuration Hyperdrive si besoin, migrations, build puis déploiement. Secrets GitHub requis :

- `CLOUDFLARE_API_TOKEN` : jeton « Edit Cloudflare Workers » complété du droit Account > Hyperdrive > Edit.
- `DATABASE_URL` : chaîne de connexion Neon.

R2 doit être activé une fois dans le tableau de bord Cloudflare.

### Manuel

1. Se connecter : `npx wrangler login`
2. Créer le bucket R2 : `npx wrangler r2 bucket create nohivo-files`
3. Créer la configuration Hyperdrive avec la chaîne de connexion Neon :
   `npx wrangler hyperdrive create nohivo-db --connection-string="postgresql://..."`
   puis reporter l'identifiant obtenu dans `wrangler.jsonc` (`hyperdrive[0].id`).
4. Ajuster `APP_URL` et `MAIL_FROM` dans `wrangler.jsonc`.
5. Facultatif, pour les e-mails : `npx wrangler secret put RESEND_API_KEY`
6. Déployer : `npm run deploy`

Les migrations et données de référence s'appliquent sur Neon avec `npm run db:migrate` et `npm run db:seed` (variable `DATABASE_URL` pointant vers Neon).

## Évolution du schéma

```bash
npm run db:generate   # génère la migration et corrige le type PostGIS
npm run db:migrate
```
