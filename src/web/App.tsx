import { AppUpdateNotice } from "./components/AppUpdateNotice";
import { SelectSearch } from "./components/SelectSearch";
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { Layout } from "./components/Layout";
import { Spinner } from "./components/ui";
import { useAuth } from "./lib/auth";
import { useI18n } from "./lib/i18n";
import { HomePage } from "./pages/Home";
import { BecomeProPage } from "./pages/info/BecomePro";
import { ProOnboardingPage } from "./pages/pro/ProOnboarding";
import { AppDownloadPage } from "./pages/info/AppDownload";
import { SearchPage } from "./pages/Search";
import { ProProfilePage } from "./pages/ProProfile";
import { ForgotPasswordPage, LoginPage, RegisterPage } from "./pages/Auth";
import { AccountPage } from "./pages/Account";
import { SettingsPage } from "./pages/Settings";
import { NotificationsPage } from "./pages/Notifications";
import { AboutPage } from "./pages/About";
import { ProDashboard } from "./pages/pro/ProDashboard";
import { MissionStatusPage, WorkersHomePage, WorkersOrderPage } from "./pages/workers/Workers";
import { MissionOfferPage } from "./components/MissionAlerts";
import { ProHomePage } from "./pages/pro/ProHome";
import { AdminHostGate } from "./pages/admin/AdminLayout";
import { AdminHome } from "./pages/admin/AdminHome";
import { AdminTasks, AdminTaskDetail } from "./pages/admin/AdminTasks";
import { AdminVerifications, AdminVerificationDetail } from "./pages/admin/AdminVerifications";
import { AdminKnownClaims } from "./pages/admin/AdminKnownClaims";
import { AdminPressingRates } from "./pages/admin/AdminPressingRates";
import { AdminTradeProposals, AdminWorkersRates } from "./pages/admin/AdminWorkers";
import { AdminCatalog } from "./pages/admin/AdminCatalog";
import { AdminJoin } from "./pages/admin/AdminJoin";
import { JoinPage, PartnerRequestPage } from "./pages/join/Join";
import { JobPage, JobsPage } from "./pages/join/Jobs";
import { AdminUsers } from "./pages/admin/AdminUsers";
import { AdminCountries } from "./pages/admin/AdminCountries";
import { AdminCommissions } from "./pages/admin/AdminCommissions";
import { AdminAudit } from "./pages/admin/AdminAudit";
import { AdminBookings, AdminDisputes, AdminPayments, AdminReports } from "./pages/admin/AdminActivity";
import { NewRequestPage } from "./pages/jobs/NewRequest";
import { MyRequestsPage } from "./pages/jobs/MyRequests";
import { RequestDetailPage } from "./pages/jobs/RequestDetail";
import { ConversationPage } from "./pages/jobs/Messages";
import { EarningsPage } from "./pages/pro/Earnings";
import { ReputationPage } from "./pages/pro/Reputation";
import { CompanySpacePage } from "./pages/company/CompanySpace";
import { WalletPage } from "./pages/Wallet";
import { ActivityPage } from "./pages/Activity";
import { GlobalSearchPage } from "./pages/GlobalSearch";
import { ServicesPage } from "./pages/Services";
import { PressingsPage } from "./pages/Pressings";
import { AdminWallet } from "./pages/admin/AdminWallet";
import { AdminFinances } from "./pages/admin/AdminFinances";
import { AdminTeam } from "./pages/admin/AdminTeam";
import { AdminApprovals } from "./pages/admin/AdminApprovals";
import { AdminZoneMessages } from "./pages/admin/AdminZoneMessages";
import { AdminRideCancellations } from "./pages/admin/AdminRideCancellations";
import { AdminAssistant } from "./pages/admin/AdminAssistant";
import { AssistantNohivo } from "./components/Assistant";
import { AdminStoreDeliveries } from "./pages/admin/AdminStoreDeliveries";
import { AdminTraining } from "./pages/admin/AdminTraining";
import { AdminCases } from "./pages/admin/AdminCases";
import { AdminReferrals } from "./pages/admin/AdminReferrals";
import { captureReferral } from "./lib/referral";
import { isRideApp } from "./lib/rideApp";
import { isProApp } from "./lib/platform";
import { isAdminApp, isLingerieApp, isLingoApp, isPlaceApp, isStoreApp, rememberSpace } from "./lib/space";
import { LingeriePage } from "./pages/lingerie/Lingerie";
import { BasketPage } from "./pages/lingerie/Basket";
import { LingerieLayout, LingeriePublishPage } from "./pages/lingerie/LingerieSupplier";
import { AdminBasketsPage, AdminLingerieArticlesPage, AdminLingeriePage, AdminPromotionsPage } from "./pages/admin/AdminLingerie";
import { StoreLayout } from "./pages/store/StoreLayout";
import { StoreHomePage } from "./pages/store/StoreHome";
import { StoreSellerPage } from "./pages/store/StoreSeller";
import { StoreSupplierPage, StoreSupplierProductsPage } from "./pages/store/StoreSupplier";
import { StoreSearchPage } from "./pages/store/StoreSearch";
import { StoreProductPage, StoreWishlistPage } from "./pages/store/StoreProduct";
import { StoreSellerProductPage, StoreSellerProductsPage } from "./pages/store/StoreSellerCatalog";
import { AdminStoreBrands, AdminStoreProductDetail, AdminStoreProducts } from "./pages/admin/AdminStoreProducts";
import { AdminStore, AdminStoreDetail, AdminStoreSettings } from "./pages/admin/AdminStore";
import { AdminStoreFinance, AdminStoreOrderDetail, AdminStoreOrders, AdminStoreSalesSettings } from "./pages/admin/AdminStoreOrders";
import { StoreCheckoutPage, StoreMyOrdersPage, StoreOrderPage, StoreWarrantiesPage } from "./pages/store/StoreOrders";
import { StoreInstallmentApplyPage, StoreInstallmentPage, StoreMyInstallmentsPage } from "./pages/store/StoreInstallments";
import { AdminStoreInstallmentDetail, AdminStoreInstallments } from "./pages/admin/AdminStoreInstallments";
import { StoreSellerOrderPage, StoreSellerOrdersPage } from "./pages/store/StoreSellerOrders";
import { StoreClaimPage, StoreClaimsPage, StoreSellerClaimPage, StoreSellerClaimsPage, StoreSellerPromotionsPage, StoreSellerReviewsPage } from "./pages/store/StoreAfterSales";
import { AdminStoreSuppliers } from "./pages/admin/AdminStoreSuppliers";
import { AdminStoreClaimDetail, AdminStoreClaims, AdminStorePromotions, AdminStoreReviews } from "./pages/admin/AdminStoreAfterSales";

