import { adminApprovalRoutes, moneyGate } from "./routes/adminApprovals";
import { adminZoneMessageRoutes } from "./routes/adminZoneMessages";
import { adminProPanelRoutes } from "./routes/proPanel";
import { performanceAdminRoutes, performanceRoutes } from "./routes/performance";
import { sendSubscriptionNotices } from "./lib/subscriptions";
import { sendPartnerNotices } from "./lib/partners";
import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { financeAdminRoutes } from "./routes/financeAdmin";
import { releaseDueRewards } from "./lib/referrals";
import { secureHeaders } from "hono/secure-headers";
import type { AppEnv, Env } from "./env";
import { createDbFromEnv } from "./db/client";
import { getObject } from "./lib/storage";
import { ApiError } from "./lib/http";
import { rateLimitMiddleware } from "./lib/security";
import { twoFactorRoutes } from "./routes/twoFactor";
import { securityAdminRoutes } from "./routes/securityAdmin";
import { sessionMiddleware } from "./lib/session";
import { schema } from "./db/client";
import { refreshExchangeRates } from "./lib/rates";
import { authRoutes } from "./routes/auth";
import { referenceRoutes } from "./routes/reference";
import { myProRoutes, proRoutes } from "./routes/pros";
import { adminKnownBusinessRoutes, knownBusinessRoutes, myClaimRoutes, placeClaimRoutes } from "./routes/knownBusinesses";
import { adminPressingRateRoutes, pressingRateRoutes } from "./routes/pressingRates";
import { joinAdminRoutes, joinRoutes } from "./routes/join";
import { adminRoutes } from "./routes/admin";
import { adminSearchRoutes } from "./routes/searchAdmin";
import { meRoutes } from "./routes/me";
import { hostDecision } from "./lib/hosts";
import { appUpdateRoutes, appVersionRoutes } from "./routes/appUpdate";
import { jobsRoutes } from "./routes/jobs";
import { adminMissionRoutes, missionRoutes } from "./routes/missions";
import { runDueMissions } from "./lib/missions";
import { messageRoutes } from "./routes/messages";
import { pushRoutes } from "./routes/push";
import { companyRoutes } from "./routes/company";
import { alertUnpaidRides, mobilityRoutes } from "./routes/mobility";
import { placesAdminRoutes, placesRoutes } from "./routes/places";
import { walletAdminRoutes, walletRoutes, walletWebhookRoutes } from "./routes/wallet";

export { SignalHub } from "./realtime";
import { adminLessonRoutes, lessonRoutes, myLessonRoutes } from "./routes/lessons";
import { adminLingoRoutes, lingoRoutes, myLingoRoutes } from "./routes/lingo";
import { adminLingerieRoutes, lingerieRoutes, lingerieSupplierRoutes, myLingerieRoutes } from "./routes/lingerie";
import { adminBasketRoutes, basketRoutes } from "./routes/lingerieBasket";
import { adminPromotionRoutes, promotionRoutes, runBlackFriday } from "./routes/promotions";
import { adminShopRoutes, myShopRoutes, shopRoutes } from "./routes/shop";
import { adminStoreRoutes, myStoreRoutes, storeRoutes } from "./routes/store";
import { adminStoreCatalogRoutes, myStoreCatalogRoutes, storeCatalogRoutes } from "./routes/storeCatalog";
import { adminStoreOrderRoutes, closeDueStoreOrders, myStoreOrderRoutes, storeOrderRoutes } from "./routes/storeOrders";
import { adminStoreInstallmentRoutes, runInstallmentJobs, storeInstallmentRoutes } from "./routes/storeInstallments";
import { adminStoreAfterSalesRoutes, myStoreAfterSalesRoutes, storeClaimRoutes } from "./routes/storeAfterSales";
import { adminSupplierRoutes, mySupplierRoutes } from "./routes/storeSuppliers";
import { adminListingRoutes, listingRoutes, myListingRequestRoutes, myListingRoutes } from "./routes/listings";
import { foodRoutes, myRestaurantRoutes } from "./routes/food";
import { careAdminRoutes, careRoutes } from "./routes/care";
import { trainingAdminRoutes, trainingRoutes } from "./routes/training";
import { caseAdminRoutes, caseRoutes, liftDueSuspensions } from "./routes/cases";
import { myPlaceBookingRoutes, placeManageRoutes, placeRoutes } from "./routes/place";
import { adminPlaceRoutes } from "./routes/placeAdmin";
import { placeOwnerRoutes } from "./routes/placeOwner";
import { adminPlaceSupportRoutes, myPlaceSupportRoutes, ownerPlaceSupportRoutes, sendPlaceFollowups } from "./routes/placeSupport";
import { runPlaceJobs } from "./lib/place";
import { searchRoutes } from "./routes/search";
import { adminRefundRoutes, refundRoutes } from "./routes/refunds";
import { indexShop } from "./lib/smartSearch";
import { adminAssistantRoutes, assistantRoutes } from "./routes/assistant";
import { setInternalHandler } from "./lib/internal";

