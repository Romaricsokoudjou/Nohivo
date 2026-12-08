import type { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { Layout } from "./components/Layout";
import { Spinner } from "./components/ui";
import { useAuth } from "./lib/auth";
import { useI18n } from "./lib/i18n";
import { HomePage } from "./pages/Home";
import { SearchPage } from "./pages/Search";
import { ProProfilePage } from "./pages/ProProfile";
import { LoginPage, RegisterPage } from "./pages/Auth";
import { AccountPage } from "./pages/Account";
import { ProDashboard } from "./pages/pro/ProDashboard";
import { AdminLayout } from "./pages/admin/AdminLayout";
import { AdminHome } from "./pages/admin/AdminHome";
import { AdminVerifications, AdminVerificationDetail } from "./pages/admin/AdminVerifications";
import { AdminCatalog } from "./pages/admin/AdminCatalog";
import { AdminUsers } from "./pages/admin/AdminUsers";
import { AdminCountries } from "./pages/admin/AdminCountries";
import { AdminCommissions } from "./pages/admin/AdminCommissions";
import { AdminAudit } from "./pages/admin/AdminAudit";

function RequireAuth({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to={`/connexion?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (admin && !user.adminRole) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function NotFound() {
  const { t } = useI18n();
  return <div className="py-24 text-center text-lg text-slate-600">{t("notFound")}</div>;
}

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="recherche" element={<SearchPage />} />
        <Route path="p/:slug" element={<ProProfilePage />} />
        <Route path="connexion" element={<LoginPage />} />
        <Route path="inscription" element={<RegisterPage />} />
        <Route path="compte" element={<RequireAuth><AccountPage /></RequireAuth>} />
        <Route path="pro" element={<RequireAuth><ProDashboard /></RequireAuth>} />
        <Route path="admin" element={<RequireAuth admin><AdminLayout /></RequireAuth>}>
          <Route index element={<AdminHome />} />
          <Route path="verifications" element={<AdminVerifications />} />
          <Route path="verifications/:proId" element={<AdminVerificationDetail />} />
          <Route path="catalogue" element={<AdminCatalog />} />
          <Route path="utilisateurs" element={<AdminUsers />} />
          <Route path="pays" element={<AdminCountries />} />
          <Route path="commissions" element={<AdminCommissions />} />
          <Route path="journal" element={<AdminAudit />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