// The map library is only downloaded when a delivery or ride page is opened.
const OrderRidePage = lazy(() => import("./pages/mobility/Order").then((m) => ({ default: m.OrderRidePage })));
const GoOrderPage = lazy(() => import("./pages/mobility/GoOrder").then((m) => ({ default: m.GoOrderPage })));
const MyRidesPage = lazy(() => import("./pages/mobility/Rides").then((m) => ({ default: m.MyRidesPage })));
const MyComplaintsPage = lazy(() => import("./pages/mobility/Rides").then((m) => ({ default: m.MyComplaintsPage })));
const RideDetailPage = lazy(() => import("./pages/mobility/Rides").then((m) => ({ default: m.RideDetailPage })));
const RideHomePage = lazy(() => import("./pages/ride/RideHome").then((m) => ({ default: m.RideHomePage })));
// NOHIVO PLACE (stays) loads its map only when opened.
const PlaceSearchPage = lazy(() => import("./pages/place/Place").then((m) => ({ default: m.PlaceSearchPage })));
const PlaceEstablishmentPage = lazy(() => import("./pages/place/Place").then((m) => ({ default: m.PlaceEstablishmentPage })));
const PlaceCheckoutPage = lazy(() => import("./pages/place/Place").then((m) => ({ default: m.PlaceCheckoutPage })));
const KnownHotelPage = lazy(() => import("./pages/place/KnownHotels").then((m) => ({ default: m.KnownHotelPage })));
const PlaceClaimPage = lazy(() => import("./pages/place/PlaceClaim").then((m) => ({ default: m.PlaceClaimPage })));
const MyStaysPage = lazy(() => import("./pages/place/Place").then((m) => ({ default: m.MyStaysPage })));
const PrivacyPage = lazy(() => import("./pages/info/Privacy").then((m) => ({ default: m.PrivacyPage })));
const RefundPage = lazy(() => import("./pages/info/Refund").then((m) => ({ default: m.RefundPage })));
const TermsPage = lazy(() => import("./pages/info/Refund").then((m) => ({ default: m.TermsPage })));
const MyRefundsPage = lazy(() => import("./pages/Refunds").then((m) => ({ default: m.MyRefundsPage })));
const NewRefundPage = lazy(() => import("./pages/Refunds").then((m) => ({ default: m.NewRefundPage })));
const RefundDetailPage = lazy(() => import("./pages/Refunds").then((m) => ({ default: m.RefundDetailPage })));
const AdminSecurity = lazy(() => import("./pages/admin/AdminSecurity").then((m) => ({ default: m.AdminSecurity })));
const AdminRefunds = lazy(() => import("./pages/admin/AdminRefunds").then((m) => ({ default: m.AdminRefunds })));
const AdminSearch = lazy(() => import("./pages/admin/AdminSearch").then((m) => ({ default: m.AdminSearch })));
const AdminPlace = lazy(() => import("./pages/admin/AdminPlace").then((m) => ({ default: m.AdminPlace })));
const AdminPlaceDetail = lazy(() => import("./pages/admin/AdminPlace").then((m) => ({ default: m.AdminPlaceDetail })));
const AdminPlaceBookings = lazy(() => import("./pages/admin/AdminPlace").then((m) => ({ default: m.AdminPlaceBookings })));
const AdminPlaceFinance = lazy(() => import("./pages/admin/AdminPlace").then((m) => ({ default: m.AdminPlaceFinance })));
const PlaceLayout = lazy(() => import("./pages/place/PlaceOwner").then((m) => ({ default: m.PlaceLayout })));
const PlaceOwnerHome = lazy(() => import("./pages/place/PlaceOwner").then((m) => ({ default: m.PlaceOwnerHome })));
const PlaceOwnerBookings = lazy(() => import("./pages/place/PlaceOwner").then((m) => ({ default: m.PlaceOwnerBookings })));
const PlaceOwnerStays = lazy(() => import("./pages/place/PlaceOwner").then((m) => ({ default: m.PlaceOwnerStays })));
const PlaceOwnerBooking = lazy(() => import("./pages/place/PlaceOwner").then((m) => ({ default: m.PlaceOwnerBooking })));
const PlaceOwnerEstablishment = lazy(() => import("./pages/place/PlaceOwner").then((m) => ({ default: m.PlaceOwnerEstablishment })));
const PlaceOwnerFinance = lazy(() => import("./pages/place/PlaceOwner").then((m) => ({ default: m.PlaceOwnerFinance })));
const StayWithSupport = lazy(() => import("./pages/place/PlaceSupport").then((m) => ({ default: m.StayWithSupport })));
const ClientReportPage = lazy(() => import("./pages/place/PlaceSupport").then((m) => ({ default: m.ClientReportPage })));
const ListingReportPage = lazy(() => import("./pages/place/PlaceSupport").then((m) => ({ default: m.ListingReportPage })));
const OwnerReportsPage = lazy(() => import("./pages/place/PlaceSupport").then((m) => ({ default: m.OwnerReportsPage })));
const OwnerReportPage = lazy(() => import("./pages/place/PlaceSupport").then((m) => ({ default: m.OwnerReportPage })));
const AdminPlaceReports = lazy(() => import("./pages/place/PlaceSupport").then((m) => ({ default: m.AdminPlaceReports })));
const AdminPlaceReport = lazy(() => import("./pages/place/PlaceSupport").then((m) => ({ default: m.AdminPlaceReport })));
const Lazy = ({ children }: { children: ReactNode }) => <Suspense fallback={<Spinner />}>{children}</Suspense>;
import { AdminCouriers, AdminMobilityTariffs, AdminPartnerSubscriptions, AdminRides } from "./pages/admin/AdminMobility";
import { AdminPlaces } from "./pages/admin/AdminPlaces";
import { AdminBonuses, AdminProComplaints, AdminRepartition, AdminRideDisputes } from "./pages/admin/AdminRidePayments";
import { AdminModelDashboard, AdminPerformance } from "./pages/admin/AdminPerformance";
import { BookLessonPage } from "./pages/lessons/BookLesson";
import { LingoHome, LingoLayout, LingoTeach, LingoTeacherPage } from "./pages/lingo/Lingo";
import { AdminLessonDetail, AdminLessons, AdminLessonSettings } from "./pages/admin/AdminLessons";
import { AdminListings } from "./pages/admin/AdminListings";
import { AdminServices } from "./pages/admin/AdminServices";
import { MyListingRequestsPage, PropertyPage, RealEstateListPage, RentalListPage, VehiclePage } from "./pages/business/Listings";
import { ListingSpacePage } from "./pages/business/ListingSpace";
import { FoodOrderPage, RestaurantPage, RestaurantsPage } from "./pages/food/Restaurants";
import { RestaurantSpacePage } from "./pages/food/RestaurantSpace";
import { CarePage, CareProPage, CareRequestPage, CareTermsPage, MyCareRequestsPage } from "./pages/care/Care";
import { CareCandidatePage } from "./pages/care/CareCandidate";
import { AdminCare, AdminCareCandidate, AdminCareRequest } from "./pages/admin/AdminCare";

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to={`/connexion?next=${encodeURIComponent(location.pathname)}`} replace />;
  return <>{children}</>;
}

