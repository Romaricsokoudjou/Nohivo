// Boutique : appareils neufs vérifiés par l'administration, garantie d'au moins 12 mois, commandes.
// Usage : PSQL_URL=$DATABASE_URL node tests/shop.mjs http://localhost:8787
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
  return async (method, path, body, isForm = false) => {
    const headers = { Origin: BASE };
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
// Petite image PNG valide (le contrôle du fond blanc est fait dans le navigateur, le serveur vérifie les mesures envoyées).
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==", "base64"));
const photo = (kind, whiteScore = 97, width = 1200, height = 1200) => {
  const fd = new FormData();
  fd.set("file", new File([png], `${kind}.png`, { type: "image/png" }));
  fd.set("kind", kind);
  fd.set("whiteScore", String(whiteScore));
  fd.set("width", String(width));
  fd.set("height", String(height));
  return fd;
};

const seller = client();
const buyer = client();
const admin = client();
const visitor = client();

const cities = await visitor("GET", "/ref/countries/CM/cities");
const douala = cities.data.cities.find((c) => c.slug === "douala");

let r = await visitor("GET", "/shop/meta");
assert.equal(r.status, 200);
assert.deepEqual(r.data.brands.map((b) => b.code), ["apple", "samsung"]);
assert.equal(r.data.minWarrantyMonths, 12);
assert.deepEqual(r.data.requiredPhotos, ["front", "back", "box"]);
step("marques Apple et Samsung, garantie minimale 12 mois, photos obligatoires");

// Vendeur
r = await seller("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Paul", lastName: "Ngando", email: `vendeur${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id, accountType: "pro" });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await seller("GET", "/me/shop");
assert.equal(r.data.profile, false);
r = await seller("PUT", "/me/pro", { displayName: `Ngando Mobile ${stamp}`, kind: "company", cityId: douala.id, offersHomeService: false, offersWorkshopService: true, workshopAddress: "Rue Joss, Akwa, Douala" });
assert.equal(r.status, 200, JSON.stringify(r.data));
const sellerSlug = r.data.slug;
const catalog = await visitor("GET", "/ref/catalog?lang=fr");
const saleTrade = catalog.data.categories.flatMap((c) => c.trades).find((t) => t.slug === "vente-appareils-neufs");
assert.ok(saleTrade, "métier de vente présent dans le catalogue");
r = await seller("PUT", "/me/pro/trades", { trades: [{ tradeId: saleTrade.id, isPrimary: true }] });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await seller("POST", "/me/pro/publish", { published: true });
assert.equal(r.status, 200, JSON.stringify(r.data));

const iphone = {
  category: "phone", brandCode: "apple", model: "iPhone 16 Pro",
  specs: { storage: "256GB", screen: 6.3, network: "5G", sim: "sim_esim", os: "ios", color: "Titane noir" },
  boxContents: "Téléphone, câble USB-C, documentation",
  description: "iPhone 16 Pro neuf, scellé, version internationale, débloqué tout opérateur.",
  serialNumber: "490154203237518",
  warrantyMonths: 12, warrantyType: "manufacturer",
  warrantyTerms: "Garantie constructeur Apple d'un an, couvrant les défauts de fabrication, hors casse et oxydation.",
  priceMinor: 850000, stock: 3, newSealedConfirmed: true,
};
r = await seller("POST", "/me/shop/products", { ...iphone, warrantyMonths: 6 });
assert.equal(r.status, 422);
r = await seller("POST", "/me/shop/products", { ...iphone, serialNumber: "490154203237519" });
assert.equal(r.data.error, "imei_invalid");
r = await seller("POST", "/me/shop/products", { ...iphone, specs: { ...iphone.specs, network: "3G" } });
assert.equal(r.data.error, "spec_invalid");
r = await seller("POST", "/me/shop/products", { ...iphone, description: "trop court" });
assert.equal(r.status, 422);
step("garantie de moins de 12 mois, IMEI faux, champ invalide et description trop courte refusés");

r = await seller("POST", "/me/shop/products", { ...iphone, specs: { storage: "256GB" }, newSealedConfirmed: false, serialNumber: null });
assert.equal(r.status, 201, JSON.stringify(r.data));
const productId = r.data.product.id;
r = await seller("POST", `/me/shop/products/${productId}/submit`);
assert.equal(r.status, 422);
for (const m of ["spec:screen", "spec:network", "spec:sim", "spec:os", "spec:color", "serial", "new_sealed", "photo:front", "photo:back", "photo:box", "seller_terms"]) {
  assert.ok(r.data.missing.includes(m), m);
}
step("envoi bloqué tant que la fiche, les photos et les conditions ne sont pas complètes");

r = await seller("PUT", `/me/shop/products/${productId}`, iphone);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await seller("POST", `/me/shop/products/${productId}/photos`, photo("front", 40), true);
assert.equal(r.data.error, "photo_not_white_background");
r = await seller("POST", `/me/shop/products/${productId}/photos`, photo("front", 97, 400, 400), true);
assert.equal(r.data.error, "photo_too_small");
for (const k of ["front", "back", "box"]) {
  r = await seller("POST", `/me/shop/products/${productId}/photos`, photo(k), true);
  assert.equal(r.status, 201, JSON.stringify(r.data));
}
step("photo sans fond blanc ou trop petite refusée, 3 photos sur fond blanc ajoutées");

const terms = {
  saleTerms: "Appareils neufs scellés, facture remise à chaque achat. Paiement à la remise de l'appareil en boutique ou à la livraison.",
  returnDays: 7, returnPolicy: "Retour accepté sous 7 jours si l'emballage n'a pas été ouvert.",
  warrantyService: "Prise en charge de la garantie en boutique, Rue Joss à Akwa, du lundi au samedi.",
  deliveryInfo: "Livraison à Douala sous 24 h, 2 000 FCFA.", pickup: true, delivery: true, paymentMethods: ["cash", "mobile_money"],
};
r = await seller("PUT", "/me/shop/seller", terms);
assert.equal(r.status, 422, "la charte doit être acceptée");
r = await seller("PUT", "/me/shop/seller", { ...terms, charterAccepted: true });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await seller("POST", `/me/shop/products/${productId}/submit`);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await seller("PUT", `/me/shop/products/${productId}`, iphone);
assert.equal(r.data.error, "product_locked");
r = await visitor("GET", `/shop/products/${productId}`);
assert.equal(r.status, 404);
r = await visitor("GET", `/shop/products?seller=${sellerSlug}`);
assert.equal(r.data.total, 0);
step("conditions de vente enregistrées, appareil envoyé, invisible avant validation");

// Administration
await admin("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Admin", lastName: "Boutique", email: `adminshop${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM" });
execSync(`psql "${PSQL}" -q -c "UPDATE users SET admin_role_id = (SELECT id FROM admin_roles WHERE key = 'super_admin') WHERE email = 'adminshop${stamp}@exemple.cm'"`);
r = await admin("GET", "/admin/shop/products?status=pending");
assert.ok(r.data.products.some((p) => p.id === productId));
r = await admin("GET", `/admin/shop/products/${productId}`);
assert.equal(r.data.product.serialNumber, "490154203237518");
assert.equal(r.data.product.photos.length, 3);
assert.equal(r.data.seller.returnDays, 7);
assert.deepEqual(r.data.missing, []);
r = await admin("POST", `/admin/shop/products/${productId}/decision`, { decision: "rejected" });
assert.equal(r.data.error, "reason_required");
r = await admin("POST", `/admin/shop/products/${productId}/decision`, { decision: "approved" });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await visitor("GET", `/admin/shop/products?status=pending`);
assert.equal(r.status, 401);
step("l'administration voit l'IMEI, les photos et les conditions, puis valide");

r = await visitor("GET", `/shop/products/${productId}`);
assert.equal(r.status, 200);
assert.equal(r.data.product.serialNumber, undefined, "IMEI jamais public");
assert.equal(r.data.product.warrantyMonths, 12);
assert.equal(r.data.seller.returnDays, 7);
assert.equal(r.data.product.photos.length, 3);
r = await visitor("GET", "/shop/products?category=phone&brand=apple&q=iphone 16");
assert.ok(r.data.results.some((p) => p.id === productId));
r = await visitor("GET", `/shop/sellers/${sellerSlug}`);
assert.equal(r.data.products.length, 1);
assert.ok(r.data.terms.saleTerms.startsWith("Appareils neufs"));
step("visible dans la boutique avec garantie et conditions du vendeur, sans IMEI");

// Commande
r = await buyer("POST", "/auth/register", { intermediary: INTERMEDIARY, whatsapp: WA(), firstName: "Alice", lastName: "Ewane", email: `acheteur${stamp}@exemple.cm`, password: "motdepasse1", countryCode: "CM", cityId: douala.id });
assert.equal(r.status, 201);
r = await buyer("POST", "/shop/orders", { productId, quantity: 4, mode: "pickup", phone: "+237 690 00 00 00" });
assert.equal(r.data.error, "out_of_stock");
r = await buyer("POST", "/shop/orders", { productId, quantity: 1, mode: "delivery", phone: "+237 690 00 00 00" });
assert.equal(r.data.error, "city_invalid");
r = await seller("POST", "/shop/orders", { productId, quantity: 1, mode: "pickup", phone: "+237 690 00 00 01" });
assert.equal(r.data.error, "cannot_order_own_product");
r = await buyer("POST", "/shop/orders", { productId, quantity: 2, mode: "delivery", cityId: douala.id, address: "Bonapriso, rue des cocotiers", phone: "+237 690 00 00 00" });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.order.totalMinor, 1700000);
const orderId = r.data.order.id;
r = await buyer("POST", `/shop/orders/${orderId}/received`);
assert.equal(r.data.error, "order_not_receivable");
r = await seller("GET", "/me/shop");
assert.equal(r.data.orders[0].id, orderId);
r = await seller("POST", `/me/shop/orders/${orderId}/accept`);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await visitor("GET", `/shop/products/${productId}`);
assert.equal(r.data.product.stock, 1);
r = await seller("POST", `/me/shop/orders/${orderId}/handed-over`);
assert.equal(r.status, 200);
assert.equal((await buyer("GET", "/auth/me")).data.user.activatedAt, null);
r = await buyer("POST", `/shop/orders/${orderId}/received`);
assert.equal(r.status, 200);
// Première commande payée : l'identifiant de l'acheteuse devient actif.
assert.ok((await buyer("GET", "/auth/me")).data.user.activatedAt);
r = await buyer("GET", "/shop/orders");
const order = r.data.orders.find((o) => o.id === orderId);
assert.equal(order.status, "received");
const months = (new Date(order.warrantyUntil) - new Date(order.receivedAt)) / (30.4 * 24 * 3600 * 1000);
assert.ok(months > 11.5 && months < 12.5, String(months));
step("commande livrée, stock réservé à l'acceptation, garantie de 12 mois à partir de la réception");

r = await buyer("POST", "/shop/orders", { productId, quantity: 1, mode: "pickup", phone: "+237 690 00 00 00" });
const order2 = r.data.order.id;
r = await seller("POST", `/me/shop/orders/${order2}/refuse`, { reason: "Dernier exemplaire réservé en boutique." });
assert.equal(r.status, 200);
r = await buyer("POST", `/shop/orders/${order2}/cancel`);
assert.equal(r.data.error, "order_not_cancellable");
step("commande refusée avec motif");

// Prix et stock modifiables après validation ; toute autre modification repasse par la vérification.
r = await seller("PATCH", `/me/shop/products/${productId}/stock`, { priceMinor: 820000, stock: 5 });
assert.equal(r.status, 200);
r = await seller("POST", `/me/shop/products/${productId}/withdraw`);
assert.equal(r.data.status, "draft");
r = await visitor("GET", `/shop/products/${productId}`);
assert.equal(r.status, 404);
r = await seller("DELETE", `/me/shop/products/${productId}`);
assert.equal(r.data.error, "product_in_use");
step("prix et stock modifiables, retrait de la vente pour modifier la fiche");

// Marques administrables
r = await admin("POST", "/admin/shop/brands", { name: "Xiaomi" });
assert.ok(r.status === 201 || r.data.error === "brand_exists");
r = await admin("PATCH", "/admin/shop/brands/xiaomi", { name: "Xiaomi", active: true });
assert.equal(r.status, 200);
r = await visitor("GET", "/shop/meta");
assert.ok(r.data.brands.some((b) => b.code === "xiaomi"));
r = await admin("PATCH", "/admin/shop/brands/xiaomi", { name: "Xiaomi", active: false });
assert.equal(r.status, 200);
step("marques ajoutées et désactivées par l'administration");

console.log("Boutique : tous les tests sont passés.");