const api = new Hono<AppEnv>();

api.use(secureHeaders());

// One database client per request, closed once the response is sent.
api.use(async (c, next) => {
  const { db, client } = createDbFromEnv(c.env);
  c.set("db", db);
  try {
    await next();
  } finally {
    c.executionCtx.waitUntil(client.end());
  }
});

// Reject cross-site state-changing requests made with the session cookie.
api.use(async (c, next) => {
  const method = c.req.method;
  if (method !== "GET" && method !== "HEAD" && !c.req.header("authorization")) {
    const origin = c.req.header("origin");
    if (origin && new URL(origin).host !== new URL(c.req.url).host) {
      return c.json({ error: "forbidden_origin" }, 403);
    }
  }
  await next();
});

api.use(sessionMiddleware);
api.use(rateLimitMiddleware);
// Money leaving NOHIVO, asked by anyone but the super administrator, waits for his « Valider » (2026-12-22).
api.use("/admin/*", moneyGate);

/**
 * Journal (Romaric, 2026-12-20: « Le système, doit pouvoir retracer tous les actions »): every change a signed-in person
 * makes through the API is written to the audit log, with the route and the result, never the content sent. Frequent
 * background calls (positions, upload chunks, read marks, push setup) are left out.
 */
const UNLOGGED = /\/(position|video\/part|read|push|ice-servers|unread|heartbeat)(\/|$)/;
api.use(async (c, next) => {
  await next();
  const method = c.req.method;
  const user = c.var.user;
  if (!user || method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  const path = new URL(c.req.url).pathname.replace(/^\/api\/v1/, "");
  if (UNLOGGED.test(path) || c.res.status >= 400) return;
  await c.var.db.insert(schema.auditLogs).values({
    actorId: user.id, action: `api.${method.toLowerCase()}`, entityType: "request", entityId: path.slice(0, 80),
    details: { status: c.res.status }, ip: c.req.header("cf-connecting-ip") ?? null,
  }).catch((e) => console.error("journal write failed", (e as Error).message));
});

api.get("/health", (c) => c.json({ ok: true }));
api.route("/auth/2fa", twoFactorRoutes);
api.route("/auth", authRoutes);
api.route("/ref", referenceRoutes);
api.route("/pros", proRoutes);
api.route("/pressing-rates", pressingRateRoutes);
api.route("/admin/pressing-rates", adminPressingRateRoutes);
api.route("/join", joinRoutes);
api.route("/admin/join", joinAdminRoutes);
api.route("/admin/approvals", adminApprovalRoutes(api));
api.route("/admin/zone-messages", adminZoneMessageRoutes);
api.route("/known", knownBusinessRoutes);
api.route("/admin/known", adminKnownBusinessRoutes);
api.route("/admin/pro-panel", adminProPanelRoutes);
api.route("/refunds", refundRoutes);
api.route("/admin/refunds", adminRefundRoutes);
api.route("/me/pro/claims", myClaimRoutes);
api.route("/me/pro", myProRoutes);
api.route("/me/company", companyRoutes);
api.route("/me/wallet", walletRoutes);
api.route("/me/lessons", myLessonRoutes);
api.route("/lessons", lessonRoutes);
api.route("/admin/lessons", adminLessonRoutes);
api.route("/me/lingo", myLingoRoutes);
api.route("/lingo", lingoRoutes);
api.route("/admin/lingo", adminLingoRoutes);
// NOHIVO LINGERIE: the Lingerie department of the Boutique, its suppliers' application and its settings in ADMIN.
api.route("/me/lingerie/supplier", lingerieSupplierRoutes);
api.route("/me/lingerie", myLingerieRoutes);
api.route("/lingerie", lingerieRoutes);
api.route("/admin/lingerie", adminLingerieRoutes);
// Promotions banner of NOHIVO, ADMIN › Promotions and the Friday Black Friday.
api.route("/store/promotions", promotionRoutes);
api.route("/admin/promotions", adminPromotionRoutes);
api.route("/me/shop", myShopRoutes);
api.route("/shop", shopRoutes);
api.route("/admin/shop", adminShopRoutes);
api.route("/me/store/catalog", myStoreCatalogRoutes);
api.route("/me/store/orders", myStoreOrderRoutes);
api.route("/me/store/after-sales", myStoreAfterSalesRoutes);
api.route("/me/store/supplier", mySupplierRoutes);
api.route("/admin/store/suppliers", adminSupplierRoutes);
api.route("/store/claims", storeClaimRoutes);
api.route("/admin/store/after-sales", adminStoreAfterSalesRoutes);
api.route("/me/store", myStoreRoutes);
api.route("/store/catalog", storeCatalogRoutes);
api.route("/store/basket", basketRoutes);
api.route("/admin/store/baskets", adminBasketRoutes);
api.route("/store/orders", storeOrderRoutes);
api.route("/store/installments", storeInstallmentRoutes);
api.route("/admin/store/catalog", adminStoreCatalogRoutes);
api.route("/admin/store/sales", adminStoreOrderRoutes);
api.route("/admin/store/installments", adminStoreInstallmentRoutes);
api.route("/store", storeRoutes);
api.route("/admin/search", adminSearchRoutes);
api.route("/admin/store", adminStoreRoutes);
api.route("/me/place/bookings", myPlaceBookingRoutes);
api.route("/me/place/manage", placeManageRoutes);
api.route("/me/place/owner/support", ownerPlaceSupportRoutes);
api.route("/me/place/owner", placeOwnerRoutes);
api.route("/me/place/claims", placeClaimRoutes);
api.route("/me/place/support", myPlaceSupportRoutes);
api.route("/place", placeRoutes);
api.route("/admin/place/support", adminPlaceSupportRoutes);
api.route("/admin/place", adminPlaceRoutes);
api.route("/me/listing-requests", myListingRequestRoutes);
api.route("/me/listings", myListingRoutes);
api.route("/listings", listingRoutes);
api.route("/admin/listings", adminListingRoutes);
api.route("/me/restaurant", myRestaurantRoutes);
api.route("/food", foodRoutes);
api.route("/care", careRoutes);
api.route("/admin/care", careAdminRoutes);
api.route("/me/push", pushRoutes);
api.route("/me/performance", performanceRoutes);
api.route("/me/app-update", appUpdateRoutes);
api.route("/me", meRoutes);
api.route("/app", appVersionRoutes);
api.route("/admin/wallet", walletAdminRoutes);
api.route("/admin/finance", financeAdminRoutes);
api.route("/admin/performance", performanceAdminRoutes);
api.route("/admin/places", placesAdminRoutes);
api.route("/admin/training", trainingAdminRoutes);
api.route("/admin/cases", caseAdminRoutes);
api.route("/training", trainingRoutes);
api.route("/cases", caseRoutes);
api.route("/admin/security", securityAdminRoutes);
api.route("/admin/assistant", adminAssistantRoutes);
api.route("/assistant", assistantRoutes);
api.route("/admin", adminRoutes);
api.route("/mobility", mobilityRoutes);
api.route("/search", searchRoutes);
api.route("/places", placesRoutes);
api.route("/webhooks", walletWebhookRoutes);
api.route("/admin/workers", adminMissionRoutes);
api.route("/", missionRoutes);
api.route("/", jobsRoutes);
api.route("/", messageRoutes);
// An unknown API address answers 404 instead of falling through to the web application.
api.all("*", (c) => c.json({ error: "not_found" }, 404));

api.onError((err, c) => {
  if (err instanceof ApiError) return c.json({ error: err.code }, err.status);
  if (err instanceof HTTPException) return err.getResponse();
  const cause = (err as { cause?: { message?: string; code?: string } }).cause;
  console.error(`${err.name}: ${err.message.split("\n")[0].slice(0, 200)}`, cause ? `cause: ${cause.code ?? ""} ${cause.message ?? ""}` : "");
  return c.json({ error: "internal_error" }, 500);
});
api.notFound((c) => c.json({ error: "not_found" }, 404));

const app = new Hono<AppEnv>();

// NOHIVO ADMIN lives on admin.nohivo.space, apart from the public site (see lib/hosts.ts).
app.use(async (c, next) => {
  const decision = hostDecision(new URL(c.req.url));
  if (decision.kind === "redirect") return c.redirect(decision.to, decision.status);
  if (decision.kind === "not_found") return c.json({ error: "not_found" }, 404);
  if (decision.kind === "not_found_page") {
    // The site's own "page not found", with a 404 status, as for any address that does not exist.
    const page = await c.env.ASSETS.fetch(new Request(new URL("/", c.req.url)));
    return new Response(page.body, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
  await next();
});

// Realtime WebSocket (one hub per user). Kept outside the API stack so the 101 response is passed through untouched.
const realtime = new Hono<AppEnv>();
realtime.use(async (c, next) => {
  const { db, client } = createDbFromEnv(c.env);
  c.set("db", db);
  try {
    await next();
  } finally {
    c.executionCtx.waitUntil(client.end());
  }
});
realtime.use(sessionMiddleware);
realtime.get("/", async (c): Promise<Response> => {
  const user = c.var.user;
  if (!user) return c.json({ error: "unauthenticated" }, 401);
  if (c.req.header("upgrade") !== "websocket") return c.json({ error: "websocket_expected" }, 426);
  const origin = c.req.header("origin");
  if (origin && new URL(origin).host !== new URL(c.req.url).host) return c.json({ error: "forbidden_origin" }, 403);
  if (!c.env.SIGNALS) return c.json({ error: "realtime_unavailable" }, 503);
  return await c.env.SIGNALS.get(c.env.SIGNALS.idFromName(user.id)).fetch(c.req.raw);
});
app.route("/api/v1/realtime", realtime);
app.route("/api/v1", api);
// Assistant NOHIVO reads other API routes as the signed-in person (lib/internal.ts).
setInternalHandler((req, env, ctx) => app.fetch(req, env as Env, ctx));

// Public files (profile and portfolio photos). Private documents are never served here.
app.get("/files/public/*", async (c) => {
  const key = c.req.path.slice("/files/".length);
  if (key.includes("..")) return c.notFound();
  const { db, client } = createDbFromEnv(c.env);
  try {
    const object = await getObject(c.env, db, key);
    if (!object) return c.notFound();
    return new Response(object.body, {
      headers: {
        "Content-Type": object.contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } finally {
    c.executionCtx.waitUntil(client.end());
  }
});

app.all("/files/*", (c) => c.notFound());

// NOHIVO PRO, NOHIVO RIDE and NOHIVO ADMIN pages: the page itself names its application (manifest, home screen name and icon), so that
// adding it to the home screen or installing it gives that app, which opens on /pro, /ride or /admin, and not the client app NOHIVO.
function appPage(app: { manifest: string; icon: string; name: string; title: string }) {
  return async (c: Context<AppEnv>) => {
    const res = await c.env.ASSETS.fetch(c.req.raw);
    if (!(res.headers.get("Content-Type") ?? "").includes("text/html")) return res;
    return new HTMLRewriter()
      .on('link[rel="manifest"]', { element: (el) => { el.setAttribute("href", app.manifest); } })
      .on('link[rel="apple-touch-icon"]', { element: (el) => { el.setAttribute("href", app.icon); } })
      .on('meta[name="apple-mobile-web-app-title"]', { element: (el) => { el.setAttribute("content", app.name); } })
      .on("title", { element: (el) => { el.setInnerContent(app.title); } })
      .transform(res);
  };
}
const proPage = appPage({ manifest: "/pro.webmanifest", icon: "/icons/pro-apple-touch-icon.png", name: "NOHIVO WORKERS", title: "NOHIVO WORKERS - Le bon professionnel, partout dans le monde" });
const ridePage = appPage({ manifest: "/ride.webmanifest", icon: "/icons/ride-apple-touch-icon.png", name: "NOHIVO RIDE", title: "NOHIVO RIDE - Votre activité, votre liberté" });
for (const path of ["/pro", "/pro/*", "/devenir-pro", "/devenir-pro/*"]) app.get(path, proPage);
const adminPage = appPage({ manifest: "/admin.webmanifest", icon: "/icons/admin-apple-touch-icon.png", name: "NOHIVO ADMIN", title: "NOHIVO ADMIN - Contrôle et gestion de la plateforme" });
for (const path of ["/ride", "/ride/*"]) app.get(path, ridePage);
for (const path of ["/admin", "/admin/*"]) app.get(path, adminPage);
const storePage = appPage({ manifest: "/store.webmanifest", icon: "/icons/store-apple-touch-icon.png", name: "NOHIVO STORE", title: "NOHIVO STORE - Espace vendeurs" });
for (const path of ["/store", "/store/*"]) app.get(path, storePage);
const placePage = appPage({ manifest: "/place.webmanifest", icon: "/icons/place-apple-touch-icon.png", name: "NOHIVO PLACE", title: "NOHIVO PLACE - Espace propriétaires" });
for (const path of ["/place", "/place/*"]) app.get(path, placePage);
// NOHIVO LINGO (Romaric, 2026-12-20 : « Nohivo lingo ouvre Nohivo ») : without this, /lingo was served with the NOHIVO manifest,
// so the icon added from /lingo opened NOHIVO.
const lingoPage = appPage({ manifest: "/lingo.webmanifest", icon: "/icons/lingo-apple-touch-icon.png", name: "NOHIVO LINGO", title: "NOHIVO LINGO - Les langues nous rapprochent." });
for (const path of ["/lingo", "/lingo/*"]) app.get(path, lingoPage);
const lingeriePage = appPage({ manifest: "/lingerie.webmanifest", icon: "/icons/lingerie-apple-touch-icon.png", name: "NOHIVO LINGERIE", title: "NOHIVO LINGERIE - Espace fournisseurs" });
for (const path of ["/lingerie", "/lingerie/*"]) app.get(path, lingeriePage);

// REJOINDRE NOHIVO: its own title and description for search engines and shared links, in the NOHIVO frame.
app.get("/rejoindre", async (c) => {
  const res = await c.env.ASSETS.fetch(c.req.raw);
  if (!(res.headers.get("Content-Type") ?? "").includes("text/html")) return res;
  return new HTMLRewriter()
    .on("title", { element: (el) => { el.setInnerContent("Rejoindre NOHIVO - Chauffeurs, livreurs, WORKERS, HOME SERVICES et partenaires"); } })
    .on('meta[name="description"]', { element: (el) => { el.setAttribute("content", "Devenez chauffeur, livreur, professionnel WORKERS ou HOME SERVICES avec NOHIVO, ou proposez un partenariat à votre entreprise. Contact : Contact@nohivo.space."); } })
    .transform(res);
});

// Everything else is the web application.
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default {
  fetch: app.fetch,
  async scheduled(event, env, ctx) {
    const { db, client } = createDbFromEnv(env);
    const daily = event.cron === "0 5 * * *";
    ctx.waitUntil(
      (daily ? refreshExchangeRates(db) : Promise.resolve(0))
        .catch((e) => console.error("exchange rates refresh failed", e))
        // Every 10 minutes: bonuses and commissions whose waiting time is over are credited, even if nobody opens their wallet.
        .then(() => releaseDueRewards(db))
        .catch((e) => console.error("rewards release failed", e))
        // Every 10 minutes: 30-day suspensions decided after reports end when their time is over.
        .then(() => liftDueSuspensions(db))
        .catch((e) => console.error("suspensions lift failed", e))
        // Every 10 minutes: reminders before a subscription ends, and notice when it has ended.
        .then(() => sendSubscriptionNotices(env, db))
        .catch((e) => console.error("subscription notices failed", e))
        // Every 10 minutes: partnership of users, reminder 7 days before its end and notice when it has ended.
        .then(() => sendPartnerNotices(db))
        .catch((e) => console.error("partner notices failed", e))
        // Every 10 minutes: NOHIVO STORE orders whose return period is over are closed and their sellers paid.
        .then(() => closeDueStoreOrders(db))
        .catch((e) => console.error("store payouts failed", e))
        // Every 10 minutes: NOHIVO STORE paiement échelonné reminders, late instalments, approvals not used in time.
        .then(() => runInstallmentJobs(db))
        .catch((e) => console.error("store installments failed", e))
        // Every 10 minutes: NOHIVO PLACE stays over are completed, owners' shares whose waiting time is over are credited.
        .then(() => runPlaceJobs(db))
        .catch((e) => console.error("place jobs failed", e))
        // Every 10 minutes: the next follow-up question of each NOHIVO PLACE stay.
        .then(() => sendPlaceFollowups(env, db))
        .catch((e) => console.error("place follow-ups failed", e))
        // Every 10 minutes: rides finished and still not paid after 30 minutes are reported to the administrators.
        .then(() => alertUnpaidRides(db))
        .catch((e) => console.error("unpaid rides alert failed", e))
        // Every 10 minutes: WORKERS missions nobody looks at still call their next Workers, or close after 30 minutes.
        .then(() => runDueMissions(db, env))
        .catch((e) => console.error("workers missions failed", e))
        // Every Friday in Douala, once: Black Friday on NOHIVO's articles hardly sold in the week (Romaric, 2026-12-23).
        .then(() => runBlackFriday(db))
        .catch((e) => console.error("black friday failed", e))
        // Every 10 minutes: NOHIVO SMART SEARCH index of the shop (new or changed products).
        .then(() => indexShop(env, db, 60))
        .catch((e) => console.error("smart search index failed", e))
        // Every day: old look-ups of intermediaries are forgotten.
        .then(() => (daily ? db.execute(sql`DELETE FROM member_lookups WHERE created_at < now() - interval '1 day'`) : null))
        .catch((e) => console.error("member lookups cleanup failed", e))
        .finally(() => client.end()),
    );
  },
} satisfies ExportedHandler<Env>;