/** The HOME SERVICES application lives in NOHIVO WORKERS; elsewhere its former address opens REJOINDRE NOHIVO. */
function CareApplyMoved() {
  return <Navigate to={isProApp() ? "/pro/home-services" : "/rejoindre#home-services"} replace />;
}

/** Professionals land on their professional space; clients and visitors on the consumer home page. */
function HomeOrProSpace() {
  const { loading } = useAuth();
  if (loading) return <Spinner />;
  // The NOHIVO RIDE app opens on the drivers' dashboard.
  if (isRideApp()) return <Navigate to="/ride" replace />;
  // The NOHIVO ADMIN app opens on the administration, never on NOHIVO or NOHIVO PRO.
  // On its own subdomain, the root opens the administration too, in a browser as in the app.
  if (isAdminApp() || window.location.hostname.startsWith("admin.")) return <Navigate to="/admin" replace />;
  // NOHIVO STORE installed on the home screen opens on the store.
  if (isStoreApp()) return <Navigate to="/store" replace />;
  // NOHIVO PLACE (owners) installed on the home screen opens on the owners' space.
  if (isPlaceApp()) return <Navigate to="/place" replace />;
  // NOHIVO LINGO installed on the phone opens on the language lessons.
  if (isLingoApp()) return <Navigate to="/lingo" replace />;
  // NOHIVO LINGERIE (suppliers) installed on the phone opens on its requests.
  if (isLingerieApp()) return <Navigate to="/lingerie" replace />;
  // The NOHIVO PRO app opens on the professionals' space. Anywhere else, the home page is the clients' one,
  // even for a professional: NOHIVO PRO has its own icon and address (/pro).
  if (isProApp()) return <Navigate to="/pro" replace />;
  // Back on the client home page: shared pages show NOHIVO again in this tab.
  rememberSpace("nohivo");
  return <HomePage />;
}

