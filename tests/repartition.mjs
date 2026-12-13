// Paiement des courses par portefeuille : confirmation obligatoire du client, puis répartition
// client 3,5 % (bonus), parrain du professionnel 3,5 %, NOHIVO 13 %, professionnel 80 % ; espèces sans répartition ;
// recharge sans bonus ; retraits à partir de 10 USD ; litiges ; protection contre les doubles répartitions.
// Usage : PSQL_URL=postgres://... node tests/repartition.mjs http://localhost:8787
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

const INTERMEDIARY = process.env.INTERMEDIARY ?? "AD00001";
const WA = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const BASE = process.argv[2] ?? "http://localhost:8787";
const PSQL = process.env.PSQL_URL;
const stamp = Date.now();

let ipCounter = 10;
function client(ip = `10.40.${Math.floor(stamp / 1000) % 250}.${ipCounter++}`) {
  let cookie = "";
  return async (method, path, body, isForm = false) => {
    const headers = { Origin: BASE, "CF-Connecting-IP": ip };
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (isForm) payload = body;
    else if (body !== undefined) { payload = JSON.stringify(body); headers["Content-Type"] = "application/json"; }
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
const sql = (q) => execSync(`psql "${PSQL}" -q -t -A -c "${q}"`, { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();

const douala = (await client()("GET", "/ref/countries/CM/cities")).data.cities.find((c) => c.slug === "douala");
const akwa = { lat: 4.0511, lng: 9.7008 };
const bonapriso = { lat: 4.0296, lng: 9.6919 };

const admin = client();
const sponsor = client(); // parrain du chauffeur
const pro = client(); // chauffeur (voiture)
const pro2 = client(); // chauffeur sans parrain éligible
const cli = client(); // client
let r;
const email = (n) => `${n}.rp${stamp}@exemple.cm`;
async function register(who, first, intermediary = INTERMEDIARY) {
  r = await who("POST", "/auth/register", { intermediary, whatsapp: WA(), firstName: first, lastName: "Test", email: email(first.toLowerCase()), password: "motdepasse1", countryCode: "CM", cityId: douala.id });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return sql(`SELECT id FROM users WHERE email = '${email(first.toLowerCase())}'`);
}
const adminId = await register(admin, "Admin");
sql(`UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE id = '${adminId}'`);
assert.equal((await admin("POST", "/auth/login", { identifier: email("admin"), password: "motdepasse1" })).status, 200);
assert.equal((await admin("PUT", "/admin/finance/exchange-rates/USD", { rate: 1.08 })).status, 200);
const sponsorId = await register(sponsor, "Sabine");
sql(`UPDATE users SET activated_at = now() WHERE id = '${sponsorId}'`);
const sponsorCode = sql(`SELECT member_id FROM users WHERE id = '${sponsorId}'`);
const proId = await register(pro, "Paul", sponsorCode);
const pro2Id = await register(pro2, "Pierre");
const cliId = await register(cli, "Chloe");

// Tarif de test à Douala : toute course GO en voiture coûte exactement 5 000 F.
r = await admin("POST", "/admin/mobility/tariffs", { countryCode: "CM", cityId: douala.id, service: "go", vehicleType: "car", baseMinor: 5000, perKmMinor: 0, minMinor: 5000, feeBp: 0 });
assert.equal(r.status, 201, JSON.stringify(r.data));
const tariffId = r.data.tariff.id;

function credit(userId, amount) {
  const w = sql(`INSERT INTO wallets (user_id, currency_code, balance_minor) VALUES ('${userId}', 'XAF', ${amount})
    ON CONFLICT (user_id, currency_code) WHERE owner = 'user' DO UPDATE SET balance_minor = wallets.balance_minor + ${amount} RETURNING id`).split("\n")[0];
  const after = Number(sql(`SELECT balance_minor FROM wallets WHERE id = '${w}'`));
  sql(`INSERT INTO wallet_transactions (wallet_id, kind, amount_minor, balance_before_minor, balance_after_minor, note) VALUES ('${w}', 'adjustment', ${amount}, ${after - amount}, ${after}, 'Test')`);
}
async function makeDriver(who, userId, plate) {
  assert.equal((await who("PUT", "/mobility/courier", { residenceArea: "Akwa", referralCode: INTERMEDIARY, cityId: douala.id, vehicleType: "car", vehicleLabel: "Toyota", plate, offersFlash: false, offersGo: true })).status, 200);
  sql(`UPDATE couriers SET verification_status = 'approved', verified_at = now() WHERE user_id = '${userId}'`);
  sql(`UPDATE courier_vehicles v SET status = 'approved' FROM couriers co WHERE co.id = v.courier_id AND co.verification_status = 'approved' AND v.status IN ('draft', 'pending')`); // NOHIVO RIDE : le véhicule en service est validé avec le compte.
  credit(userId, 15200);
  r = await who("POST", "/mobility/courier/subscription");
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal((await who("POST", "/mobility/courier/availability", { available: true })).status, 200);
}
await makeDriver(pro, proId, `RP ${stamp % 10000} A`);
await makeDriver(pro2, pro2Id, `RP ${stamp % 10000} B`);
const wallet = async (who) => (await who("GET", "/me/wallet")).data.wallets.find((w) => w.currency === "XAF");
const platform = () => Number(sql(`SELECT coalesce((SELECT balance_minor FROM wallets WHERE owner = 'platform' AND currency_code = 'XAF'), 0)`));
step("parrain, chauffeur abonné (filleul du parrain), second chauffeur, client");

// 15. Recharge : aucun bonus, aucune commission.
sql(`UPDATE countries SET collection_accounts = '[{\\"method\\":\\"mtn_momo\\",\\"number\\":\\"670000000\\",\\"holder\\":\\"NOHIVO\\"}]'::jsonb WHERE code = 'CM'`);
r = await cli("POST", "/me/wallet/topups", { amountMinor: 30000, method: "mtn_momo", reference: `RP${stamp}` });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal((await admin("POST", `/admin/wallet/topups/${r.data.topupId}`, { action: "approve" })).status, 200);
let w = await wallet(cli);
assert.equal(w.balanceMinor, 30000);
assert.equal(w.bonusMinor, 0);
assert.equal(w.toppedUpMinor, 30000);
assert.equal((await wallet(sponsor))?.commissionMinor ?? 0, 0);
assert.equal(sql(`SELECT count(*) FROM referral_rewards WHERE source_user_id = '${cliId}'`), "0");
step("15. recharge de 30 000 F : ni bonus ni commission");

// Portefeuille insuffisant : commande refusée ; espèces : possible sans argent.
const order = (payment) => ({ service: "go", cityId: douala.id, vehicleType: "car", pickup: akwa, dropoff: bonapriso, pickupAddress: "Akwa", dropoffAddress: "Bonapriso", paymentMethod: payment });
r = await pro2("POST", "/mobility/rides", order("wallet"));
assert.equal(r.data.error, "insufficient_funds");
async function drive(driver, id) {
  assert.equal((await driver("POST", `/mobility/rides/${id}/accept`)).status, 200);
  assert.equal((await driver("POST", `/mobility/rides/${id}/start`)).status, 200);
  r = await driver("POST", `/mobility/rides/${id}/complete`, {});
  assert.equal(r.status, 200, JSON.stringify(r.data));
}

// 8 et 18. Course payée par portefeuille : rien n'est réparti avant la confirmation du client.
r = await cli("POST", "/mobility/rides", order("wallet"));
assert.equal(r.status, 201, JSON.stringify(r.data));
const ride1 = r.data.ride.id;
assert.equal((await wallet(cli)).balanceMinor, 25000, "montant réservé à la commande");
await drive(pro, ride1);
r = await cli("GET", `/mobility/rides/${ride1}`);
assert.equal(r.data.ride.paymentState, "held");
assert.ok(r.data.ride.paymentRequestedAt);
assert.equal(r.data.ride.settlement, null);
assert.equal(sql(`SELECT count(*) FROM notifications WHERE user_id = '${cliId}' AND type = 'ride.payment_request'`), "1");
assert.equal((await wallet(pro)).balanceMinor, 0, "le chauffeur n'a encore rien reçu");
// Le chauffeur ne peut pas valider lui-même.
assert.equal((await pro("POST", `/mobility/rides/${ride1}/confirm-payment`)).status, 403);
step("8 et 18. course payée par portefeuille : paiement demandé au client, rien de réparti avant sa confirmation");

// Refus par erreur, puis nouvelle demande du chauffeur.
assert.equal((await cli("POST", `/mobility/rides/${ride1}/decline-payment`, { reason: "Erreur" })).status, 200);
assert.equal(sql(`SELECT count(*) FROM notifications WHERE user_id = '${proId}' AND type = 'ride.payment_declined'`), "1");
r = await pro("POST", `/mobility/rides/${ride1}/request-payment`);
assert.equal(r.data.error, "payment_request_too_soon");
sql(`UPDATE rides SET payment_requested_at = now() - interval '2 minutes' WHERE id = '${ride1}'`);
assert.equal((await pro("POST", `/mobility/rides/${ride1}/request-payment`)).status, 200);
r = await cli("GET", `/mobility/rides/${ride1}`);
assert.equal(r.data.ride.paymentDeclinedAt, null);
assert.equal(r.data.ride.paymentRequestCount, 2);
assert.equal(sql(`SELECT count(*) FROM notifications WHERE user_id = '${cliId}' AND type = 'ride.payment_request'`), "2");
step("refus du client par erreur : le chauffeur redemande, la demande revient chez le client");

// 9 à 13. Confirmation : 5 000 F = 175 (client) + 175 (parrain) + 650 (NOHIVO) + 4 000 (chauffeur).
const platformBefore = platform();
r = await cli("POST", `/mobility/rides/${ride1}/confirm-payment`);
assert.equal(r.status, 200, JSON.stringify(r.data));
const ref1 = r.data.settlement.reference;
assert.match(ref1, /^REP\d{8}$/);
assert.equal(r.data.settlement.bonusMinor, 175);
w = await wallet(cli);
assert.equal(w.bonusMinor, 175);
assert.equal(w.balanceMinor, 25000);
assert.equal((await wallet(sponsor)).commissionMinor, 175);
assert.equal(platform() - platformBefore, 650);
assert.equal((await wallet(pro)).balanceMinor, 4000);
const st = sql(`SELECT client_minor || ',' || referrer_minor || ',' || platform_minor || ',' || pro_minor || ',' || total_minor || ',' || referrer_rule FROM ride_settlements WHERE ride_id = '${ride1}'`);
assert.equal(st, "175,175,650,4000,5000,referrer");
step(`9 à 13. confirmation ${ref1} : 175 F client, 175 F parrain, 650 F NOHIVO, 4 000 F chauffeur (100 %)`);

// 22. Jamais deux fois : nouvelle confirmation refusée, une seule répartition et une seule ligne par bénéficiaire.
r = await cli("POST", `/mobility/rides/${ride1}/confirm-payment`);
assert.equal(r.data.error, "payment_not_awaiting_confirmation");
assert.equal(sql(`SELECT count(*) FROM ride_settlements WHERE ride_id = '${ride1}'`), "1");
assert.equal(sql(`SELECT count(*) FROM wallet_transactions WHERE ride_id = '${ride1}' AND amount_minor > 0`), "4");
assert.throws(() => sql(`INSERT INTO ride_settlements (ride_id, currency_code, total_minor, client_bp, referrer_bp, platform_bp, pro_bp, client_minor, referrer_minor, platform_minor, pro_minor, client_id, pro_id, referrer_rule) VALUES ('${ride1}', 'XAF', 5000, 350, 350, 1300, 8000, 175, 175, 650, 4000, '${cliId}', '${proId}', 'referrer')`));
assert.throws(() => sql(`UPDATE ride_settlements SET pro_minor = 5000 WHERE ride_id = '${ride1}'`));
// Confirmations simultanées : une seule passe.
r = await cli("POST", "/mobility/rides", order("wallet"));
const ride2 = r.data.ride.id;
await drive(pro, ride2);
const results = await Promise.all(Array.from({ length: 6 }, () => cli("POST", `/mobility/rides/${ride2}/confirm-payment`)));
assert.equal(results.filter((x) => x.status === 200).length, 1, JSON.stringify(results.map((x) => x.status)));
assert.equal(sql(`SELECT count(*) FROM ride_settlements WHERE ride_id = '${ride2}'`), "1");
assert.equal((await wallet(pro)).balanceMinor, 8000);
step("22. double confirmation refusée, 6 confirmations simultanées : une seule répartition ; répartition non modifiable");

// Le bonus se dépense sur les commandes, jamais en retrait.
r = await cli("POST", "/me/wallet/withdrawals", { source: "earnings", amountMinor: 350, currency: "XAF", method: "mtn_momo", accountNumber: "670000000", accountName: "Chloe" });
assert.equal(r.status, 403);
r = await cli("GET", "/me/wallet");
w = r.data.wallets.find((x) => x.currency === "XAF");
assert.equal(w.bonusEarnedMinor, 350);
assert.equal(w.spentMinor, 10000);
assert.equal(r.data.referral.bonusRateBp, 350);
step("portefeuille client : rechargé, bonus reçus, dépenses et solde séparés");

// 14. Espèces : aucune demande de paiement, aucune répartition, aucun bonus ni commission.
r = await cli("POST", "/mobility/rides", order("cash"));
const cashRide = r.data.ride.id;
await drive(pro, cashRide);
r = await cli("GET", `/mobility/rides/${cashRide}`);
assert.equal(r.data.ride.paymentMethod, "cash");
assert.equal(r.data.ride.paymentRequestedAt, null);
assert.equal(r.data.ride.priceMinor, 5000);
assert.equal(sql(`SELECT count(*) FROM wallet_transactions WHERE ride_id = '${cashRide}'`), "0");
assert.equal(sql(`SELECT count(*) FROM ride_settlements WHERE ride_id = '${cashRide}'`), "0");
assert.equal((await cli("POST", `/mobility/rides/${cashRide}/confirm-payment`)).data.error, "payment_not_awaiting_confirmation");
step("14. course en espèces : mode et montant enregistrés, aucune répartition, aucun bonus");

// Litige en espèces : le client dit avoir payé, le chauffeur conteste ; l'administration tranche.
const form = new FormData();
form.append("reason", "J'ai payé 5 000 F en espèces au chauffeur.");
form.append("files", new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" }), "recu.png");
r = await cli("POST", `/mobility/rides/${cashRide}/disputes`, form, true);
assert.equal(r.status, 201, JSON.stringify(r.data));
const disp1 = r.data.dispute;
assert.match(disp1.reference, /^LIT\d{6}$/);
const form2 = new FormData();
form2.append("reason", "Deuxième signalement");
assert.equal((await pro("POST", `/mobility/rides/${cashRide}/disputes`, form2, true)).data.error, "dispute_already_open");
r = await admin("GET", `/admin/mobility/disputes/${disp1.id}`);
assert.equal(r.data.ride.priceMinor, 5000);
assert.equal(r.data.files.length, 1);
assert.equal((await pro("POST", `/admin/mobility/disputes/${disp1.id}`, { action: "cash_paid", note: "x" })).status, 403);
assert.equal((await admin("POST", `/admin/mobility/disputes/${disp1.id}`, { action: "release", note: "Mauvais choix" })).data.error, "dispute_action_invalid");
assert.equal((await admin("POST", `/admin/mobility/disputes/${disp1.id}`, { action: "cash_paid", note: "Reçu vérifié, paiement établi." })).status, 200);
step(`litige en espèces ${disp1.reference} : preuve jointe, référence, décision de l'administration tracée`);

// Litige sur un paiement par portefeuille resté en attente : l'administration confirme pour le client.
r = await cli("POST", "/mobility/rides", order("wallet"));
const ride3 = r.data.ride.id;
await drive(pro, ride3);
await cli("POST", `/mobility/rides/${ride3}/decline-payment`, {});
const f3 = new FormData();
f3.append("reason", "Le client refuse de confirmer alors que la course a eu lieu.");
r = await pro("POST", `/mobility/rides/${ride3}/disputes`, f3, true);
assert.equal(r.status, 201);
assert.equal((await admin("POST", `/admin/mobility/disputes/${r.data.dispute.id}`, { action: "release", note: "Course confirmée par le GPS et le client au téléphone." })).status, 200);
assert.equal(sql(`SELECT confirmed_by FROM ride_settlements WHERE ride_id = '${ride3}'`), adminId);
assert.equal((await wallet(pro)).balanceMinor, 12000);
step("litige sur paiement en attente : répartition déclenchée par l'administration, une seule fois");

// 16 et 17. Retraits : en dessous de 10 USD (6 100 F) refusé, au-dessus accepté.
r = await pro("GET", "/me/wallet");
assert.equal(r.data.earningsThresholds.XAF, 6100);
r = await pro("POST", "/me/wallet/withdrawals", { source: "earnings", amountMinor: 6000, currency: "XAF", method: "mtn_momo", accountNumber: "670000001", accountName: "Paul Test" });
assert.equal(r.data.error, "withdrawal_below_threshold");
r = await pro("POST", "/me/wallet/withdrawals", { source: "earnings", amountMinor: 6100, currency: "XAF", method: "mtn_momo", accountNumber: "670000001", accountName: "Paul Test" });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal((await wallet(pro)).balanceMinor, 12000 - 6100);
// Un abonnement expiré n'empêche pas de retirer.
sql(`UPDATE courier_subscriptions SET ends_at = now() - interval '1 minute' WHERE courier_id = (SELECT id FROM couriers WHERE user_id = '${proId}')`);
r = await pro("POST", "/me/wallet/withdrawals", { source: "earnings", amountMinor: 1000, currency: "XAF", method: "mtn_momo", accountNumber: "670000001", accountName: "Paul Test" });
assert.equal(r.data.error, "withdrawal_below_threshold");
credit(proId, 1000);
r = await pro("POST", "/me/wallet/withdrawals", { source: "earnings", amountMinor: 6900, currency: "XAF", method: "mtn_momo", accountNumber: "670000001", accountName: "Paul Test" });
assert.equal(r.status, 201, "retrait possible avec un abonnement expiré");
sql(`UPDATE courier_subscriptions SET ends_at = now() + interval '30 days' WHERE courier_id = (SELECT id FROM couriers WHERE user_id = '${proId}')`);
step("16 et 17. retrait de 6 000 F refusé (moins de 10 USD), 6 100 F accepté ; possible même abonnement expiré");

// Sans parrain éligible : la part du parrain suit la règle réglée (NOHIVO par défaut, ou le professionnel).
sql(`UPDATE referrals SET status = 'blocked', blocked_reason = 'Test' WHERE referee_id = '${pro2Id}'`);
credit(cliId, 10000);
r = await cli("POST", "/mobility/rides", order("wallet"));
const ride4 = r.data.ride.id;
await drive(pro2, ride4);
let before = platform();
assert.equal((await cli("POST", `/mobility/rides/${ride4}/confirm-payment`)).status, 200);
assert.equal(platform() - before, 825);
assert.equal((await wallet(pro2)).balanceMinor, 4000);
assert.equal(sql(`SELECT referrer_rule || ',' || coalesce(referrer_id::text, '-') FROM ride_settlements WHERE ride_id = '${ride4}'`), "platform,-");
assert.equal((await admin("PUT", "/admin/finance/settings/payment_split", { value: { clientBp: 350, referrerBp: 350, platformBp: 1300, proBp: 8100, noReferrer: "pro" } })).status, 422);
assert.equal((await admin("PUT", "/admin/finance/settings/payment_split", { value: { clientBp: 350, referrerBp: 350, platformBp: 1300, proBp: 8000, noReferrer: "pro" } })).status, 200);
r = await cli("POST", "/mobility/rides", order("wallet"));
const ride5 = r.data.ride.id;
await drive(pro2, ride5);
before = platform();
assert.equal((await cli("POST", `/mobility/rides/${ride5}/confirm-payment`)).status, 200);
assert.equal(platform() - before, 650);
assert.equal((await wallet(pro2)).balanceMinor, 4000 + 4175);
assert.equal((await admin("PUT", "/admin/finance/settings/payment_split", { value: { clientBp: 350, referrerBp: 350, platformBp: 1300, proBp: 8000, noReferrer: "platform" } })).status, 200);
assert.ok(Number(sql(`SELECT count(*) FROM audit_logs WHERE action = 'finance.setting_updated' AND entity_id = 'payment_split'`)) >= 2);
step("sans parrain éligible : 3,5 % à NOHIVO ou au chauffeur selon la règle ; total différent de 100 % refusé");

// Remboursement : seulement tant que le paiement est en attente.
assert.equal((await admin("POST", `/admin/mobility/rides/${ride1}/refund`, { reason: "Essai" })).data.error, "ride_not_refundable");
r = await admin("GET", "/admin/finance/platform-wallet");
assert.ok(r.data.wallets.some((x) => x.currency === "XAF" && x.balanceMinor >= 650 * 3));
const shares = r.data.entries.filter((x) => x.kind === "platform_share");
assert.ok(shares.length >= 3 && shares.every((x) => /^REP/.test(x.reference)));
// Chaque compartiment égal à la somme de ses lignes, NOHIVO compris.
const bucketSum = (b) => `(SELECT coalesce(sum(amount_minor),0) FROM wallet_transactions t WHERE t.wallet_id = w.id AND t.bucket = '${b}')`;
assert.equal(sql(`SELECT count(*) FROM wallets w WHERE balance_minor <> ${bucketSum("main")} OR bonus_minor <> ${bucketSum("bonus")} OR commission_minor <> ${bucketSum("commission")}`), "0");
step("paiement confirmé = définitif ; portefeuille NOHIVO et soldes cohérents avec le journal");

await admin("PATCH", `/admin/mobility/tariffs/${tariffId}`, { active: false });
console.log("Répartition des paiements : tous les tests passent.");
