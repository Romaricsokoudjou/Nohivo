// Parrainage (chauffeurs 5 % des abonnements), bonus client et commission du parrain du chauffeur (3,5 % chacun) sur les
// courses et livraisons payées avec le portefeuille et confirmées, compartiments du portefeuille, retrait des commissions
// (seuil de 30 $), historique et contrôle administrateur.
// Usage : PSQL_URL=postgresql://... node tests/referrals.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

// Identifiant d'un membre actif, obligatoire à l'inscription (l'administrateur principal créé par npm run admin:create).
const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
// Contact WhatsApp, obligatoire à l'inscription (un numéro différent à chaque compte).
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
const stamp = Date.now();

// Chaque compte arrive d'une adresse réseau différente, comme dans la vraie vie.
let ipCounter = 10;
function client(ip = `10.20.${Math.floor(stamp / 1000) % 250}.${ipCounter++}`) {
  let cookie = "";
  return async (method, path, body) => {
    const headers = { Origin: BASE, "CF-Connecting-IP": ip };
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
const sqlRun = (q) => execSync(`psql "${PSQL}" -q -v ON_ERROR_STOP=1 -c "${q}"`, { stdio: ["ignore", "pipe", "pipe"] });
const sqlValue = (q) => execSync(`psql "${PSQL}" -At -c "${q}"`).toString().trim();

const douala = (await client()("GET", "/ref/countries/CM/cities")).data.cities.find((c) => c.slug === "douala");
const akwa = { lat: 4.0511, lng: 9.7008 };
const bonapriso = { lat: 4.0296, lng: 9.6919 };

const admin = client();
const sponsor = client(); // utilisateur qui recommande NOHIVO
const friend = client(); // filleul utilisateur
const d1 = client(); // chauffeur parrain
const d2 = client(); // chauffeur filleul de d1
const d3 = client(); // chauffeur filleul de d2 (petit-filleul de d1)

async function register(who, first, extra = {}) {
  const r = await who("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: first, lastName: "Test", email: `${first.toLowerCase()}.p${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.user;
}

let r;
await register(admin, "Admin");
sqlRun(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'admin.p${stamp}@exemple.cm'`);
r = await admin("POST", "/auth/login", { identifier: `admin.p${stamp}@exemple.cm`, password: "motdepasse1" });
assert.equal(r.status, 200);
// Taux fixé pour le test : 1 EUR = 1,08 USD ; l'abonnement voiture de 25 USD coûte alors 15 200 F.
assert.equal((await admin("PUT", "/admin/finance/exchange-rates/USD", { rate: 1.08 })).status, 200);

// ---------- Codes et parrainage utilisateur ----------
await register(sponsor, "Sandrine");
r = await sponsor("GET", "/me/wallet");
const sponsorCode = r.data.referral.code;
assert.match(sponsorCode, /^UL\d{5,}$/);
assert.equal(r.data.referral.referees, 0);
step(`code personnel = identifiant de membre : ${sponsorCode}`);

const fabrice = { whatsapp: WA(), firstName: "Fabrice", lastName: "Test", email: `fabrice.p${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id };
r = await friend("POST", "/auth/register", { ...fabrice, intermediary: "UL99998" });
assert.equal(r.data.error, "intermediary_invalid");
// Tant que Sandrine n'a pas payé de première commande, son identifiant ne peut pas servir d'intermédiaire.
r = await friend("POST", "/auth/register", { ...fabrice, intermediary: sponsorCode });
assert.equal(r.data.error, "intermediary_invalid");
sqlRun(`UPDATE users SET activated_at = now() WHERE member_id = '${sponsorCode}'`);
await register(friend, "Fabrice", { intermediary: sponsorCode.toLowerCase() });
r = await sponsor("GET", "/me/wallet");
assert.equal(r.data.referral.referees, 1);
assert.equal(sqlValue(`SELECT count(*) FROM referrals WHERE program = 'user' AND code = '${sponsorCode}'`), "1");
step("identifiant inconnu ou inactif refusé, filleul utilisateur lié à son intermédiaire");

// ---------- Parrainage chauffeur ----------
const vehicle = (plate) => ({ residenceArea: "Akwa", referralCode: INTERMEDIARY, cityId: douala.id, vehicleType: "car", vehicleLabel: "Toyota Corolla grise", plate, offersFlash: true, offersGo: true });
await register(d1, "Didier");
r = await d1("PUT", "/mobility/courier", vehicle(`LT ${stamp % 10000} A`));
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await d1("GET", "/mobility/courier/referrals");
const d1Code = r.data.code;
assert.equal(r.data.referees.length, 0);

await register(d2, "Diane");
{
  const { referralCode: _unused, ...noCode } = vehicle(`LT ${stamp % 10000} B`);
  r = await d2("PUT", "/mobility/courier", noCode);
  assert.equal(r.data.error, "referral_code_required");
}
r = await d2("PUT", "/mobility/courier", { ...vehicle(`LT ${stamp % 10000} B`), referralCode: "ZZ99999" });
assert.equal(r.data.error, "referral_code_invalid");
const d2Code = sqlValue(`SELECT referral_code FROM users WHERE email = 'diane.p${stamp}@exemple.cm'`);
r = await d2("PUT", "/mobility/courier", { ...vehicle(`LT ${stamp % 10000} B`), referralCode: d2Code });
assert.equal(r.data.error, "referral_self");
r = await d2("PUT", "/mobility/courier", { ...vehicle(`LT ${stamp % 10000} B`), referralCode: d1Code });
assert.equal(r.status, 200, JSON.stringify(r.data));

await register(d3, "Dorine");
r = await d3("PUT", "/mobility/courier", { ...vehicle(`LT ${stamp % 10000} C`), referralCode: d2Code });
assert.equal(r.status, 200, JSON.stringify(r.data));
step("code obligatoire, code inconnu et auto-parrainage refusés");

// Filleul inscrit depuis la même adresse réseau que son parrain : lien signalé pour contrôle.
const twin = client(sqlValue(`SELECT ip FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = 'sandrine.p${stamp}@exemple.cm' LIMIT 1`));
await register(twin, "Jumeau", { intermediary: sponsorCode });
assert.equal(sqlValue(`SELECT flags::text FROM referrals r JOIN users u ON u.id = r.referee_id WHERE u.email = 'jumeau.p${stamp}@exemple.cm'`), "{same_ip}");
step("même adresse réseau que le parrain : lien signalé");

for (const n of ["didier", "diane", "dorine"]) {
  sqlRun(`UPDATE couriers SET verification_status = 'approved', verified_at = now() WHERE user_id = (SELECT id FROM users WHERE email = '${n}.p${stamp}@exemple.cm')`);
  sqlRun(`UPDATE courier_vehicles v SET status = 'approved' FROM couriers co WHERE co.id = v.courier_id AND co.verification_status = 'approved' AND v.status IN ('draft', 'pending')`); // NOHIVO RIDE : le véhicule en service est validé avec le compte.
}
const courierId = (n) => sqlValue(`SELECT co.id FROM couriers co JOIN users u ON u.id = co.user_id WHERE u.email = '${n}.p${stamp}@exemple.cm'`);

// Abonnement de d2 encaissé en espèces : d1 touche 5 % immédiatement ; d3 paie aussi mais d1 ne touche rien sur lui.
r = await admin("POST", `/admin/mobility/couriers/${courierId("diane")}/subscription`, { note: "Espèces agence Akwa" });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await admin("POST", `/admin/mobility/couriers/${courierId("dorine")}/subscription`, {});
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await d1("GET", "/me/wallet");
let w1 = r.data.wallets[0];
assert.equal(w1.commissionMinor, 760); // 5 % de 15 200 F
assert.equal(w1.balanceMinor, 0);
r = await d2("GET", "/me/wallet");
assert.equal(r.data.wallets[0].commissionMinor, 760); // d2 touche 5 % sur d3, son filleul direct
step("abonnement du filleul : 760 F (5 %) au parrain direct, rien au parrain du parrain");

r = await d1("GET", "/mobility/courier/referrals");
assert.equal(r.data.referees.length, 1);
const ref = r.data.referees[0];
assert.equal(ref.name, "Diane Test");
assert.equal(ref.partnerCode, d2Code);
assert.equal(ref.verification, "approved");
assert.equal(ref.earnedMinor, 760);
assert.ok(!r.data.referees.some((x) => x.name === "Dorine Test"));
step("« Mes chauffeurs parrainés » : filleul direct seul, avec statut et commissions");

// Le chauffeur d1 s'abonne et passe en ligne pour prendre des courses.
r = await admin("POST", `/admin/mobility/couriers/${courierId("didier")}/subscription`, {});
assert.equal(r.status, 201);
r = await d1("POST", "/mobility/courier/availability", { available: true });
assert.equal(r.status, 200, JSON.stringify(r.data));

// ---------- Bonus client de 3,5 % et commission de 3,5 % au parrain du chauffeur, après confirmation ----------
r = await friend("POST", "/me/wallet/topups", { amountMinor: 50000, method: "mtn_momo", reference: `MP${stamp}` });
if (r.status === 422) {
  sqlRun(`UPDATE countries SET collection_accounts = '[{\\"method\\":\\"mtn_momo\\",\\"number\\":\\"670000000\\",\\"holder\\":\\"NOHIVO\\"}]'::jsonb WHERE code = 'CM'`);
  r = await friend("POST", "/me/wallet/topups", { amountMinor: 50000, method: "mtn_momo", reference: `MP${stamp}` });
}
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await admin("POST", `/admin/wallet/topups/${r.data.topupId}`, { action: "approve" });
assert.equal(r.status, 200);
r = await friend("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 50000);
assert.equal(r.data.wallets[0].bonusMinor, 0);
assert.equal(sqlValue(`SELECT count(*) FROM referral_rewards rr JOIN users u ON u.id = rr.source_user_id WHERE u.email = 'fabrice.p${stamp}@exemple.cm'`), "0");
step("recharge de 50 000 F : aucun bonus ni commission");

const order = (service = "go") => ({
  service, cityId: douala.id, vehicleType: "car", pickup: akwa, dropoff: bonapriso, paymentMethod: "wallet",
  pickupAddress: "Akwa, rue Joss", dropoffAddress: "Bonapriso, rue Tokoto",
  ...(service === "flash" ? { packageDescription: "Colis", recipientName: "Marie Eto", recipientPhone: "+237699000000" } : {}),
});
r = await friend("POST", "/mobility/rides", order());
assert.equal(r.status, 201, JSON.stringify(r.data));
let rideId = r.data.ride.id;
r = await friend("GET", `/mobility/rides/${rideId}`);
const price = r.data.ride.priceMinor;
assert.equal(r.data.ride.paymentState, "held");
r = await friend("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 50000 - price);
r = await friend("POST", `/mobility/rides/${rideId}/cancel`, {});
assert.equal(r.status, 200);
r = await friend("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 50000);
assert.equal(sqlValue(`SELECT count(*) FROM referral_rewards WHERE source_id = '${rideId}'`), "0");
step(`course payée par portefeuille (${price} F) puis annulée : remboursée, aucun bonus`);

async function driveRide(id, confirm = true) {
  assert.equal((await d1("POST", `/mobility/rides/${id}/accept`)).status, 200);
  assert.equal((await d1("POST", `/mobility/rides/${id}/start`)).status, 200);
  sqlRun(`UPDATE rides SET started_at = now() - interval '15 minutes' WHERE id = '${id}'`);
  const code = sqlValue(`SELECT coalesce(delivery_code, '') FROM rides WHERE id = '${id}'`);
  const res = await d1("POST", `/mobility/rides/${id}/complete`, { code: code || undefined });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  if (confirm) assert.equal((await friend("POST", `/mobility/rides/${id}/confirm-payment`)).status, 200);
}
// Le parrain du chauffeur d1 est son intermédiaire (l'administrateur principal) : c'est lui qui touche les 3,5 %.
const d1Sponsor = sqlValue(`SELECT referrer_id FROM referrals r JOIN users u ON u.id = r.referee_id WHERE u.email = 'didier.p${stamp}@exemple.cm' AND r.program = 'user'`);
const commissionOf = (userId) => Number(sqlValue(`SELECT coalesce(sum(commission_minor), 0) FROM wallets WHERE user_id = '${userId}'`));
const d1SponsorBefore = commissionOf(d1Sponsor);

r = await friend("POST", "/mobility/rides", order());
rideId = r.data.ride.id;
await driveRide(rideId, false);
assert.equal((await d1("POST", `/mobility/rides/${rideId}/complete`, {})).status, 409);
r = await d1("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, 0, "rien avant la confirmation du client");
assert.equal((await friend("POST", `/mobility/rides/${rideId}/confirm-payment`)).status, 200);
const bonus = Math.floor(price * 0.035);
const commission = Math.floor(price * 0.035);
const platformShare = Math.floor(price * 0.13);
const d1Share = price - bonus - commission - platformShare;
r = await friend("GET", "/me/wallet");
assert.equal(r.data.wallets[0].bonusMinor, bonus);
assert.equal(r.data.wallets[0].balanceMinor, 50000 - price);
r = await d1("GET", "/me/wallet");
assert.equal(r.data.wallets[0].balanceMinor, d1Share);
assert.equal(commissionOf(d1Sponsor) - d1SponsorBefore, commission);
r = await sponsor("GET", "/me/wallet");
assert.equal(r.data.wallets[0].commissionMinor, 0, "le parrain du client ne touche rien sur la course");
assert.equal(sqlValue(`SELECT count(*) FROM wallet_transactions WHERE reward_id IN (SELECT id FROM referral_rewards WHERE source_id = '${rideId}')`), "2");
step(`course confirmée par le client : ${bonus} F de bonus, ${commission} F au parrain du chauffeur, ${d1Share} F au chauffeur`);

// Livraison payée d'abord avec le bonus.
r = await friend("POST", "/mobility/rides", order("flash"));
assert.equal(r.status, 201, JSON.stringify(r.data));
const flashId = r.data.ride.id;
r = await friend("GET", `/mobility/rides/${flashId}`);
const flashPrice = r.data.ride.priceMinor;
assert.equal(r.data.ride.bonusUsedMinor, bonus);
r = await friend("GET", "/me/wallet");
assert.equal(r.data.wallets[0].bonusMinor, 0);
assert.equal(r.data.wallets[0].balanceMinor, 50000 - price - (flashPrice - bonus));
await driveRide(flashId);
assert.equal(sqlValue(`SELECT amount_minor FROM referral_rewards WHERE source_id = '${flashId}' AND kind = 'delivery_bonus'`), String(Math.floor(flashPrice * 0.035)));
assert.equal(sqlValue(`SELECT beneficiary_id FROM referral_rewards WHERE source_id = '${flashId}' AND kind = 'user_referral'`), d1Sponsor);
step("livraison : bonus utilisé en premier, puis 3,5 % de bonus et 3,5 % au parrain du livreur");

// Remboursement : possible tant que le paiement attend la confirmation, impossible ensuite.
r = await friend("POST", "/mobility/rides", order());
const heldId = r.data.ride.id;
await driveRide(heldId, false);
r = await admin("POST", `/admin/mobility/rides/${heldId}/refund`, { reason: "Course contestée" });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(sqlValue(`SELECT count(*) FROM ride_settlements WHERE ride_id = '${heldId}'`), "0");
assert.equal((await admin("POST", `/admin/mobility/rides/${heldId}/refund`, { reason: "Deux fois" })).status, 409);
assert.equal((await admin("POST", `/admin/mobility/rides/${rideId}/refund`, { reason: "Après confirmation" })).data.error, "ride_not_refundable");
step("remboursement possible avant la confirmation, pas de double remboursement, paiement confirmé définitif");

// ---------- Historique ----------
r = await friend("GET", "/me/wallet/history");
assert.equal(r.status, 200);
const e = r.data.entries;
for (const x of e) {
  assert.ok(x.id && x.createdAt && x.category && x.currency && x.status, JSON.stringify(x));
  if (x.status === "completed") assert.equal(x.balanceAfterMinor - x.balanceBeforeMinor, x.amountMinor);
}
assert.ok(e.some((x) => x.category === "topup"));
assert.ok(e.some((x) => x.category === "ride_bonus" && x.counterparty === null && x.rateBp === 350));
assert.ok(e.some((x) => x.category === "ride_payment" && x.bucket === "main"));
assert.ok(e.some((x) => x.category === "delivery_payment" && x.bucket === "bonus"));
assert.ok(e.some((x) => x.category === "refund"));
r = await friend("GET", "/me/wallet/history?category=ride_bonus");
assert.ok(r.data.entries.length >= 1 && r.data.entries.every((x) => x.category === "ride_bonus"));
const today = new Date().toISOString().slice(0, 10);
r = await friend("GET", `/me/wallet/history?from=2000-01-01&to=2000-01-02`);
assert.equal(r.data.entries.length, 0);
r = await friend("GET", `/me/wallet/history?from=${today}&to=${today}`);
assert.ok(r.data.entries.length > 0);
assert.equal(sqlValue(`SELECT count(*) FROM referral_rewards WHERE kind = 'user_referral' AND beneficiary_id = '${d1Sponsor}' AND rate_bp = 350
  AND source_user_id = (SELECT id FROM users WHERE email = 'didier.p${stamp}@exemple.cm')`), "2");
step("historique : identifiant, date, type, montant, devise, contrepartie, origine, statut, soldes avant/après ; filtres");

// ---------- Retrait des commissions ----------
r = await d1("GET", "/me/wallet");
const threshold = r.data.commissionThresholds.XAF;
const d1Earnings = r.data.wallets[0].balanceMinor;
assert.ok(threshold >= 15000 && threshold <= 25000, String(threshold));
r = await d1("POST", "/me/wallet/withdrawals", { source: "commission", amountMinor: 500, currency: "XAF", method: "mtn_momo", accountNumber: "670000000", accountName: "Didier Test" });
assert.equal(r.data.error, "withdrawal_below_threshold");
const d1Id = sqlValue(`SELECT id FROM users WHERE email = 'didier.p${stamp}@exemple.cm'`);
r = await admin("POST", "/admin/finance/adjustments", { userId: d1Id, currency: "XAF", bucket: "commission", amountMinor: threshold, note: "Commissions reprises de l'ancien système" });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await admin("PUT", "/admin/finance/withdrawal-fees/CM", { feeBp: 100, feeFixedMinor: 0 });
assert.equal(r.status, 200);
r = await d1("GET", `/me/wallet/withdrawal-quote?amountMinor=${threshold}`);
assert.equal(r.data.feeMinor, Math.floor(threshold / 100));
r = await d1("POST", "/me/wallet/withdrawals", { source: "commission", amountMinor: threshold, currency: "XAF", method: "wave", accountNumber: "670000000", accountName: "Didier Test" });
assert.equal(r.data.error, "withdrawal_method_unavailable");
r = await d1("POST", "/me/wallet/withdrawals", { source: "commission", amountMinor: threshold, currency: "XAF", method: "mtn_momo", accountNumber: "670000000", accountName: "Didier Test" });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.netMinor, threshold - Math.floor(threshold / 100));
const wid = r.data.withdrawalId;
r = await d1("GET", "/me/wallet");
w1 = r.data.wallets[0];
assert.equal(w1.commissionMinor, 760);
assert.equal(w1.balanceMinor, d1Earnings); // les gains de course ne bougent pas
r = await admin("POST", `/admin/wallet/withdrawals/${wid}`, { action: "rejected", note: "Numéro incorrect" });
assert.equal(r.status, 200);
r = await d1("GET", "/me/wallet");
assert.equal(r.data.wallets[0].commissionMinor, 760 + threshold);
r = await friend("POST", "/me/wallet/withdrawals", { source: "earnings", amountMinor: 1000, currency: "XAF", method: "mtn_momo", accountNumber: "670000000", accountName: "Fabrice" });
assert.equal(r.data.error, "withdrawal_pro_only");
await admin("PUT", "/admin/finance/withdrawal-fees/CM", { feeBp: 0, feeFixedMinor: 0 });
step(`retrait des commissions : seuil ${threshold} F (30 $), frais et net affichés, moyens du pays, refus recrédité`);

// ---------- Journal infalsifiable et administration ----------
assert.throws(() => sqlRun(`UPDATE wallet_transactions SET amount_minor = 1 WHERE id = (SELECT id FROM wallet_transactions LIMIT 1)`));
assert.throws(() => sqlRun(`DELETE FROM wallet_transactions WHERE id = (SELECT id FROM wallet_transactions LIMIT 1)`));
assert.throws(() => sqlRun(`DELETE FROM audit_logs WHERE id = (SELECT id FROM audit_logs LIMIT 1)`));
const bucketSum = (b) => `(SELECT coalesce(sum(amount_minor),0) FROM wallet_transactions t WHERE t.wallet_id = w.id AND t.bucket = '${b}')`;
assert.equal(sqlValue(`SELECT count(*) FROM wallets w WHERE balance_minor <> ${bucketSum("main")} OR bonus_minor <> ${bucketSum("bonus")} OR commission_minor <> ${bucketSum("commission")}`), "0");
assert.equal(sqlValue(`SELECT count(*) FROM wallet_transactions WHERE balance_after_minor - balance_before_minor <> amount_minor`), "0");
step("journal financier et journal d'audit : aucune modification ni suppression possible ; chaque compartiment = somme de ses lignes");

r = await admin("GET", "/admin/finance/overview");
assert.equal(r.status, 200);
assert.equal(r.data.rates.user_referral, 350);
r = await admin("GET", `/admin/finance/referrals?q=${sponsorCode}`);
// La recherche trouve aussi le lien de Sandrine avec son propre intermédiaire ; ses filleuls sont 2.
assert.equal(r.data.referrals.filter((x) => x.referrerCode === sponsorCode).length, 2);
assert.ok(r.data.referrals.some((x) => x.refereeName === "Fabrice Test" && x.flags.length === 0));
assert.ok(r.data.referrals.some((x) => x.refereeName === "Jumeau Test" && x.flags.includes("same_ip")));
r = await admin("GET", "/admin/finance/referrals?flagged=1");
assert.ok(r.data.referrals.some((x) => x.refereeName === "Jumeau Test"));
r = await admin("GET", "/admin/finance/referrals?program=driver&q=Diane");
assert.ok(r.data.referrals.some((x) => x.referrerName === "Didier Test"));
r = await admin("GET", "/admin/finance/ledger?kind=driver_referral");
assert.ok(r.data.entries.length >= 2);
r = await fetch(`${BASE}/api/v1/admin/finance/ledger.csv?kind=ride_bonus`, { headers: { Origin: BASE } });
assert.equal(r.status, 401);
r = await admin("GET", "/admin/finance/ledger.csv?q=Fabrice");
assert.equal(r.status, 200);
assert.ok(r.data.includes("ride_bonus") && r.data.split("\n").length > 3);
r = await admin("GET", "/admin/finance/alerts");
assert.equal(r.status, 200);
r = await friend("GET", "/admin/finance/overview");
assert.equal(r.status, 403);
// Lien du chauffeur bloqué : plus aucune commission, la part revient à NOHIVO.
const linkId = sqlValue(`SELECT r.id FROM referrals r JOIN users u ON u.id = r.referee_id WHERE u.email = 'didier.p${stamp}@exemple.cm' AND r.program = 'user'`);
assert.equal((await admin("POST", `/admin/finance/referrals/${linkId}`, { action: "block", reason: "Comptes liés" })).status, 200);
r = await friend("POST", "/mobility/rides", order());
await driveRide(r.data.ride.id);
assert.equal(sqlValue(`SELECT count(*) FROM referral_rewards WHERE source_id = '${r.data.ride.id}' AND kind = 'user_referral'`), "0");
assert.equal(sqlValue(`SELECT referrer_rule FROM ride_settlements WHERE ride_id = '${r.data.ride.id}'`), "platform");
assert.ok(Number(sqlValue(`SELECT count(*) FROM audit_logs WHERE action IN ('referral.block', 'wallet.adjustment', 'ride.refunded', 'finance.report_exported')`)) >= 4);
step("administration : synthèse, parrains et filleuls, journal, export CSV, alertes, blocage tracé");

console.log("Parrainage, bonus et portefeuille : tous les tests passent.");
