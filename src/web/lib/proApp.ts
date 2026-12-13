import { useEffect } from "react";
import { useLocation } from "react-router";
import { useAuth } from "./auth";
import { isProApp } from "./platform";

/** Pages that belong to NOHIVO PRO even for a visitor who is not signed in yet. */
const PRO_PATHS = ["/pro", "/devenir-pro"];

/**
 * True when the interface shows NOHIVO PRO (professionals' application) instead of NOHIVO (clients):
 * a signed-in professional, the NOHIVO PRO app itself, or a NOHIVO PRO page.
 */
export function useProChrome(): boolean {
  const { user } = useAuth();
  const { pathname, search } = useLocation();
  if (user?.roles.includes("pro")) return true;
  if (isProApp()) return true;
  // Signing in from NOHIVO PRO (the welcome screen sends ?next=/pro).
  if (new URLSearchParams(search).get("next")?.startsWith("/pro")) return true;
  return PRO_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

export type AppKind = "nohivo" | "pro" | "ride" | "admin";

const APP_META: Record<AppKind, { manifest: string; icon: string; name: string; title: string }> = {
  nohivo: { manifest: "/manifest.webmanifest", icon: "/icons/apple-touch-icon.png", name: "NOHIVO", title: "NOHIVO - Le bon professionnel, partout dans le monde" },
  pro: { manifest: "/pro.webmanifest", icon: "/icons/pro-apple-touch-icon.png", name: "NOHIVO PRO", title: "NOHIVO PRO - Le bon professionnel, partout dans le monde" },
  ride: { manifest: "/ride.webmanifest", icon: "/icons/ride-apple-touch-icon.png", name: "NOHIVO RIDE", title: "NOHIVO RIDE - Votre activité, votre liberté" },
  admin: { manifest: "/admin.webmanifest", icon: "/icons/admin-apple-touch-icon.png", name: "NOHIVO ADMIN", title: "NOHIVO ADMIN - Contrôle et gestion de la plateforme" },
};

/** Points the install metadata (manifest, home screen name and icon) at the application shown: NOHIVO, NOHIVO PRO, NOHIVO RIDE or NOHIVO ADMIN. */
export function useAppInstallMetadata(app: AppKind) {
  useEffect(() => {
    const set = (selector: string, attr: string, value: string) => document.querySelector(selector)?.setAttribute(attr, value);
    const meta = APP_META[app];
    set('link[rel="manifest"]', "href", meta.manifest);
    set('link[rel="apple-touch-icon"]', "href", meta.icon);
    set('meta[name="apple-mobile-web-app-title"]', "content", meta.name);
    const current = (Object.keys(APP_META) as AppKind[]).find((k) => k !== "nohivo" && document.title.startsWith(APP_META[k].name)) ?? "nohivo";
    if (current !== app) document.title = meta.title;
  }, [app]);
}
