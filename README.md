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
tests/mobility.mjs Tests NOHIVO FLASH (livraison) et NOHIVO GO (transport)
tests/lessons.mjs  Parcours des cours de langue (professeur, validation, réservation à l'heure)
tests/shop.mjs     Boutique (appareils neufs vérifiés, photos fond blanc, garantie, commandes)
tests/identifiants.mjs Identifiants de membre, intermédiaire à l'inscription, activation
tests/care.mjs     NOHIVO CARE (candidature, vérifications, validation, placement, signalements)
tests/noms-images.mjs Noms limités, photo de profil, bannière, contact WhatsApp, changement d'e-mail
tests/abonnements.mjs Abonnements des professionnels (prix en USD convertis, rappels, expiration, renouvellement)
tests/repartition.mjs Paiement par portefeuille confirmé par le client, répartition 3,5/3,5/13/80, espèces, retraits, litiges
tests/avis-plaintes.mjs Évaluation des professionnels et plaintes contre un professionnel
tests/performances.mjs Passagers, classements, récompenses mensuelles, tableau de bord du modèle
tests/go-duree.mjs NOHIVO GO à la durée (prix par heure), sans destination, commande pour un proche, distance minimale
tests/lieux.mjs    Lieux NOHIVO GO : recherche tolérante aux fautes, propositions après une course, validation
tests/badge-bleu.mjs Badge bleu donné ou retiré par l'administration à n'importe quel compte
tests/place.mjs    NOHIVO PLACE (établissement créé par NOHIVO, recherche, réservation payée 15/85, annulations, versement, retrait)
tests/volets.mjs   Location de véhicules, immobilier et restaurants (annonces vérifiées, demandes, menu, commandes livrées par NOHIVO DELIVERY)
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
DATABASE_URL="postgresql://nohivo:nohivo@localhost:5432/nohivo"
```

Lancer l'API et l'interface dans deux terminaux :

```bash
npm run dev:api   # Worker sur http://localhost:8787
npm run dev       # Interface sur http://localhost:5173
```

Tests de bout en bout (API lancée). Sur une base neuve, créez d'abord l'administrateur principal (`npm run admin:create`, voir plus bas) : il reçoit l'identifiant AD00001, que les tests utilisent comme intermédiaire (autre identifiant actif : variable `INTERMEDIARY`).

```bash
PSQL_URL=$DATABASE_URL node tests/identifiants.mjs http://localhost:8787
PSQL_URL=$DATABASE_URL node tests/e2e.mjs http://localhost:8787
PSQL_URL=$DATABASE_URL node tests/lessons.mjs http://localhost:8787
PSQL_URL=$DATABASE_URL node tests/shop.mjs http://localhost:8787
```

## Identifiants de membre et intermédiaire

- Chaque compte reçoit un identifiant unique, attribué automatiquement et à la suite dans sa catégorie : `AD00001` (administrateur), `PR00001` (professionnel), `UL00001` (utilisateur). L'administrateur principal a `AD00001`.
- À l'inscription, le champ « Intermédiaire » est obligatoire : l'identifiant d'un membre actif. Son prénom et l'initiale de son nom s'affichent dès que l'identifiant est complet (20 recherches au plus par adresse réseau en 10 minutes). L'intermédiaire est aussi le parrain du programme utilisateur.
- Un nouveau compte est « En attente d'activation » jusqu'à sa première commande personnelle payée : course ou livraison terminée, achat en boutique reçu, ou prestation (service, cours) confirmée. Les administrateurs sont actifs d'office.
- L'identifiant sert aussi de code de parrainage (liens `?parrain=UL00001`).

## Compte administrateur

Le mot de passe administrateur n'est jamais écrit dans le code ni dans un fichier. Il est fourni par variable d'environnement au moment de la création :

```bash
ADMIN_EMAIL=... ADMIN_PASSWORD=... ADMIN_FIRST_NAME=... ADMIN_LAST_NAME=... \
DATABASE_URL=... npm run admin:create
```

Le script crée le compte (ou met à jour son mot de passe s'il existe déjà) avec le rôle `super_admin`. `ADMIN_ROLE` permet de choisir un autre rôle : `moderator`, `finance`, `support`, `catalog_manager`.

## Déploiement sur Cloudflare

### Intégration Git de Cloudflare (recommandé)

1. Tableau de bord Cloudflare > Workers & Pages > Create > Import a repository > dépôt `nohivo`.
2. Nom du Worker : `nohivo`. Build command : `npm run build`. Deploy command : `npx wrangler deploy`.
3. Après le premier déploiement : Worker `nohivo` > Settings > Variables and Secrets > Add, type **Secret**, nom `DATABASE_URL`, valeur : chaîne de connexion Neon.

Chaque push sur `main` redéploie ensuite le site. Les migrations s'appliquent avec `npm run db:migrate`.

Sans Hyperdrive, le Worker se connecte directement à Neon via `DATABASE_URL`. Sans bucket R2 (`FILES`), les fichiers sont conservés dans la table `stored_files`. Pour activer R2 plus tard : créer le bucket `nohivo-files` et ajouter dans `wrangler.jsonc` :

```json
"r2_buckets": [{ "binding": "FILES", "bucket_name": "nohivo-files" }]
```

### Appels audio et vidéo

Les appels passent en direct entre les deux téléphones (WebRTC). Le Durable Object `SignalHub` (déclaré dans `wrangler.jsonc`, créé automatiquement au déploiement) fait sonner l'appareil et transmet la mise en relation ; il sert aussi à afficher les nouveaux messages instantanément.

Sur certains réseaux mobiles, une connexion directe est impossible : il faut alors un relais TURN. Pour l'activer : tableau de bord Cloudflare > Realtime > TURN Server > Create, puis ajouter au Worker deux secrets `TURN_KEY_ID` et `TURN_KEY_API_TOKEN`. Les 1 000 premiers Go par mois sont gratuits. Sans ces secrets, les appels utilisent seulement STUN.

### Sonnerie des appels application fermée (notifications push)

Quand un utilisateur appelle, le téléphone du destinataire sonne et vibre même si NOHIVO est fermé ou l'écran verrouillé, grâce aux notifications push du web (Web Push, VAPID, chiffrement aes128gcm, sans service payant). Chaque utilisateur l'active une fois par appareil dans **Mon compte > Sonnerie des appels** (rappel dans l'espace pro), avec un bouton **Tester**.

- Fonctionne avec Chrome, Edge et Firefox (Android et ordinateur) et avec le site ajouté à l'écran d'accueil de l'iPhone (iOS 16.4 ou plus récent).
- Dans l'application Android (WebView Capacitor), les notifications push du web n'existent pas : l'appel y sonne quand l'application est ouverte. Une sonnerie application fermée dans l'APK demandera Firebase Cloud Messaging.
- La paire de clés VAPID est créée automatiquement au premier usage et gardée dans la table `platform_keys`. Pour la fixer soi-même : secrets `VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_KEY` (et `VAPID_SUBJECT`, par défaut `mailto:contact@nohivo.space`).
- Les appareils sont dans `push_subscriptions` (migration `0007_notifications_push.sql`) ; ceux que le service push déclare expirés sont supprimés automatiquement.

### GitHub Actions (manuel)

`.github/workflows/deploy.yml` (onglet Actions > Run workflow) crée si possible Hyperdrive et R2, applique les migrations et déploie. Secrets requis : `CLOUDFLARE_API_TOKEN` (modèle « Edit Cloudflare Workers ») et `DATABASE_URL`.

## Évolution du schéma

```bash
npm run db:generate   # génère la migration et corrige le type PostGIS
npm run db:migrate
```

## Portefeuille

Chaque utilisateur a un portefeuille dans la devise de son pays (FCFA au Cameroun, euro en France...). Tous les mouvements sont inscrits dans `wallet_transactions` avec le solde qui en résulte ; un solde ne peut jamais devenir négatif.

- **Recharge par transfert** : le client envoie l'argent sur un compte NOHIVO (Mobile Money ou banque) configuré par pays dans *Administration > Portefeuilles et retraits > Comptes de réception*, puis déclare la référence. La finance vérifie et crédite. Une même référence ne peut être déclarée qu'une fois.
- **Recharge en ligne (facultatif)** : avec le secret `NOTCHPAY_PUBLIC_KEY` sur le Worker, le client paie sur la page Notch Pay (Mobile Money, carte). Le statut est toujours relu auprès de Notch Pay avant de créditer. Webhook à déclarer chez Notch Pay : `https://<domaine>/api/v1/webhooks/notchpay`. `NOTCHPAY_CURRENCIES` (par défaut `XAF`) limite les devises concernées.
- **Paiement d'une intervention** : le client paie le prix convenu avec son solde. NOHIVO conserve le montant, puis le verse au professionnel quand le client confirme la fin de l'intervention, commission déduite automatiquement. Annulation : remboursement automatique. Réclamation : l'argent suit la décision de l'administrateur.
- **Retrait** : un professionnel demande à tout moment le retrait de tout ou partie de son solde. Le montant est mis de côté aussitôt ; l'administrateur envoie l'argent puis valide avec la référence, ou refuse (le montant est recrédité).

Tests : `PSQL_URL=$DATABASE_URL node tests/wallet.mjs http://localhost:8787`.

## Application iPhone et Android

NOHIVO s'installe comme une application sur iPhone (et Android) directement depuis le site, sans passer par l'App Store :

1. Ouvrir le site dans **Safari** sur l'iPhone.
2. Toucher le bouton **Partager**, puis **Sur l'écran d'accueil**.

L'application s'ouvre alors en plein écran avec son icône, une barre d'onglets en bas, la prise en compte de l'encoche et un écran hors ligne. Fichiers concernés : `public/manifest.webmanifest`, `public/sw.js` (cache des fichiers de l'application, jamais de l'API), `public/offline.html`, `public/icons/`, `src/web/components/MobileTabBar.tsx` et `src/web/components/InstallHint.tsx`.

Une publication sur l'App Store pourra se faire plus tard en enveloppant ce même site (Capacitor), avec un compte Apple Developer et un Mac équipé de Xcode. L'API accepte déjà les sessions par jeton Bearer pour les applications natives.

## NOHIVO FLASH et NOHIVO GO

- **FLASH** (`/flash`) : livraison de colis en ville. **GO** (`/go`) : transport de passagers en moto ou en voiture.
- Le client place le départ et l'arrivée sur une carte OpenStreetMap. Le prix est calculé par le serveur : prise en charge + prix au km (distance à vol d'oiseau x 1,3), jamais sous le minimum. Les tarifs sont réglables par pays et par ville dans l'administration (`/admin/tarifs-courses`).
- Livreurs et chauffeurs (`/partenaire`) : véhicule, plaque, documents. Ils ne reçoivent aucune course avant la validation de leur pièce d'identité et de leur permis par l'équipe (`/admin/livreurs`). Un changement de véhicule retire la vérification.
- Une course passe par : en attente, acceptée, en cours, terminée (ou annulée). Le premier partenaire en ligne qui accepte l'obtient. Pour une livraison, le livreur doit saisir le code de remise que détient le destinataire.
- Paiement en espèces au partenaire. La part NOHIVO (pourcentage du tarif) est suivie comme due puis encaissée (`/admin/courses`).
- Grille de test au Cameroun (FCFA) incluse dans la migration `0002_flash_go.sql`.
- Écran GO : carte plein écran sur téléphone, volet en bas (panneau à gauche sur ordinateur). Départ = position du téléphone, points choisis en déplaçant la carte sous une épingle, destinations récentes, commande « pour moi » ou « pour un proche » (nom et téléphone du passager).
- GO **à la durée** : un chauffeur réservé pour 1 à 12 heures, destination facultative. Prix = heures x prix par heure du tarif (colonne « Par heure (GO) » dans `/admin/tarifs-courses`). Sans prix par heure, l'option affiche « bientôt ». Migration `0018_course_a_la_duree.sql`.
- **Distance minimale** par tarif (colonne « Distance min. », même page) : une course « à la distance » plus courte est refusée (`trip_below_min_distance`) ; 0 = pas de minimum, 50 km au plus. Migration `0023_distance_minimale.sql`.
- **Recherche de lieux** (`GET /api/v1/places/search?q=&country=&lat=&lng=&wide=`) : suggestions dès 2 lettres, lieux NOHIVO (table `places`, migration `0019_lieux_nohivo.sql`) cherchés par trigrammes sans accents (fautes de frappe, autres noms, abréviations), puis résultats du fournisseur de cartes (`src/worker/lib/geocoder.ts`, aucun branché pour l'instant). Un nom tapé pour un point choisi sur la carte devient une proposition à valider dans `/admin/lieux` (droit `geo.manage`). Lieu introuvable : recherche élargie, point sur la carte, position actuelle, lien de position partagé (Google Maps, WhatsApp, OpenStreetMap, coordonnées).
- Chauffeur : carte A/B dans les offres, coordonnées GPS, boutons Google Maps et Waze vers le client puis vers la destination.
- **Geoapify** (choix actuel, gratuit, sans carte bancaire) : avec le secret `GEOAPIFY_API_KEY` sur le Worker, la recherche ajoute les résultats Geoapify (données OpenStreetMap) côté serveur, mis en cache 10 minutes. Offre gratuite : 3 000 crédits par jour, 1 crédit par requête d'autocomplétion. Mention « Powered by Geoapify · © OpenStreetMap » sous les résultats. Ignoré si la clé Google est enregistrée.
- **Google Maps** : avec le secret `GOOGLE_MAPS_BROWSER_KEY` sur le Worker, les cartes FLASH et GO passent sur Google Maps et la recherche ajoute les suggestions Google Places (API Places (New), depuis le navigateur, une session de facturation par recherche terminée par un choix ; seuls les champs `location` et `addressComponents` sont lus). Sans clé : OpenStreetMap et lieux NOHIVO seulement. Les conditions Google interdisent d'afficher ses résultats sur une autre carte. Dans Google Cloud : activer « Maps JavaScript API » et « Places API (New) », restreindre la clé aux sites `https://nohivo.space/*` et `https://www.nohivo.space/*` et à ces deux API, et mettre une alerte de budget.

```bash
PSQL_URL=$DATABASE_URL node tests/mobility.mjs http://localhost:8787
PSQL_URL=$DATABASE_URL node tests/go-duree.mjs http://localhost:8787
PSQL_URL=$DATABASE_URL node tests/lieux.mjs http://localhost:8787
PSQL_URL=$DATABASE_URL node tests/badge-bleu.mjs http://localhost:8787
```

### Abonnements des professionnels

- Trois formules de 30 jours : chauffeur de voiture (25 USD), conducteur de moto (15 USD), livraison (25 USD, tous les partenaires FLASH). Prix de base et durée réglables dans `/admin/abonnements-partenaires`, convertis dans la monnaie du pays au taux du jour (mis à jour chaque matin) ou au taux fixé à la main, arrondis à 100 F près pour le FCFA. Un pays peut avoir son propre prix (0 = gratuit).
- Une formule supérieure couvre les inférieures (moto < livraison < voiture) ; un partenaire qui propose plusieurs services paie la plus chère d'entre elles.
- La période commence à la minute du paiement (portefeuille, ou espèces enregistrées par l'équipe). Renouveler avant l'échéance ajoute la période à la suite (une seule d'avance).
- À la seconde de l'échéance : plus aucune commande proposée ni acceptable, passage hors ligne, statut INACTIF et badge rouge. Le compte, l'historique, les avis, les documents et le portefeuille restent, retraits compris.
- Tâche planifiée toutes les 10 minutes : rappels 48 h et 24 h avant l'échéance (réglables), puis avis d'expiration, dans l'application, par notification push et par e-mail, une seule fois chacun.
- Chaque changement de prix, de taux ou de réglage est inscrit au journal d'audit.

```bash
PSQL_URL=$DATABASE_URL node tests/abonnements.mjs http://localhost:8787
```

### Paiement des courses et répartition

- Avant de commander, le client choisit portefeuille ou espèces. Portefeuille : la commande n'est possible que si le solde couvre le prix ; le montant est réservé à la commande (annulation remboursée).
- À l'arrivée, le paiement est demandé au client (application et notification push). Rien n'est réparti avant qu'il confirme. S'il ne confirme pas, le professionnel peut redemander (au plus une fois par minute), jusqu'à la confirmation.
- À la confirmation, dans une seule transaction : client 3,5 % (bonus, utilisable pour payer, non retirable), parrain du professionnel 3,5 % (commission), NOHIVO 13 % (portefeuille NOHIVO), professionnel 80 % (disponible tout de suite). Montants entiers : chaque part est arrondie à l'unité inférieure, le professionnel reçoit le reste, le total fait toujours 100 %. Exemple : 5 000 F = 175 + 175 + 650 + 4 000.
- Parrain du professionnel : son parrain chauffeur s'il en a un, sinon son intermédiaire. Sans parrain éligible, la part va à NOHIVO ou au professionnel selon le réglage.
- Une répartition par course au plus (`ride_settlements`, référence `REP…`, lignes non modifiables). Un paiement confirmé est définitif ; le remboursement n'est possible que tant qu'il attend la confirmation.
- Espèces : mode et montant enregistrés, aucune demande de paiement, aucune répartition, aucun bonus ni commission. Une recharge ne donne jamais de bonus ni de commission.
- Litiges (`/admin/litiges-courses`) : le client ou le professionnel signale un problème de paiement avec photos ou reçus (référence `LIT…`) ; l'administration confirme le paiement, rembourse, constate les espèces payées ou non, ou classe sans suite. Décision tracée et envoyée aux deux parties.
- Retraits des gains à partir de 10 USD, des commissions à partir de 30 USD, convertis au taux du jour. Répartition, règle sans parrain et minimums réglables dans `/admin/repartition` (total de 100 % exigé), avec journal d'audit.

```bash
PSQL_URL=$DATABASE_URL node tests/repartition.mjs http://localhost:8787
```

### Avis et plaintes

- Après la course, le client note le professionnel (1 à 5 étoiles, commentaire), une seule fois par course ; la moyenne et les avis précédents sont visibles.
- Sous l'évaluation, le bouton « Porter plainte contre ce professionnel » ouvre un formulaire : motif, description, jusqu'à 3 photos ou documents (stockage privé). Le client reçoit une référence `PL…` et suit sa plainte dans `/mes-plaintes`.
- L'administration (`/admin/plaintes-professionnels`, droit `disputes.manage`) voit le client, le professionnel, la commande et les justificatifs, répond, classe la plainte fondée ou non fondée, note les mesures prises et peut avertir le professionnel. Historique des décisions non modifiable. Aucune suspension automatique.

```bash
PSQL_URL=$DATABASE_URL node tests/avis-plaintes.mjs http://localhost:8787
```

### Performances, classements et récompenses

- Ne comptent que les courses terminées payées en espèces, ou payées par portefeuille et confirmées par le client. Passagers = nombre de personnes de chaque course GO (1 si non précisé) ; une livraison compte comme course, sans passager.
- Objectif journalier réglable (10 passagers par défaut) : un jour où il est atteint compte pour les récompenses. Jours comptés à l'heure locale de la ville.
- Espace du professionnel : passagers du jour sur l'objectif, rang du jour, de la semaine et du mois dans son pays, satisfaction, récompenses reçues.
- Administration (`/admin/performances`) : classements, programmes de récompenses mensuelles (conditions : jours à l'objectif, passagers, courses, jours travaillés, note, nombre d'avis, plaintes fondées ; nombre de gagnants ; récompense en texte et montant facultatif), désignation des gagnants parmi les éligibles une fois le mois terminé, versement facultatif depuis le portefeuille NOHIVO. Aucun montant n'est fixé dans le code.
- Tableau de bord du modèle (`/admin/modele`) : abonnements actifs par formule, expirés, à renouveler, renouvellements et revenus ; paiements électroniques et en espèces, bonus, commissions, revenus NOHIVO, sommes versées aux professionnels, retraits ; liste des professionnels avec badge, disponibilité, courses, passagers, note, plaintes et gains.

```bash
PSQL_URL=$DATABASE_URL node tests/performances.mjs http://localhost:8787
```
## Cours de langue

- Tout professionnel, quel que soit son pays, ajoute une ou plusieurs langues depuis `/pro/langues` : langue maternelle ou non (niveau C2, C1 ou B2), tarif à l'heure libre, formats (en ligne, chez l'élève, chez le professeur).
- Questionnaire d'aptitude administrable (`/admin/langues/parametres`) : questions pour tous, pour les natifs ou pour les non natifs ; certaines réponses sont affichées aux clients.
- Documents exigés : pièce d'identité (celle du profil suffit), CV, et pour un non natif un certificat ou diplôme de langue.
- Une langue n'est visible des clients qu'après validation par l'administration (`/admin/langues`), avec le badge Natif ou Niveau.
- Le client choisit son professeur sur `/langues`, le format et le nombre d'heures : total = heures x tarif. La demande suit ensuite le parcours habituel (acceptation, cours terminés, confirmation, avis, commission).
- Migration `0006_cours_de_langue.sql`.

## NOHIVO CARE

Recrutement, vérification, formation et placement de personnel à domicile (ménagères, baby-sitters, aides à domicile, agents d'entretien, déménageurs, personnel polyvalent). NOHIVO agit comme une agence : le client fait une demande à NOHIVO, qui lui propose un professionnel validé.

- **Candidat** (`/care/candidater`) : profil, métiers, photo, pièces (stockées sous `private/care/`), références, puis envoi du dossier. Statuts : Candidat, En vérification, En formation, En attente de validation, Validé, Refusé, Suspendu.
- **Étapes obligatoires** : identité, justificatifs, références (au moins 2 confirmées), entretien, comportement, compétences, formation, puis validation finale. Pour un métier de garde d'enfants : extrait de casier judiciaire, 2 références en garde d'enfants confirmées et formation sécurité de l'enfant et premiers secours. Le serveur refuse la validation tant qu'une étape manque, et chaque étape exige ce sur quoi elle repose (pièce validée, entretien concluant, formation réussie).
- **Clients** (`/care`) : profils validés seulement, filtres par métier, ville et disponibilité. Jamais de nom de famille, téléphone, e-mail, adresse ni pièce. Les coordonnées sont échangées seulement quand le client accepte la proposition (période d'essai ou en poste). Avis après l'intervention, signalement d'un problème.
- **Sécurité** : un signalement « sécurité » du client d'un placement confirmé suspend aussitôt le professionnel (retiré de l'appli). L'équipe peut suspendre à tout moment ; une réintégration repasse par la validation finale. Une étape échouée retire la validation.
- **Administration** (`/admin/care`, droit `care.manage`, donné au super administrateur et au modérateur) : candidats, pièces (chaque ouverture est inscrite au journal d'audit), références, entretiens, formations, étapes, décision, demandes, placements, réclamations et incidents, métiers et conditions par pays.
- **Conditions** : les tarifs et les conditions de service se règlent par pays. Le texte de responsabilité livré est un **brouillon à faire relire par un juriste** ; tant qu'il commence par « BROUILLON », il n'est pas affiché aux clients.
- Migration `0012_nohivo_care.sql`.

```bash
PSQL_URL=$DATABASE_URL node tests/care.mjs http://localhost:8787
```

## Profil : noms, photos, bannières, WhatsApp et e-mail

- **Profil en lecture** : sur Mon compte, les informations s'affichent sans pouvoir être modifiées ; le bouton **Modifier** ouvre le formulaire, les boutons de photo et de bannière.
- **Contact WhatsApp** facultatif à l'inscription, avec l'indicatif choisi dans la liste de tous les pays (par défaut celui du pays du compte). Il faut au moins une adresse e-mail ou un numéro WhatsApp. Sans autre téléphone, le numéro sert aussi à se connecter, sauf si un autre compte se connecte déjà avec ce numéro (l'adresse e-mail devient alors obligatoire). Pour le rendre obligatoire : `WHATSAPP_REQUIRED` dans `src/web/lib/dialCodes.ts` et `whatsapp` dans `registerSchema` (`src/worker/routes/auth.ts`).
- **Adresse e-mail** : se change avec le mot de passe et un code envoyé à la nouvelle adresse ; l'ancienne adresse est prévenue.
- **Mot de passe oublié** (`/mot-de-passe-oublie`, lien sur la page de connexion) : un code à 6 chiffres, valable 15 minutes, est envoyé à l'adresse e-mail du compte (une demande par minute, 5 par heure). Avec le code, la personne choisit un nouveau mot de passe ; ses autres sessions sont fermées et elle est prévenue par e-mail. La réponse est la même pour une adresse sans compte. Un compte sans adresse e-mail ne peut pas utiliser cette page.

- **Utilisateur simple** : 3 changements de nom au plus sur 30 jours glissants.
- **Professionnel et entreprise** : après la saisie du nom, une correction est permise ; ensuite, un changement au plus tous les 30 jours. La règle couvre le nom de la personne, le nom affiché aux clients et le nom de l'entreprise (chacun a son compteur). Le nombre de corrections gratuites se règle dans `src/worker/lib/nameChanges.ts` (`PRO_FREE_CORRECTIONS`).
- Enregistrer le même nom ne compte pas. Quand le nom est bloqué, le champ indique la date du prochain changement possible.
- **Réinitialiser le nom** (administration > Utilisateurs, droit `users.manage`) : les changements passés ne comptent plus, le compte peut changer de nom tout de suite. L'action est inscrite au journal d'audit.
- **Photo de profil** pour tous les comptes (Mon compte). **Bannière** pour les professionnels et les entreprises ayant un profil : elle s'affiche en haut de la page publique, nette en bas et assombrie avec un léger flou vers le haut, et sert aussi de couverture sur les cartes de recherche.
- Images JPG, PNG ou WebP (contenu vérifié), photo 3 Mo et bannière 5 Mo au plus ; le navigateur les réduit avant l'envoi.
- Migration `0013_noms_photos_bannieres.sql`.

```bash
PSQL_URL=$DATABASE_URL node tests/noms-images.mjs http://localhost:8787
node tests/mot-de-passe.mjs http://localhost:8787
node tests/indicatifs.mjs http://localhost:8787
PSQL_URL=$DATABASE_URL node tests/verification-email.mjs http://localhost:8787
```

## Vérification de l'adresse e-mail

- L'adresse e-mail est obligatoire à l'inscription. Le compte ne s'ouvre qu'une fois le code à 6 chiffres reçu par e-mail saisi (valable 15 minutes, 5 essais, un nouveau code par minute et 5 par heure au plus).
- Un compte dont l'adresse n'est pas encore confirmée (créé avant ce changement) ne peut plus utiliser sa session : à la connexion, un code est envoyé et le compte s'ouvre une fois le code saisi. Les administrateurs ne sont pas concernés.
- La clé Resend doit être enregistrée dans Cloudflare comme **Secret** (`RESEND_API_KEY`), pas comme variable de build. `keep_vars` évite qu'un déploiement efface les variables ajoutées dans le tableau de bord.
