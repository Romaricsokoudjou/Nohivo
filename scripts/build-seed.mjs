// Génère db/seed/seed.sql à partir des données de référence et du catalogue.
// Le script SQL produit est idempotent : il peut être rejoué sans créer de doublons.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { catalog, regulatedTrades } from "../db/seed/catalog.mjs";
import * as ref from "../db/seed/reference.mjs";

const q = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" || typeof v === "boolean" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const rows = (list) => list.map((r) => `(${r.map(q).join(",")})`).join(",\n");
const out = [];
const stmt = (s) => out.push(s.trim() + ";");

stmt(`INSERT INTO languages (code, name, native_name) VALUES\n${rows(ref.languages)}
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, native_name = EXCLUDED.native_name`);

stmt(`INSERT INTO currencies (code, name, symbol, minor_units) VALUES\n${rows(ref.currencies)}
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, symbol = EXCLUDED.symbol, minor_units = EXCLUDED.minor_units`);

stmt(`INSERT INTO countries (code, name_fr, name_en, phone_prefix, currency_code, default_language, timezone, active, launched, payment_methods)
SELECT code, name_fr, name_en, prefix, cur, lang, tz, active, launched, methods::jsonb FROM (VALUES\n${rows(
  ref.countries.map((c) => [...c, JSON.stringify(ref.paymentMethods[c[0]] ?? [])]),
)}) v(code, name_fr, name_en, prefix, cur, lang, tz, active, launched, methods)
ON CONFLICT (code) DO UPDATE SET name_fr = EXCLUDED.name_fr, name_en = EXCLUDED.name_en, phone_prefix = EXCLUDED.phone_prefix,
  currency_code = EXCLUDED.currency_code, default_language = EXCLUDED.default_language, timezone = EXCLUDED.timezone`);

stmt(`INSERT INTO cities (country_code, name, slug, location, timezone, active, launched)
SELECT cc, name, slug, ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography, tz, active,
       EXISTS (SELECT 1 FROM countries co WHERE co.code = cc AND co.launched) FROM (VALUES\n${rows(ref.cities)}) v(cc, name, slug, lat, lng, tz, active)
ON CONFLICT (country_code, slug) DO UPDATE SET name = EXCLUDED.name, location = EXCLUDED.location, timezone = EXCLUDED.timezone`);

stmt(`INSERT INTO exchange_rates (base, quote, rate, source) VALUES\n${rows(Object.entries(ref.initialRatesFromEUR).map(([c, r]) => ["EUR", c, r, "parity"]))}
ON CONFLICT (base, quote) DO NOTHING`);

stmt(`INSERT INTO categories (slug, icon, sort_order) VALUES\n${rows(catalog.map((c, i) => [c.slug, c.icon, i + 1]))}
ON CONFLICT (slug) DO UPDATE SET icon = EXCLUDED.icon`);

stmt(`INSERT INTO category_translations (category_id, language, name)
SELECT c.id, v.lang, v.name FROM (VALUES\n${rows(catalog.flatMap((c) => [[c.slug, "fr", c.fr], [c.slug, "en", c.en]]))}) v(slug, lang, name)
JOIN categories c ON c.slug = v.slug
ON CONFLICT (category_id, language) DO UPDATE SET name = EXCLUDED.name`);

const tradeRows = catalog.flatMap((c) => c.trades.map(([slug, fr, en, kw], i) => ({ cat: c.slug, slug, fr, en, kw: kw ?? null, order: i + 1 })));
stmt(`INSERT INTO trades (category_id, slug, sort_order, regulated)
SELECT c.id, v.slug, v.ord, v.reg FROM (VALUES\n${rows(tradeRows.map((t) => [t.cat, t.slug, t.order, regulatedTrades.has(t.slug)]))}) v(cat, slug, ord, reg)
JOIN categories c ON c.slug = v.cat
ON CONFLICT (slug) DO NOTHING`);

stmt(`INSERT INTO trade_translations (trade_id, language, name, keywords)
SELECT t.id, v.lang, v.name, v.kw FROM (VALUES\n${rows(tradeRows.flatMap((t) => [[t.slug, "fr", t.fr, t.kw], [t.slug, "en", t.en, null]]))}) v(slug, lang, name, kw)
JOIN trades t ON t.slug = v.slug
ON CONFLICT (trade_id, language) DO UPDATE SET name = EXCLUDED.name, keywords = EXCLUDED.keywords`);

stmt(`INSERT INTO admin_permissions (key, description) VALUES\n${rows(ref.adminPermissions)}
ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description`);

