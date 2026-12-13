// Portefeuille : recharge, paiement d'une intervention, versement au pro, commission, retrait, remboursement.
// Usage : PSQL_URL=postgresql://... node tests/wallet.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

// Identifiant d'un membre actif, obligatoire à l'inscription (l'administrateur principal créé par npm run admin:create).
const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
// Contact WhatsApp, obligatoire à l'inscription (un numéro différent à chaque compte).
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
const stamp = Date.now();

function client() {
  let cookie = "";
  return async (method, path, body) => {
    const headers = { Origin: BASE };
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (body !== undefined) { payload = JSON.stringify(body); headers["Content-Type"] = "application/json"; }
    const res = await fetch(BASE + "/api/v1" + path, { method, headers, body: payload });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const data = res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text();
    // Sign-up waits for the e-mail code: outside production the code comes back in devCode and is confirmed straight away.
    if (method === "POST" && path === "/auth/register" && res.status === 201 && data?.devCode) {
      const done = await fetch(BASE + "/api/v1/auth/verify-email/complete", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ identifier: data.email, code: data.devCode }) });
      const set2 = done.headers.get("set-cookie");
      if (set2) cookie = set2.split(";")[0];
      return { status: 201, data: { ...data, ...(await done.json()) } };
    }
    return { status: res.status, data };
  };
}
const step = (name) => console.log("  ok -", name);
const sqlRun = (q) => execSync(`psql "${PSQL}" -q -c "${q}"`);
const pro = client();
const cli = client();
const admin = client();

const cat = await cli("GET", "/ref/catalog?lang=fr");
const elec = cat.data.categories.flatMap((c) => c.trades).find((t) => t.slug === "electricien-batiment");
const douala = (await cli("GET", "/ref/countries/CM/cities")).data.cities.find((c) => c.slug === "douala");