/** The former partner space now lives in NOHIVO RIDE; links and referral codes keep working. */
function PartnerToRide() {
  const { search, hash } = useLocation();
  return <Navigate to={`/ride${search}${hash}`} replace />;
}

/** NOHIVO STORE is for sellers only: a former client address of the store opens the same page in NOHIVO. */
function StoreClientToNohivo() {
  const { pathname, search } = useLocation();
  const rest = pathname.replace(/^\/store/, "").replace(/^\/boutique\//, "/magasin/");
  const client = /^\/(produit|recherche|magasin|favoris|commandes?|garanties|sav)(\/|$)/.test(rest);
  return <Navigate to={client ? `/boutique${rest}${search}` : "/store"} replace />;
}

/** LINGO is the trainers' application: a former learner address there leads back to the trainer's space. */
function LingoLearnerGone() {
  return <Navigate to="/lingo" replace />;
}

function NotFound() {
  const { t } = useI18n();
  return <div className="py-24 text-center text-lg text-slate-600">{t("notFound")}</div>;
}

export function App() {
  const location = useLocation();
  // A referral link (?parrain=CODE) can land on any page: its code is kept until the sign-up.
  useEffect(() => captureReferral(location.search), [location.search]);
  return (
    <>
    <AppUpdateNotice />
    <SelectSearch />
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomeOrProSpace />} />
        <Route path="recherche" element={<SearchPage />} />
        {/* NOHIVO WORKERS for clients: services, at home or at the workshop, the nearest Workers called (2026-12-22). */}
        <Route path="workers" element={<WorkersHomePage />} />
        <Route path="workers/mission/:id" element={<RequireAuth><MissionStatusPage /></RequireAuth>} />
        <Route path="workers/:slug" element={<RequireAuth><WorkersOrderPage /></RequireAuth>} />
        <Route path="services" element={<ServicesPage />} />
        <Route path="pressings" element={<PressingsPage />} />
        <Route path="devenir-pro" element={<BecomeProPage />} />
        <Route path="devenir-pro/inscription" element={<ProOnboardingPage />} />
        <Route path="application" element={<AppDownloadPage />} />
        <Route path="p/:slug" element={<ProProfilePage />} />
        {/* Language lessons moved to NOHIVO LINGO (/lingo): the former addresses open LINGO. */}
        {/* Language lessons are bought in NOHIVO (Romaric, 2026-12-21); NOHIVO LINGO is the trainers' application. */}
        <Route path="langues" element={<LingoHome />} />
        <Route path="langues/prof/:offerId" element={<LingoTeacherPage />} />
        <Route path="langues/reserver/:offerId" element={<BookLessonPage />} />
        <Route path="pro/langues" element={<Navigate to="/lingo/enseigner" replace />} />
        {/* STORE for clients: buying new devices happens in the NOHIVO application. Sellers run their shop in NOHIVO STORE (/store). */}
        <Route path="boutique" element={<StoreHomePage />} />
        <Route path="boutique/recherche" element={<StoreSearchPage />} />
        {/* NOHIVO LINGERIE: the Lingerie department, by category, adult categories after the 18+ door. */}
        <Route path="boutique/lingerie" element={<LingeriePage />} />
        <Route path="boutique/corbeille" element={<RequireAuth><BasketPage /></RequireAuth>} />
        <Route path="boutique/produit/:id" element={<StoreProductPage />} />
        {/* Romaric, 2026-12-20: shop names are not shown to clients, so no shop page. */}
        <Route path="boutique/magasin/:slug" element={<Navigate to="/boutique" replace />} />
        <Route path="boutique/favoris" element={<StoreWishlistPage />} />
        <Route path="boutique/commande" element={<RequireAuth><StoreCheckoutPage /></RequireAuth>} />
        <Route path="boutique/commandes" element={<RequireAuth><StoreMyOrdersPage /></RequireAuth>} />
        <Route path="boutique/commandes/:id" element={<RequireAuth><StoreOrderPage /></RequireAuth>} />
        <Route path="boutique/echelonne" element={<RequireAuth><StoreMyInstallmentsPage /></RequireAuth>} />
        <Route path="boutique/echelonne/demande" element={<RequireAuth><StoreInstallmentApplyPage /></RequireAuth>} />
        <Route path="boutique/echelonne/:id" element={<RequireAuth><StoreInstallmentPage /></RequireAuth>} />
        <Route path="boutique/garanties" element={<RequireAuth><StoreWarrantiesPage /></RequireAuth>} />
        <Route path="boutique/sav" element={<RequireAuth><StoreClaimsPage /></RequireAuth>} />
        <Route path="boutique/sav/:id" element={<RequireAuth><StoreClaimPage /></RequireAuth>} />
        <Route path="boutique/*" element={<Navigate to="/boutique" replace />} />
        <Route path="pro/boutique" element={<Navigate to="/store" replace />} />
        {/* NOHIVO PLACE for clients: hotels and stays, booked and paid in NOHIVO. */}
        <Route path="hebergement" element={<Lazy><PlaceSearchPage /></Lazy>} />
        <Route path="hebergement/reserver" element={<RequireAuth><Lazy><PlaceCheckoutPage /></Lazy></RequireAuth>} />
        <Route path="hebergement/sejours" element={<RequireAuth><Lazy><MyStaysPage /></Lazy></RequireAuth>} />
        <Route path="hebergement/sejours/:id" element={<RequireAuth><Lazy><StayWithSupport /></Lazy></RequireAuth>} />
        <Route path="hebergement/signalements/:id" element={<RequireAuth><Lazy><ClientReportPage /></Lazy></RequireAuth>} />
        <Route path="hebergement/connu/:id" element={<Lazy><KnownHotelPage /></Lazy>} />
        <Route path="hebergement/:code/signaler" element={<RequireAuth><Lazy><ListingReportPage /></Lazy></RequireAuth>} />
        <Route path="hebergement/:code" element={<Lazy><PlaceEstablishmentPage /></Lazy>} />
        <Route path="location" element={<RentalListPage />} />
        <Route path="location/:id" element={<VehiclePage />} />
        <Route path="immobilier" element={<RealEstateListPage />} />
        <Route path="immobilier/:id" element={<PropertyPage />} />
        <Route path="mes-reservations" element={<RequireAuth><MyListingRequestsPage /></RequireAuth>} />
        <Route path="pro/location" element={<RequireAuth><ListingSpacePage key="vehicle" kind="vehicle" /></RequireAuth>} />
        <Route path="pro/immobilier" element={<RequireAuth><ListingSpacePage key="property" kind="property" /></RequireAuth>} />
        <Route path="restaurants" element={<RestaurantsPage />} />
        <Route path="restaurants/commandes/:id" element={<RequireAuth><FoodOrderPage /></RequireAuth>} />
        <Route path="restaurants/:slug" element={<RestaurantPage />} />
        <Route path="pro/restaurant" element={<RequireAuth><RestaurantSpacePage /></RequireAuth>} />
        <Route path="care" element={<CarePage />} />
        <Route path="care/profil/:id" element={<CareProPage />} />
        <Route path="care/conditions" element={<CareTermsPage />} />
        <Route path="care/demande" element={<RequireAuth><CareRequestPage /></RequireAuth>} />
        <Route path="care/demandes" element={<RequireAuth><MyCareRequestsPage /></RequireAuth>} />
        {/* HOME SERVICES applications moved into NOHIVO WORKERS (Romaric, 2026-12-22): the former address leads there or to REJOINDRE NOHIVO. */}
        <Route path="care/candidater" element={<CareApplyMoved />} />
        <Route path="pro/home-services" element={<RequireAuth><CareCandidatePage /></RequireAuth>} />
        {/* REJOINDRE NOHIVO: drivers, couriers, WORKERS, HOME SERVICES and companies' partnerships (2026-12-22). */}
        <Route path="rejoindre" element={<JoinPage />} />
        <Route path="rejoindre/partenaire" element={<PartnerRequestPage />} />
        <Route path="rejoindre/emplois" element={<JobsPage />} />
        <Route path="rejoindre/emplois/:id" element={<JobPage />} />
        <Route path="connexion" element={<LoginPage />} />
        <Route path="mot-de-passe-oublie" element={<ForgotPasswordPage />} />
        <Route path="inscription" element={<RegisterPage />} />
        <Route path="compte" element={<RequireAuth><AccountPage /></RequireAuth>} />
        {/* The news feed, posts, stories and public profiles were removed: their old addresses open the home page or the profile settings. */}
        <Route path="fil/*" element={<Navigate to="/" replace />} />
        <Route path="u/*" element={<Navigate to="/" replace />} />
        <Route path="profil/*" element={<Navigate to="/parametres#profil" replace />} />
        <Route path="parametres" element={<RequireAuth><SettingsPage /></RequireAuth>} />
        <Route path="a-propos" element={<AboutPage />} />
        <Route path="confidentialite" element={<Lazy><PrivacyPage /></Lazy>} />
        <Route path="remboursement" element={<Lazy><RefundPage /></Lazy>} />
        <Route path="conditions" element={<Lazy><TermsPage /></Lazy>} />
        <Route path="notifications" element={<RequireAuth><NotificationsPage /></RequireAuth>} />
        <Route path="activite" element={<RequireAuth><ActivityPage /></RequireAuth>} />
        <Route path="mes-remboursements" element={<RequireAuth><Lazy><MyRefundsPage /></Lazy></RequireAuth>} />
        <Route path="mes-remboursements/nouvelle" element={<RequireAuth><Lazy><NewRefundPage /></Lazy></RequireAuth>} />
        <Route path="mes-remboursements/:id" element={<RequireAuth><Lazy><RefundDetailPage /></Lazy></RequireAuth>} />
        <Route path="chercher" element={<GlobalSearchPage />} />
        {/* NOHIVO PRO: home screen (welcome screen for visitors) and profile management. */}
        <Route path="pro" element={<ProHomePage />} />
        <Route path="pro/profil" element={<RequireAuth><ProDashboard /></RequireAuth>} />
        <Route path="pro/missions/:id" element={<RequireAuth><MissionOfferPage /></RequireAuth>} />
        <Route path="entreprise" element={<RequireAuth><CompanySpacePage /></RequireAuth>} />
        <Route path="pro/revenus" element={<RequireAuth><EarningsPage /></RequireAuth>} />
        <Route path="pro/reputation" element={<RequireAuth><ReputationPage /></RequireAuth>} />
        <Route path="p/:slug/demande" element={<RequireAuth><NewRequestPage /></RequireAuth>} />
        <Route path="demandes" element={<RequireAuth><MyRequestsPage /></RequireAuth>} />
        <Route path="demandes/:id" element={<RequireAuth><RequestDetailPage /></RequireAuth>} />
        <Route path="portefeuille" element={<RequireAuth><WalletPage /></RequireAuth>} />
        <Route path="messages/:id" element={<RequireAuth><ConversationPage /></RequireAuth>} />
        <Route path="flash" element={<Lazy><OrderRidePage key="flash" service="flash" /></Lazy>} />
        <Route path="go" element={<Lazy><GoOrderPage /></Lazy>} />
        <Route path="courses" element={<RequireAuth><Lazy><MyRidesPage /></Lazy></RequireAuth>} />
        <Route path="courses/:id" element={<RequireAuth><Lazy><RideDetailPage /></Lazy></RequireAuth>} />
        <Route path="mes-plaintes" element={<RequireAuth><Lazy><MyComplaintsPage /></Lazy></RequireAuth>} />
        {/* NOHIVO RIDE: drivers and riders (welcome screen for visitors). The former partner space leads there. */}
        <Route path="ride" element={<Lazy><RideHomePage /></Lazy>} />
        <Route path="partenaire" element={<PartnerToRide />} />
        <Route path="*" element={<NotFound />} />
      </Route>
      {/* NOHIVO STORE: the suppliers' application only (NOHIVO publishes, suppliers make products available), with its own frame and icon; the account is the NOHIVO account. */}
      <Route path="store" element={<StoreLayout />}>
        <Route index element={<StoreSupplierPage />} />
        <Route path="produits" element={<StoreSupplierProductsPage />} />
        {/* Shops created before the supplier model keep their former seller pages. */}
        <Route path="boutique-vendeur" element={<StoreSellerPage />} />
        <Route path="vendeur" element={<Navigate to="/store/boutique-vendeur" replace />} />
        <Route path="vendeur/produits" element={<RequireAuth><StoreSellerProductsPage /></RequireAuth>} />
        <Route path="vendeur/produits/:productId" element={<RequireAuth><StoreSellerProductPage /></RequireAuth>} />
        <Route path="vendeur/commandes" element={<RequireAuth><StoreSellerOrdersPage /></RequireAuth>} />
        <Route path="vendeur/commandes/:id" element={<RequireAuth><StoreSellerOrderPage /></RequireAuth>} />
        <Route path="vendeur/sav" element={<RequireAuth><StoreSellerClaimsPage /></RequireAuth>} />
        <Route path="vendeur/sav/:id" element={<RequireAuth><StoreSellerClaimPage /></RequireAuth>} />
        <Route path="vendeur/avis" element={<RequireAuth><StoreSellerReviewsPage /></RequireAuth>} />
        <Route path="vendeur/promotions" element={<RequireAuth><StoreSellerPromotionsPage /></RequireAuth>} />
        <Route path="parametres" element={<RequireAuth><SettingsPage /></RequireAuth>} />
        <Route path="portefeuille" element={<RequireAuth><WalletPage /></RequireAuth>} />
        <Route path="compte" element={<RequireAuth><AccountPage /></RequireAuth>} />
        {/* Former client addresses of NOHIVO STORE (links in older notifications): buying is now in NOHIVO. */}
        <Route path="*" element={<StoreClientToNohivo />} />
      </Route>
      {/* NOHIVO PLACE: the owners' application (hotels and stays), with its own frame and icon; the account is the NOHIVO account. */}
      <Route path="place" element={<Lazy><PlaceLayout /></Lazy>}>
        <Route index element={<Lazy><PlaceOwnerHome /></Lazy>} />
        <Route path="reservations" element={<RequireAuth><Lazy><PlaceOwnerBookings /></Lazy></RequireAuth>} />
        <Route path="reservations/:id" element={<RequireAuth><Lazy><PlaceOwnerBooking /></Lazy></RequireAuth>} />
        <Route path="sejours" element={<RequireAuth><Lazy><PlaceOwnerStays /></Lazy></RequireAuth>} />
        <Route path="etablissement/:id" element={<RequireAuth><Lazy><PlaceOwnerEstablishment /></Lazy></RequireAuth>} />
        <Route path="finances" element={<RequireAuth><Lazy><PlaceOwnerFinance /></Lazy></RequireAuth>} />
        <Route path="reclamations" element={<RequireAuth><Lazy><OwnerReportsPage /></Lazy></RequireAuth>} />
        <Route path="reclamations/:id" element={<RequireAuth><Lazy><OwnerReportPage /></Lazy></RequireAuth>} />
        <Route path="inscription" element={<Lazy><PlaceClaimPage /></Lazy>} />
        <Route path="parametres" element={<RequireAuth><SettingsPage /></RequireAuth>} />
        <Route path="portefeuille" element={<RequireAuth><WalletPage /></RequireAuth>} />
        <Route path="compte" element={<RequireAuth><AccountPage /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/place" replace />} />
      </Route>
      {/* NOHIVO LINGO: language lessons with real teachers, with its own frame and icon; the account, wallet and messages are the NOHIVO ones. */}
      <Route path="lingo" element={<LingoLayout />}>
        <Route index element={<LingoTeach />} />
        <Route path="prof/:offerId" element={<LingoLearnerGone />} />
        <Route path="reserver/:offerId" element={<LingoLearnerGone />} />
        <Route path="cours" element={<RequireAuth><MyRequestsPage trade="cours-de-langue" base="/lingo/cours" forceAs="pro" title={{ fr: "Cours reçus", en: "Lessons received" }} /></RequireAuth>} />
        <Route path="cours/:id" element={<RequireAuth><RequestDetailPage /></RequireAuth>} />
        <Route path="enseigner" element={<Navigate to="/lingo" replace />} />
        <Route path="messages/:id" element={<RequireAuth><ConversationPage /></RequireAuth>} />
        <Route path="portefeuille" element={<RequireAuth><WalletPage /></RequireAuth>} />
        <Route path="notifications" element={<RequireAuth><NotificationsPage /></RequireAuth>} />
        <Route path="parametres" element={<RequireAuth><SettingsPage /></RequireAuth>} />
        <Route path="compte" element={<RequireAuth><AccountPage /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/lingo" replace />} />
      </Route>
      {/* NOHIVO LINGERIE: the suppliers' application of the Lingerie department; the account, wallet and settings are the NOHIVO ones. */}
      <Route path="lingerie" element={<LingerieLayout />}>
        <Route index element={<StoreSupplierPage />} />
        <Route path="produits" element={<StoreSupplierProductsPage />} />
        <Route path="publier" element={<LingeriePublishPage />} />
        <Route path="parametres" element={<RequireAuth><SettingsPage /></RequireAuth>} />
        <Route path="portefeuille" element={<RequireAuth><WalletPage /></RequireAuth>} />
        <Route path="compte" element={<RequireAuth><AccountPage /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/lingerie" replace />} />
      </Route>
      {/* NOHIVO ADMIN: its own application, sign-in and frame, outside the NOHIVO, PRO and RIDE frames. */}
      <Route path="admin" element={<AdminHostGate />}>
        <Route index element={<AdminHome />} />
        <Route path="verifications" element={<AdminVerifications />} />
        <Route path="verifications/:proId" element={<AdminVerificationDetail />} />
        <Route path="fiches-reclamees" element={<AdminKnownClaims />} />
        <Route path="pressings-prix" element={<AdminPressingRates />} />
        <Route path="workers-prix" element={<AdminWorkersRates />} />
        <Route path="workers-services" element={<AdminTradeProposals />} />
        <Route path="catalogue" element={<AdminCatalog />} />
        <Route path="rejoindre" element={<AdminJoin />} />
        <Route path="recherche" element={<Lazy><AdminSearch /></Lazy>} />
        <Route path="langues" element={<AdminLessons />} />
        <Route path="langues/parametres" element={<AdminLessonSettings />} />
        <Route path="langues/:offerId" element={<AdminLessonDetail />} />
        <Route path="boutique" element={<Navigate to="/admin/store/produits" replace />} />
        <Route path="boutique/*" element={<Navigate to="/admin/store/produits" replace />} />
        <Route path="store" element={<AdminStore />} />
        <Route path="store/parametres" element={<AdminStoreSettings />} />
        <Route path="store/produits" element={<AdminStoreProducts />} />
        <Route path="store/produits/:productId" element={<AdminStoreProductDetail />} />
        <Route path="store/marques" element={<AdminStoreBrands />} />
        <Route path="store/commandes" element={<AdminStoreOrders />} />
        <Route path="store/commandes/:orderId" element={<AdminStoreOrderDetail />} />
        <Route path="store/finance" element={<AdminStoreFinance />} />
        <Route path="store/ventes" element={<AdminStoreSalesSettings />} />
        <Route path="store/sav" element={<AdminStoreClaims />} />
        <Route path="store/sav/:claimId" element={<AdminStoreClaimDetail />} />
        <Route path="store/avis" element={<AdminStoreReviews />} />
        <Route path="store/promotions" element={<AdminStorePromotions />} />
        <Route path="lingerie" element={<AdminLingeriePage />} />
        <Route path="promotions" element={<AdminPromotionsPage />} />
        <Route path="lingerie/articles" element={<AdminLingerieArticlesPage />} />
        <Route path="boutique/corbeilles" element={<AdminBasketsPage />} />
        <Route path="store/fournisseurs" element={<AdminStoreSuppliers />} />
        <Route path="store/echelonne" element={<AdminStoreInstallments />} />
        <Route path="store/echelonne/:planId" element={<AdminStoreInstallmentDetail />} />
        <Route path="store/:shopId" element={<AdminStoreDetail />} />
        <Route path="place" element={<Lazy><AdminPlace /></Lazy>} />
        <Route path="place/reservations" element={<Lazy><AdminPlaceBookings /></Lazy>} />
        <Route path="place/finances" element={<Lazy><AdminPlaceFinance /></Lazy>} />
        <Route path="place/signalements" element={<Lazy><AdminPlaceReports /></Lazy>} />
        <Route path="place/signalements/:id" element={<Lazy><AdminPlaceReport /></Lazy>} />
        <Route path="place/:id" element={<Lazy><AdminPlaceDetail /></Lazy>} />
        <Route path="annonces" element={<AdminListings />} />
        <Route path="prestations" element={<AdminServices />} />
        <Route path="care" element={<AdminCare />} />
        <Route path="care/candidats/:id" element={<AdminCareCandidate />} />
        <Route path="care/demandes/:id" element={<AdminCareRequest />} />
        <Route path="utilisateurs" element={<AdminUsers />} />
        <Route path="pays" element={<AdminCountries />} />
        <Route path="commissions" element={<AdminCommissions />} />
        <Route path="journal" element={<AdminAudit />} />
        <Route path="interventions" element={<AdminBookings />} />
        <Route path="reclamations" element={<AdminDisputes />} />
        <Route path="signalements" element={<AdminReports />} />
        <Route path="encaissements" element={<AdminPayments />} />
        <Route path="livreurs" element={<AdminCouriers />} />
        <Route path="tarifs-courses" element={<AdminMobilityTariffs />} />
        <Route path="lieux" element={<AdminPlaces />} />
        <Route path="abonnements-partenaires" element={<AdminPartnerSubscriptions />} />
        <Route path="repartition" element={<AdminRepartition />} />
        <Route path="litiges-courses" element={<AdminRideDisputes />} />
        <Route path="plaintes-professionnels" element={<AdminProComplaints />} />
        <Route path="performances" element={<AdminPerformance />} />
        <Route path="modele" element={<AdminModelDashboard />} />
        <Route path="courses" element={<AdminRides />} />
        <Route path="taches" element={<AdminTasks />} />
        <Route path="taches/:id" element={<AdminTaskDetail />} />
        <Route path="portefeuilles" element={<AdminWallet />} />
        <Route path="finances" element={<AdminFinances />} />
        <Route path="equipe" element={<AdminTeam />} />
        <Route path="a-valider" element={<AdminApprovals />} />
        <Route path="notifier" element={<AdminZoneMessages />} />
        <Route path="annulations-courses" element={<AdminRideCancellations />} />
        <Route path="assistant" element={<AdminAssistant />} />
        <Route path="store/livraisons" element={<AdminStoreDeliveries />} />
        <Route path="remboursements" element={<Lazy><AdminRefunds /></Lazy>} />
        <Route path="securite" element={<Lazy><AdminSecurity /></Lazy>} />
        <Route path="formation" element={<AdminTraining />} />
        <Route path="comptes-signales" element={<AdminCases />} />
        <Route path="parametres" element={<SettingsPage />} />
        <Route path="primes" element={<AdminBonuses />} />
        <Route path="parrainage" element={<AdminReferrals />} />
      </Route>
    </Routes>
    <AssistantNohivo />
    </>
  );
}
