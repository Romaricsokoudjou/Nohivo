// Cree (ou met a jour) un compte administrateur.
// Un nouveau compte recoit l'identifiant AD suivant (AD00001 pour le premier) ; il est actif d'office.
// Les identifiants sont lus uniquement depuis l'environnement, jamais depuis un fichier :
//   ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_FIRST_NAME (optionnel), ADMIN_LAST_NAME (optionnel),
//   ADMIN_ROLE (optionnel, super_admin par defaut), DATABASE_URL.
// Option --print-sql : affiche la requete SQL (avec le hash, jamais le mot de passe) au lieu de l'executer.
import { webcrypto as crypto } from "node:crypto";

const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD || "";
const firstName = process.env.ADMIN_FIRST_NAME || "Administrateur";
const lastName = process.env.ADMIN_LAST_NAME || "NOHIVO";
const role = process.env.ADMIN_ROLE || "super_admin";
const printOnly = process.argv.includes("--print-sql");

if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail("ADMIN_EMAIL manquant ou invalide.");
if (password.length < 8) fail("ADMIN_PASSWORD manquant (8 caracteres minimum).");

const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
const bits = new Uint8Array(
  await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256),
);
const hash = `pbkdf2_sha256$100000$${toHex(salt)}$${toHex(bits)}`;

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sql = `WITH r AS (SELECT id FROM admin_roles WHERE key = ${q(role)}),
existing AS (
  UPDATE users SET password_hash = ${q(hash)}, admin_role_id = (SELECT id FROM r), status = 'active',
    activated_at = coalesce(activated_at, now()), updated_at = now()
  WHERE lower(email) = ${q(email)} RETURNING id
),
created AS (
  INSERT INTO users (email, password_hash, first_name, last_name, country_code, city_id, language, email_verified_at, admin_role_id)
  SELECT ${q(email)}, ${q(hash)}, ${q(firstName)}, ${q(lastName)}, 'CM',
    (SELECT id FROM cities WHERE country_code = 'CM' AND slug = 'douala'), 'fr', now(), (SELECT id FROM r)
  WHERE NOT EXISTS (SELECT 1 FROM existing)
  RETURNING id
)
INSERT INTO user_roles (user_id, role)
SELECT id, 'client' FROM (SELECT id FROM existing UNION ALL SELECT id FROM created) t
ON CONFLICT DO NOTHING`;

if (printOnly) {
  console.log(sql + ";");
} else {
  if (!process.env.DATABASE_URL) fail("DATABASE_URL manquant.");
  const { default: postgres } = await import("postgres");
  const db = postgres(process.env.DATABASE_URL, { max: 1 });
  const found = await db`SELECT 1 FROM admin_roles WHERE key = ${role}`;
  if (!found.length) fail(`Role administrateur inconnu : ${role}`);
  await db.unsafe(sql);
  await db.end();
  console.log(`Compte administrateur pret : ${email} (${role})`);
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