let r = await pro("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Jean", lastName: "Eko", email: `jean${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id, accountType: "pro" });
assert.equal(r.status, 201);
r = await pro("PUT", "/me/pro", { displayName: "Jean Courant", kind: "artisan", headline: "Électricité", bio: "Bio", yearsExperience: 5, cityId: douala.id, lat: 4.05, lng: 9.7, travelRadiusKm: 10, offersHomeService: true, offersWorkshopService: false });
assert.equal(r.status, 200, JSON.stringify(r.data));
const slug = r.data.slug;
await pro("PUT", "/me/pro/trades", { trades: [{ tradeId: elec.id, isPrimary: true }] });
r = await pro("POST", "/me/pro/publish", { published: true });
// NOHIVO PRO : seuls les comptes approuvés reçoivent des commandes. Le parcours de vérification est testé dans nohivo-pro.mjs.
sqlRun(`UPDATE pro_profiles SET verification_status = 'approved' WHERE slug = '${slug}'`);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await cli("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Marie", lastName: "Ndi", email: `marie${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
assert.equal(r.status, 201);
r = await admin("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Fin", lastName: "Ance", email: `fin${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" });
sqlRun(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'fin${stamp}@exemple.cm'`);
r = await admin("GET", "/admin/wallet/summary");
assert.equal(r.status, 200);
step("comptes créés");

// Portefeuille vide en FCFA
r = await cli("GET", "/me/wallet");
assert.equal(r.status, 200);
assert.equal(r.data.currency, "XAF");
assert.equal(r.data.wallets[0].balanceMinor, 0);
assert.equal(r.data.canWithdraw, false);
step("portefeuille client créé en FCFA");
const fr = client();
r = await fr("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Luc", lastName: "Martin", email: `luc${stamp}@exemple.fr`, password: "motdepasse1", countryCode: "FR" });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await fr("GET", "/me/wallet");
assert.equal(r.data.currency, "EUR");
assert.equal(r.data.wallets[0].currency, "EUR");
assert.equal(r.data.wallets.length, 1);
step("client en France : portefeuille en euros");

sqlRun(`UPDATE countries SET collection_accounts = '[]'::jsonb WHERE code = 'CM'`);
// Recharge par Mobile Money : impossible tant qu'aucun numéro NOHIVO n'est configuré
r = await cli("POST", "/me/wallet/topups", { amountMinor: 50000, method: "mtn_momo", reference: `MP${stamp}` });
assert.equal(r.status, 422);
assert.equal(r.data.error, "topup_unavailable");
r = await admin("PUT", "/admin/wallet/accounts/CM", { accounts: [{ method: "mtn_momo", number: "+237 6 90 00 00 00", holder: "NOHIVO SARL" }] });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await cli("GET", "/me/wallet");
assert.equal(r.data.collectionAccounts[0].number, "+237 6 90 00 00 00");
r = await cli("POST", "/me/wallet/topups", { amountMinor: 50, method: "mtn_momo", reference: `MP${stamp}` });
assert.equal(r.data.error, "amount_too_small");
r = await cli("POST", "/me/wallet/topups", { amountMinor: 50000, method: "mtn_momo", payerPhone: "+237670000000", reference: `MP${stamp}` });
assert.equal(r.status, 201, JSON.stringify(r.data));
const topupId = r.data.topupId;
r = await cli("POST", "/me/wallet/topups", { amountMinor: 50000, method: "mtn_momo", reference: `MP${stamp}` });
assert.equal(r.data.error, "reference_already_used");
r = await cli("POST", "/me/wallet/topups", { amountMinor: 50000, method: "online" });
assert.equal(r.data.error, "topup_unavailable", "paiement en ligne inactif sans clé Notch Pay");
step("recharge déclarée, référence unique");

r = await cli("POST", `/admin/wallet/topups/${topupId}`, { action: "approve" });
assert.equal(r.status, 403);
r = await admin("GET", "/admin/wallet/topups");
assert.ok(r.data.topups.some((t) => t.id === topupId));
r = await admin("POST", `/admin/wallet/topups/${topupId}`, { action: "approve" });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await admin("POST", `/admin/wallet/topups/${topupId}`, { action: "approve" });
assert.equal(r.status, 409, "pas de double crédit");
r = await cli("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 50000);
assert.equal(r.data.transactions[0].kind, "topup");
step("recharge validée par la finance : 50 000 FCFA");

// Commission de test : 10 % de la prestation
const activeRules = execSync(`psql "${PSQL}" -qAtc "UPDATE commission_rules SET active = false WHERE country_code = 'CM' AND active RETURNING id"`).toString().trim().split("\n").filter(Boolean);
const testRule = execSync(`psql "${PSQL}" -qAtc "INSERT INTO commission_rules (country_code, flat_minor, percent_bp, currency_code) VALUES ('CM', 0, 1000, 'XAF') RETURNING id"`).toString().trim().split("\n")[0];
const restoreRules = () => {
  sqlRun(`UPDATE commission_rules SET active = false WHERE id = '${testRule}'`);
  if (activeRules.length) sqlRun(`UPDATE commission_rules SET active = true WHERE id IN (${activeRules.map((id) => `'${id}'`).join(",")})`);
};
process.on("exit", restoreRules);

// Intervention payée par le portefeuille
r = await cli("POST", "/requests", { proSlug: slug, tradeId: elec.id, location: "at_home", cityId: douala.id, address: "Akwa", title: "Prise à changer", description: "La prise du salon ne marche plus." });
assert.equal(r.status, 201, JSON.stringify(r.data));
const req1 = r.data.request?.id ?? r.data.id;
r = await pro("POST", `/requests/${req1}/accept`, { scheduledAt: "2027-03-01T10:00:00Z", priceMinor: 20000 });
assert.equal(r.status, 200, JSON.stringify(r.data));
let detail = (await cli("GET", `/requests/${req1}`)).data;
const b1 = detail.booking.id;
assert.equal(detail.booking.paymentState, "unpaid");
r = await pro("POST", `/bookings/${b1}/pay`);
assert.equal(r.status, 403, "seul le client paie");
r = await cli("POST", `/bookings/${b1}/pay`);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await cli("POST", `/bookings/${b1}/pay`);
assert.equal(r.data.error, "booking_not_payable", "pas de double paiement");
r = await cli("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 30000);
step("intervention payée : 20 000 FCFA retenus par NOHIVO");

r = await pro("POST", `/bookings/${b1}/complete`, { priceMinor: 25000 });
assert.equal(r.data.error, "price_locked_paid");
r = await pro("POST", `/bookings/${b1}/complete`, {});
assert.equal(r.status, 200);
r = await cli("POST", `/bookings/${b1}/confirm`);
assert.equal(r.status, 200);
r = await pro("GET", "/me/wallet");
assert.equal(r.data.canWithdraw, true);
assert.equal(r.data.wallets[0].balanceMinor, 18000, "20 000 versés moins 2 000 de commission");
assert.deepEqual(r.data.transactions.map((t) => t.kind).sort(), ["booking_earning", "commission"]);
detail = (await pro("GET", `/requests/${req1}`)).data;
assert.equal(detail.booking.commission.status, "paid");
assert.equal(detail.booking.paymentState, "released");
step("confirmation : 18 000 FCFA versés au pro, commission prélevée");

// Retrait du pro
r = await cli("POST", "/me/wallet/withdrawals", { amountMinor: 1000, currency: "XAF", method: "mtn_momo", accountNumber: "+237670000000", accountName: "Marie Ndi" });
assert.equal(r.status, 403, "retrait réservé aux pros");
r = await pro("POST", "/me/wallet/withdrawals", { amountMinor: 50000, currency: "XAF", method: "orange_money", accountNumber: "+237690000001", accountName: "Jean Eko" });
assert.equal(r.data.error, "insufficient_funds");
r = await pro("POST", "/me/wallet/withdrawals", { amountMinor: 8000, currency: "XAF", method: "orange_money", accountNumber: "+237690000001", accountName: "Jean Eko" });
assert.equal(r.status, 201, JSON.stringify(r.data));
const w1 = r.data.withdrawalId;
r = await pro("POST", "/me/wallet/withdrawals", { amountMinor: 10000, currency: "XAF", method: "mtn_momo", accountNumber: "+237670000001", accountName: "Jean Eko" });
assert.equal(r.status, 201);
const w2 = r.data.withdrawalId;
r = await pro("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 0);
assert.equal(r.data.wallets[0].pendingWithdrawalMinor, 18000);
r = await admin("POST", `/admin/wallet/withdrawals/${w1}`, { action: "paid" });
assert.equal(r.data.error, "reference_required");
r = await admin("POST", `/admin/wallet/withdrawals/${w1}`, { action: "paid", reference: "OM-778899" });
assert.equal(r.status, 200);
r = await admin("POST", `/admin/wallet/withdrawals/${w2}`, { action: "rejected", note: "Numéro au nom d'une autre personne" });
assert.equal(r.status, 200);
r = await pro("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 10000, "retrait refusé recrédité");
// Minimum de retrait des gains : 10 USD, convertis au taux du jour (environ 6 100 F).
r = await pro("POST", "/me/wallet/withdrawals", { amountMinor: 4000, currency: "XAF", method: "mtn_momo", accountNumber: "+237670000001", accountName: "Jean Eko" });
assert.equal(r.data.error, "withdrawal_below_threshold");
r = await pro("POST", "/me/wallet/withdrawals", { amountMinor: 7000, currency: "XAF", method: "mtn_momo", accountNumber: "+237670000001", accountName: "Jean Eko" });
r = await pro("POST", `/me/wallet/withdrawals/${r.data.withdrawalId}/cancel`);
assert.equal(r.status, 200);
r = await pro("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 10000);
step("retraits : envoyé, refusé (recrédité), annulé par le pro");

// Annulation après paiement : remboursement automatique
r = await cli("POST", "/requests", { proSlug: slug, tradeId: elec.id, location: "at_home", cityId: douala.id, address: "Akwa", title: "Lampe", description: "Installer une lampe au plafond." });
const req2 = r.data.request?.id ?? r.data.id;
await pro("POST", `/requests/${req2}/accept`, { scheduledAt: "2027-03-02T10:00:00Z", priceMinor: 30000 });
const b2 = (await cli("GET", `/requests/${req2}`)).data.booking.id;
r = await cli("POST", `/bookings/${b2}/pay`);
assert.equal(r.status, 200);
r = await cli("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 0);
r = await cli("POST", `/bookings/${b2}/pay`);
r = await pro("POST", `/bookings/${b2}/cancel`, { reason: "Indisponible ce jour-là" });
assert.equal(r.status, 200);
r = await cli("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 30000);
assert.equal(r.data.transactions[0].kind, "booking_refund");
step("annulation : client remboursé");

// Solde insuffisant
r = await cli("POST", "/requests", { proSlug: slug, tradeId: elec.id, location: "at_home", cityId: douala.id, address: "Akwa", title: "Tableau", description: "Refaire le tableau électrique." });
const req3 = r.data.request?.id ?? r.data.id;
await pro("POST", `/requests/${req3}/accept`, { scheduledAt: "2027-03-03T10:00:00Z", priceMinor: 90000 });
const b3 = (await cli("GET", `/requests/${req3}`)).data.booking.id;
r = await cli("POST", `/bookings/${b3}/pay`);
assert.equal(r.data.error, "insufficient_funds");
detail = (await cli("GET", `/requests/${req3}`)).data;
assert.equal(detail.booking.paymentState, "unpaid", "aucun changement si solde insuffisant");
step("solde insuffisant refusé sans effet");

// Réclamation tranchée en faveur du pro : versement
r = await cli("POST", "/requests", { proSlug: slug, tradeId: elec.id, location: "at_home", cityId: douala.id, address: "Akwa", title: "Interrupteur", description: "Changer un interrupteur." });
const req4 = r.data.request?.id ?? r.data.id;
await pro("POST", `/requests/${req4}/accept`, { scheduledAt: "2027-03-04T10:00:00Z", priceMinor: 10000 });
const b4 = (await cli("GET", `/requests/${req4}`)).data.booking.id;
await cli("POST", `/bookings/${b4}/pay`);
r = await cli("POST", `/bookings/${b4}/dispute`, { reason: "quality", description: "Le travail n'est pas terminé correctement." });
assert.equal(r.status, 201);
const disp = (await admin("GET", "/admin/disputes")).data.disputes.find((d) => d.bookingId === b4);
r = await admin("POST", `/admin/disputes/${disp.id}`, { status: "resolved", resolution: "Travail vérifié, conforme.", bookingOutcome: "confirmed" });
assert.equal(r.status, 200);
r = await pro("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 10000 + 9000);
step("réclamation tranchée : 9 000 FCFA versés au pro");

// Commissions dues payées avec le solde
sqlRun(`INSERT INTO commissions (booking_id, pro_id, amount_minor, currency_code) SELECT '${b3}', pro_id, 1500, 'XAF' FROM bookings WHERE id = '${b3}'`);
r = await pro("POST", "/me/wallet/pay-commissions", { currency: "XAF" });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.paid, 1);
r = await pro("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 17500);
step("commission due réglée avec le solde");

r = await admin("GET", "/admin/wallet/summary");
assert.ok(r.data.balances.some((b) => b.currency === "XAF"));
r = await admin("GET", "/admin/audit");
assert.ok(r.data.entries.some((e) => e.action === "wallet.withdrawal_paid"));
step("synthèse et journal d'audit");

// Grand livre cohérent : chaque compartiment de chaque portefeuille = somme de ses mouvements
const bucketSum = (b) => `(SELECT coalesce(sum(amount_minor),0) FROM wallet_transactions t WHERE t.wallet_id = w.id AND t.bucket = '${b}')`;
const check = execSync(`psql "${PSQL}" -Atc "SELECT count(*) FROM wallets w WHERE balance_minor <> ${bucketSum("main")} OR bonus_minor <> ${bucketSum("bonus")} OR commission_minor <> ${bucketSum("commission")}"`).toString().trim();
assert.equal(check, "0");
step("grand livre cohérent");
console.log("Portefeuille : tous les tests passent.");
