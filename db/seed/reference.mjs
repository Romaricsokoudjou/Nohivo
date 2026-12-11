// Données de référence internationales.

export const languages = [
  ["fr", "French", "Français"],
  ["en", "English", "English"],
];

// [code, nom, symbole, décimales]
export const currencies = [
  ["XAF", "Franc CFA (CEMAC)", "FCFA", 0],
  ["XOF", "Franc CFA (UEMOA)", "FCFA", 0],
  ["EUR", "Euro", "€", 2],
  ["USD", "Dollar américain", "$", 2],
  ["GBP", "Livre sterling", "£", 2],
  ["CAD", "Dollar canadien", "CA$", 2],
  ["CHF", "Franc suisse", "CHF", 2],
  ["NGN", "Naira", "₦", 2],
  ["GHS", "Cedi", "GH₵", 2],
  ["ZAR", "Rand", "R", 2],
  ["KES", "Shilling kényan", "KSh", 2],
  ["MAD", "Dirham marocain", "MAD", 2],
  ["CDF", "Franc congolais", "FC", 2],
  ["GNF", "Franc guinéen", "FG", 0],
  ["RWF", "Franc rwandais", "FRw", 0],
];

// [code, nom FR, nom EN, indicatif, devise, langue, fuseau, actif, lancé]
export const countries = [
  ["CM", "Cameroun", "Cameroon", "+237", "XAF", "fr", "Africa/Douala", true, true],
  ["GA", "Gabon", "Gabon", "+241", "XAF", "fr", "Africa/Libreville", true, false],
  ["CG", "Congo", "Congo", "+242", "XAF", "fr", "Africa/Brazzaville", true, false],
  ["TD", "Tchad", "Chad", "+235", "XAF", "fr", "Africa/Ndjamena", true, false],
  ["CF", "République centrafricaine", "Central African Republic", "+236", "XAF", "fr", "Africa/Bangui", true, false],
  ["GQ", "Guinée équatoriale", "Equatorial Guinea", "+240", "XAF", "fr", "Africa/Malabo", true, false],
  ["CI", "Côte d'Ivoire", "Côte d'Ivoire", "+225", "XOF", "fr", "Africa/Abidjan", true, false],
  ["SN", "Sénégal", "Senegal", "+221", "XOF", "fr", "Africa/Dakar", true, false],
  ["BJ", "Bénin", "Benin", "+229", "XOF", "fr", "Africa/Porto-Novo", true, false],
  ["TG", "Togo", "Togo", "+228", "XOF", "fr", "Africa/Lome", true, false],
  ["BF", "Burkina Faso", "Burkina Faso", "+226", "XOF", "fr", "Africa/Ouagadougou", true, false],
  ["ML", "Mali", "Mali", "+223", "XOF", "fr", "Africa/Bamako", true, false],
  ["NE", "Niger", "Niger", "+227", "XOF", "fr", "Africa/Niamey", true, false],
  ["GN", "Guinée", "Guinea", "+224", "GNF", "fr", "Africa/Conakry", true, false],
  ["CD", "République démocratique du Congo", "Democratic Republic of the Congo", "+243", "CDF", "fr", "Africa/Kinshasa", true, false],
  ["RW", "Rwanda", "Rwanda", "+250", "RWF", "fr", "Africa/Kigali", true, false],
  ["NG", "Nigeria", "Nigeria", "+234", "NGN", "en", "Africa/Lagos", true, false],
  ["GH", "Ghana", "Ghana", "+233", "GHS", "en", "Africa/Accra", true, false],
  ["ZA", "Afrique du Sud", "South Africa", "+27", "ZAR", "en", "Africa/Johannesburg", true, false],
  ["KE", "Kenya", "Kenya", "+254", "KES", "en", "Africa/Nairobi", true, false],
  ["MA", "Maroc", "Morocco", "+212", "MAD", "fr", "Africa/Casablanca", true, false],
  ["FR", "France", "France", "+33", "EUR", "fr", "Europe/Paris", true, false],
  ["BE", "Belgique", "Belgium", "+32", "EUR", "fr", "Europe/Brussels", true, false],
  ["CH", "Suisse", "Switzerland", "+41", "CHF", "fr", "Europe/Zurich", true, false],
  ["DE", "Allemagne", "Germany", "+49", "EUR", "en", "Europe/Berlin", true, false],
  ["IT", "Italie", "Italy", "+39", "EUR", "en", "Europe/Rome", true, false],
  ["ES", "Espagne", "Spain", "+34", "EUR", "en", "Europe/Madrid", true, false],
  ["GB", "Royaume-Uni", "United Kingdom", "+44", "GBP", "en", "Europe/London", true, false],
  ["US", "États-Unis", "United States", "+1", "USD", "en", "America/New_York", true, false],
  ["CA", "Canada", "Canada", "+1", "CAD", "fr", "America/Toronto", true, false],
];

