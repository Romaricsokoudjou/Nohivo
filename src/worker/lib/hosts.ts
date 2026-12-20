/**
 * NOHIVO ADMIN has its own address, apart from the public site: admin.nohivo.space.
 * The public site no longer opens the ADMIN pages (they move to the admin address) nor answers the ADMIN API.
 * Other hosts (local, previews) keep everything on one address.
 */
export const ADMIN_HOST = "admin.nohivo.space";
export const PUBLIC_HOSTS = ["nohivo.space", "www.nohivo.space"];

export const isAdminPath = (path: string) => path === "/admin" || path.startsWith("/admin/");
export const isAdminApiPath = (path: string) => path === "/api/v1/admin" || path.startsWith("/api/v1/admin/");

/** What to do with a request, from its address: go on, move to another address, or refuse. */
export function hostDecision(url: URL): { kind: "next" } | { kind: "redirect"; to: string; status: 301 | 302 } | { kind: "not_found" } {
  if (PUBLIC_HOSTS.includes(url.hostname)) {
    if (isAdminPath(url.pathname)) return { kind: "redirect", to: `https://${ADMIN_HOST}${url.pathname}${url.search}`, status: 301 };
    if (isAdminApiPath(url.pathname)) return { kind: "not_found" };
  }
  if (url.hostname === ADMIN_HOST && url.pathname === "/") return { kind: "redirect", to: `/admin${url.search}`, status: 302 };
  return { kind: "next" };
}

/** The origins allowed to sign in with a passkey (the key is tied to nohivo.space, which covers admin.nohivo.space). */
export function passkeyOrigins(appUrl: string): string[] {
  const main = new URL(appUrl);
  return main.hostname === "nohivo.space" ? [main.origin, `https://${ADMIN_HOST}`] : [main.origin];
}
