/**
 * The application whose frame a shared page (Mon compte, Paramètres) is shown in, from its address: "/store", "/place",
 * "/admin", or "" for NOHIVO, NOHIVO WORKERS and NOHIVO RIDE (they share the main frame). Links stay inside that application.
 */
export function appBase(pathname: string): "" | "/store" | "/place" | "/admin" | "/lingerie" {
  if (pathname === "/store" || pathname.startsWith("/store/")) return "/store";
  if (pathname === "/place" || pathname.startsWith("/place/")) return "/place";
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "/admin";
  if (pathname === "/lingerie" || pathname.startsWith("/lingerie/")) return "/lingerie";
  return "";
}