// [pays, nom, slug, lat, lng, fuseau, actif]
export const cities = [
  ["CM", "Douala", "douala", 4.0511, 9.7679, "Africa/Douala", true],
  ["CM", "Yaoundé", "yaounde", 3.848, 11.5021, "Africa/Douala", true],
  ["CM", "Bafoussam", "bafoussam", 5.4778, 10.4176, "Africa/Douala", true],
  ["CM", "Bamenda", "bamenda", 5.9631, 10.1591, "Africa/Douala", true],
  ["CM", "Garoua", "garoua", 9.3017, 13.3921, "Africa/Douala", true],
  ["CM", "Maroua", "maroua", 10.5913, 14.3159, "Africa/Douala", true],
  ["CM", "Ngaoundéré", "ngaoundere", 7.3167, 13.5833, "Africa/Douala", true],
  ["CM", "Bertoua", "bertoua", 4.5772, 13.6846, "Africa/Douala", true],
  ["CM", "Ebolowa", "ebolowa", 2.9, 11.15, "Africa/Douala", true],
  ["CM", "Kribi", "kribi", 2.9395, 9.91, "Africa/Douala", true],
  ["CM", "Limbé", "limbe", 4.0167, 9.2, "Africa/Douala", true],
  ["CM", "Buea", "buea", 4.1527, 9.241, "Africa/Douala", true],
  ["CM", "Edéa", "edea", 3.8, 10.1333, "Africa/Douala", true],
  ["CM", "Nkongsamba", "nkongsamba", 4.9547, 9.9404, "Africa/Douala", true],
  ["CM", "Dschang", "dschang", 5.4444, 10.0533, "Africa/Douala", true],
  ["CM", "Kumba", "kumba", 4.6363, 9.4469, "Africa/Douala", true],
  ["GA", "Libreville", "libreville", 0.4162, 9.4673, "Africa/Libreville", true],
  ["CG", "Brazzaville", "brazzaville", -4.2634, 15.2429, "Africa/Brazzaville", true],
  ["CG", "Pointe-Noire", "pointe-noire", -4.7692, 11.8664, "Africa/Brazzaville", true],
  ["TD", "N'Djamena", "ndjamena", 12.1348, 15.0557, "Africa/Ndjamena", true],
  ["CF", "Bangui", "bangui", 4.3947, 18.5582, "Africa/Bangui", true],
  ["GQ", "Malabo", "malabo", 3.75, 8.7833, "Africa/Malabo", true],
  ["CI", "Abidjan", "abidjan", 5.36, -4.0083, "Africa/Abidjan", true],
  ["SN", "Dakar", "dakar", 14.7167, -17.4677, "Africa/Dakar", true],
  ["BJ", "Cotonou", "cotonou", 6.3703, 2.3912, "Africa/Porto-Novo", true],
  ["TG", "Lomé", "lome", 6.1319, 1.2228, "Africa/Lome", true],
  ["BF", "Ouagadougou", "ouagadougou", 12.3714, -1.5197, "Africa/Ouagadougou", true],
  ["ML", "Bamako", "bamako", 12.6392, -8.0029, "Africa/Bamako", true],
  ["NE", "Niamey", "niamey", 13.5116, 2.1254, "Africa/Niamey", true],
  ["GN", "Conakry", "conakry", 9.6412, -13.5784, "Africa/Conakry", true],
  ["CD", "Kinshasa", "kinshasa", -4.4419, 15.2663, "Africa/Kinshasa", true],
  ["RW", "Kigali", "kigali", -1.9441, 30.0619, "Africa/Kigali", true],
  ["NG", "Lagos", "lagos", 6.5244, 3.3792, "Africa/Lagos", true],
  ["NG", "Abuja", "abuja", 9.0765, 7.3986, "Africa/Lagos", true],
  ["GH", "Accra", "accra", 5.6037, -0.187, "Africa/Accra", true],
  ["ZA", "Johannesburg", "johannesburg", -26.2041, 28.0473, "Africa/Johannesburg", true],
  ["ZA", "Le Cap", "cape-town", -33.9249, 18.4241, "Africa/Johannesburg", true],
  ["KE", "Nairobi", "nairobi", -1.2921, 36.8219, "Africa/Nairobi", true],
  ["MA", "Casablanca", "casablanca", 33.5731, -7.5898, "Africa/Casablanca", true],
  ["FR", "Paris", "paris", 48.8566, 2.3522, "Europe/Paris", true],
  ["FR", "Lyon", "lyon", 45.764, 4.8357, "Europe/Paris", true],
  ["FR", "Marseille", "marseille", 43.2965, 5.3698, "Europe/Paris", true],
  ["BE", "Bruxelles", "bruxelles", 50.8503, 4.3517, "Europe/Brussels", true],
  ["CH", "Genève", "geneve", 46.2044, 6.1432, "Europe/Zurich", true],
  ["DE", "Berlin", "berlin", 52.52, 13.405, "Europe/Berlin", true],
  ["IT", "Rome", "rome", 41.9028, 12.4964, "Europe/Rome", true],
  ["ES", "Madrid", "madrid", 40.4168, -3.7038, "Europe/Madrid", true],
  ["GB", "Londres", "london", 51.5072, -0.1276, "Europe/London", true],
  ["US", "New York", "new-york", 40.7128, -74.006, "America/New_York", true],
  ["US", "Houston", "houston", 29.7604, -95.3698, "America/Chicago", true],
  ["US", "Los Angeles", "los-angeles", 34.0522, -118.2437, "America/Los_Angeles", true],
  ["CA", "Montréal", "montreal", 45.5019, -73.5674, "America/Toronto", true],
  ["CA", "Toronto", "toronto", 43.6532, -79.3832, "America/Toronto", true],
];