stmt(`INSERT INTO admin_roles (key, name, description) VALUES\n${rows(ref.adminRoles.map(([k, n, d]) => [k, n, d]))}
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description`);

stmt(`INSERT INTO admin_role_permissions (role_id, permission)
SELECT r.id, v.perm FROM (VALUES\n${rows(ref.adminRoles.flatMap(([k, , , perms]) => perms.map((p) => [k, p])))}) v(role, perm)
JOIN admin_roles r ON r.key = v.role
ON CONFLICT DO NOTHING`);

// Grille de test au Cameroun : une règle par défaut et une règle par catégorie.
stmt(`INSERT INTO commission_rules (country_code, flat_minor, currency_code)
SELECT 'CM', ${ref.commissionGridCM.default}, 'XAF'
WHERE NOT EXISTS (SELECT 1 FROM commission_rules WHERE country_code = 'CM' AND category_id IS NULL AND trade_id IS NULL AND location IS NULL)`);
stmt(`INSERT INTO commission_rules (country_code, category_id, flat_minor, currency_code)
SELECT 'CM', c.id, v.amount, 'XAF' FROM (VALUES\n${rows(Object.entries(ref.commissionGridCM).filter(([s]) => s !== "default"))}) v(slug, amount)
JOIN categories c ON c.slug = v.slug
WHERE NOT EXISTS (SELECT 1 FROM commission_rules r WHERE r.country_code = 'CM' AND r.category_id = c.id AND r.trade_id IS NULL AND r.location IS NULL)`);
// Cours de langue : 15 % du montant payé au professeur, dans chaque pays.
stmt(`INSERT INTO commission_rules (country_code, category_id, percent_bp, currency_code)
SELECT co.code, c.id, ${ref.lessonCommissionBp}, co.currency_code FROM countries co, categories c
WHERE c.slug = 'formation-langues'
  AND NOT EXISTS (SELECT 1 FROM commission_rules r WHERE r.country_code = co.code AND r.category_id = c.id AND r.trade_id IS NULL AND r.location IS NULL)`);

// NOHIVO FLASH et NOHIVO GO : grille de test au Cameroun.
stmt(`INSERT INTO mobility_tariffs (country_code, service, vehicle_type, base_minor, per_km_minor, min_minor, fee_bp, currency_code)
SELECT 'CM', v.service::mobility_service, v.vehicle::vehicle_type, v.base, v.km, v.min, v.fee, 'XAF' FROM (VALUES\n${rows(ref.mobilityTariffsCM)}) v(service, vehicle, base, km, min, fee)
WHERE NOT EXISTS (SELECT 1 FROM mobility_tariffs t WHERE t.country_code = 'CM' AND t.city_id IS NULL
  AND t.service = v.service::mobility_service AND t.vehicle_type = v.vehicle::vehicle_type)`);

// Prix de base des abonnements (voiture 25 USD, moto 15 USD, livraison 25 USD pour 30 jours), convertis dans la
// monnaie de chaque pays ; l'administration peut ensuite les changer, ou fixer un prix propre à un pays.
stmt(`INSERT INTO plan_base_prices (plan, price_minor, currency_code)
SELECT v.plan::partner_plan, v.price, 'USD' FROM (VALUES ('driver_car', 2500), ('driver_moto', 1500), ('delivery', 2500)) v(plan, price)
ON CONFLICT (plan) DO NOTHING`);

// Données posées par des migrations qui dépendent du catalogue ou des pays : sur une base neuve, les migrations
// passent avant ces données et n'insèrent rien. On rejoue ici les mêmes instructions (sans effet si déjà présentes).
const fromMigrations = [
  ["0008_boutique.sql", ['INSERT INTO "trades"', 'INSERT INTO "trade_translations"']],
  ["0012_nohivo_care.sql", ['INSERT INTO "care_terms"']],
];
for (const [file, starts] of fromMigrations) {
  const sql = readFileSync(fileURLToPath(new URL(`../db/migrations/${file}`, import.meta.url)), "utf8");
  const found = sql
    .split("--> statement-breakpoint")
    .map((s) => s.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim().replace(/;$/, ""))
    .filter((s) => starts.some((start) => s.startsWith(start)));
  if (found.length !== starts.length) throw new Error(`${file} : ${found.length} instruction(s) trouvée(s) sur ${starts.length}`);
  found.forEach((s) => stmt(s));
}

const target = fileURLToPath(new URL("../db/seed/seed.sql", import.meta.url));
writeFileSync(target, "-- Fichier généré par scripts/build-seed.mjs. Ne pas modifier à la main.\n" + out.join("\n\n") + "\n");
console.log(`${out.length} instructions écrites dans db/seed/seed.sql`);
