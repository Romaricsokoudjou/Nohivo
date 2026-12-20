import { useEffect } from "react";
import { useLocation } from "react-router";
import { isProApp } from "./platform";
import { isClientApp, isProPath, lastSpace, rememberSpace } from "./space";

/**
 * True when the interface shows NOHIVO PRO (professionals' application) instead of NOHIVO (clients):
 * a NOHIVO PRO page, the NOHIVO PRO app itself, a sign-in started from NOHIVO PRO, or a shared page (wallet,
 * messages...) opened from NOHIVO PRO in this tab. Having a professional account is not enough: the clients'
 * app and the clients' pages stay NOHIVO for a professional too.
 */
export function useProChrome(): boolean {
  const { pathname, search } = useLocation();
  if (isProPath(pathname)) {
    rememberSpace("pro");
    return true;
  }
  if (isProApp()) return true;
  // Signing in from NOHIVO PRO (the welcome screen sends ?next=/pro).
  if (new URLSearchParams(search).get("next")?.startsWith("/pro")) return true;
  if (isClientApp()) return false;
  return lastSpace() === "pro";
}

export type AppKind = "nohivo" | "pro" | "ride" | "admin" | "store" | "place" | "lingo";

const APP_META: Record<AppKind, { manifest: string; icon: string; name: string; title: string }> = {
  nohivo: { manifest: "/manifest.webmanifest", icon: "/icons/apple-touch-icon.png", name: "NOHIVO", title: "NOHIVO - Le bon professionnel, partout dans le monde" },
  pro: { manifest: "/pro.webmanifest", icon: "/icons/pro-apple-touch-icon.png", name: "Nohivo Workers", title: "NOHIVO WORKERS - Le bon professionnel, partout dans le monde" },
  ride: { manifest: "/ride.webmanifest", icon: "/icons/ride-apple-touch-icon.png", name: "NOHIVO RIDE", title: "NOHIVO RIDE - Votre activité, votre liberté" },
  admin: { manifest: "/admin.webmanifest", icon: "/icons/admin-apple-touch-icon.png", name: "NOHIVO ADMIN", title: "NOHIVO ADMIN - Contrôle et gestion de la plateforme" },
  store: { manifest: "/store.webmanifest", icon: "/icons/store-apple-touch-icon.png", name: "NOHIVO STORE", title: "NOHIVO STORE - Espace vendeurs" },
  place: { manifest: "/place.webmanifest", icon: "/icons/place-apple-touch-icon.png", name: "NOHIVO PLACE", title: "NOHIVO PLACE - Espace propriétaires" },
  lingo: { manifest: "/lingo.webmanifest", icon: "/icons/lingo-apple-touch-icon.png", name: "NOHIVO LINGO", title: "NOHIVO LINGO - Les langues nous rapprochent." },
};

/** Points the install metadata (manifest, home screen name and icon) at the application shown: NOHIVO, NOHIVO PRO, NOHIVO RIDE or NOHIVO ADMIN. */
export function useAppInstallMetadata(app: AppKind) {
  useEffect(() => {
    const set = (selector: string, attr: string, value: string) => document.querySelector(selector)?.setAttribute(attr, value);
    const meta = APP_META[app];
    set('link[rel="manifest"]', "href", meta.manifest);
    set('link[rel="apple-touch-icon"]', "href", meta.icon);
    set('meta[name="apple-mobile-web-app-title"]', "content", meta.name);
    const current = (Object.keys(APP_META) as AppKind[]).find((k) => k !== "nohivo" && document.title.startsWith(APP_META[k].title.split(" - ")[0])) ?? "nohivo";
    if (current !== app) document.title = meta.title;
  }, [app]);
}