export const paymentMethods = {
  CM: ["mtn_momo", "orange_money", "cash"],
};

// Rôles d'administration et permissions.
export const adminPermissions = [
  ["users.read", "Consulter les utilisateurs"],
  ["users.manage", "Suspendre, réactiver ou désactiver des comptes"],
  ["pros.verify", "Vérifier les documents et valider les professionnels"],
  ["catalog.manage", "Gérer les catégories et les métiers"],
  ["geo.manage", "Gérer les pays, villes, devises et langues"],
  ["finance.read", "Consulter les commissions, paiements et revenus"],
  ["finance.manage", "Configurer les commissions et enregistrer les paiements"],
  ["bookings.read", "Suivre toutes les interventions"],
  ["disputes.manage", "Traiter les réclamations et litiges"],
  ["moderation.manage", "Gérer les avis et les signalements"],
  ["stats.read", "Consulter les statistiques"],
  ["audit.read", "Consulter le journal d'audit"],
  ["admins.manage", "Gérer les administrateurs et leurs rôles"],
  ["tasks.assign", "Confier des tâches à d'autres comptes administrateurs et suivre celles de l'équipe"],
  ["care.manage", "Gérer NOHIVO CARE : candidats, documents, formations, placements et incidents"],
];

export const adminRoles = [
  ["super_admin", "Super administrateur", "Accès complet à la plateforme", adminPermissions.map((p) => p[0])],
  ["moderator", "Modérateur", "Vérification des pros, avis et signalements", ["users.read", "pros.verify", "moderation.manage", "bookings.read", "stats.read", "care.manage"]],
  ["finance", "Finance", "Commissions, paiements et revenus", ["users.read", "finance.read", "finance.manage", "bookings.read", "stats.read"]],
  ["support", "Support", "Assistance aux utilisateurs et litiges", ["users.read", "bookings.read", "disputes.manage", "moderation.manage"]],
  ["catalog_manager", "Gestion du catalogue", "Métiers, pays et villes", ["catalog.manage", "geo.manage", "stats.read"]],
];

// Part NOHIVO sur les cours de langue, en points de base (1500 = 15 %).
export const lessonCommissionBp = 1500;

// Grille de test au Cameroun : frais de mise en relation en FCFA par catégorie.
export const commissionGridCM = {
  default: 1500,
  "electricite-energie": 2500,
  "plomberie-sanitaires": 2000,
  "climatisation-refrigeration": 2500,
  "telephonie-electronique": 1500,
  "informatique-technologies": 3000,
  "securite-surveillance": 3000,
  "batiment-construction": 5000,
  "automobile-transport": 2500,
  "pressing-textile": 1000,
  "beaute-soins": 1000,
  "maison-entretien": 1500,
  "couture-artisanat": 1000,
  "electromenager-equipements": 1500,
};

// Taux de départ (base EUR). La parité EUR/XAF et EUR/XOF est fixe.
export const initialRatesFromEUR = {
  EUR: 1,
  XAF: 655.957,
  XOF: 655.957,
};

// NOHIVO FLASH (livraison) et NOHIVO GO (transport) : grille de test au Cameroun, en FCFA.
// [service, vehicule, prise en charge, prix par km, minimum, part plateforme en points de base]
export const mobilityTariffsCM = [
  ["flash", "moto", 500, 150, 1000, 0],
  ["flash", "tricycle", 1000, 200, 2000, 0],
  ["flash", "car", 1500, 250, 2500, 0],
  ["flash", "van", 5000, 500, 10000, 0],
  ["go", "moto", 200, 100, 300, 0],
  ["go", "car", 1000, 250, 1500, 0],
];

// Abonnements de 30 jours des partenaires FLASH et GO au Cameroun, en FCFA : [formule, prix].
// Ils remplacent la part prélevée sur chaque course (part à 0 dans la grille ci-dessus).
export const partnerPlanPricesCM = [
  ["driver_car", 10000],
  ["driver_moto", 5000],
  ["delivery", 2500],
];
