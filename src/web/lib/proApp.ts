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

export type AppKind = "nohivo" | "pro" | "ride" | "admin" | "store" | "place" | "lingo" | "lingerie";

const APP_META: Record<AppKind, { manifest: string; icon: string; name: string; title: string }> = {
  nohivo: { manifest: "/manifest.webmanifest", icon: "/icons/apple-touch-icon.png", name: "NOHIVO", title: "NOHIVO - Le bon professionnel, partout dans le monde" },
  pro: { manifest: "/pro.webmanifest", icon: "/icons/pro-apple-touch-icon.png", name: "Nohivo Workers", title: "NOHIVO WORKERS - Le bon professionnel, partout dans le monde" },
  ride: { manifest: "/ride.webmanifest", icon: "/icons/ride-apple-touch-icon.png", name: "NOHIVO RIDE", title: "NOHIVO RIDE - Votre activité, votre liberté" },
  admin: { manifest: "/admin.webmanifest", icon: "/icons/admin-apple-touch-icon.png", name: "NOHIVO ADMIN", title: "NOHIVO ADMIN - Contrôle et gestion de la plateforme" },
  store: { manifest: "/store.webmanifest", icon: "/icons/store-apple-touch-icon.png", name: "NOHIVO STORE", title: "NOHIVO STORE - Espace vendeurs" },
  place: { manifest: "/place.webmanifest", icon: "/icons/place-apple-touch-icon.png", name: "NOHIVO PLACE", title: "NOHIVO PLACE - Espace propriétaires" },
  lingo: { manifest: "/lingo.webmanifest", icon: "/icons/lingo-apple-touch-icon.png", name: "NOHIVO LINGO", title: "NOHIVO LINGO - Les langues nous rapprochent." },
  lingerie: { manifest: "/lingerie.webmanifest", icon: "/icons/lingerie-apple-touch-icon.png", name: "NOHIVO LINGERIE", title: "NOHIVO LINGERIE - Espace fournisseurs" },
};

/** The manifest the server put in the page when it was loaded (before any change made here). */
const LOADED_MANIFEST = typeof document !== "undefined" ? document.querySelector('link[rel="manifest"]')?.getAttribute("href") ?? null : null;

function standalone() {
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * Points the install metadata (manifest, home screen name and icon) at the application shown: NOHIVO, NOHIVO PRO, NOHIVO RIDE or NOHIVO ADMIN.
 * `fullPage`: the server names this application itself (LINGO, STORE, PLACE). iPhone reads the manifest only when the
 * page loads, so a page reached from NOHIVO without reloading would be added to the home screen as NOHIVO (Romaric,
 * 2026-12-21 : « L'application de Nohivo lingo, s'ouvre toujours en Nohivo »): in the browser, the page reloads once.
 */
export function useAppInstallMetadata(app: AppKind, opts?: { fullPage?: boolean }) {
  useEffect(() => {
    if (!opts?.fullPage || standalone() || LOADED_MANIFEST === APP_META[app].manifest) return;
    const key = `nohivo.reloaded:${app}`;
    try {
      // Never twice in a row (a page the server would not name: no reload loop).
      if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) < 15_000) return;
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      return;
    }
    window.location.replace(window.location.href);
  }, [app, opts?.fullPage]);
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
