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

/** Points the install metadata (manifest, home screen name and icon) at NOHIVO PRO while it is shown. */
export function useProInstallMetadata(pro: boolean) {
  useEffect(() => {
    const set = (selector: string, attr: string, value: string) => document.querySelector(selector)?.setAttribute(attr, value);
    set('link[rel="manifest"]', "href", pro ? "/pro.webmanifest" : "/manifest.webmanifest");
    set('link[rel="apple-touch-icon"]', "href", pro ? "/icons/pro-apple-touch-icon.png" : "/icons/apple-touch-icon.png");
    set('meta[name="apple-mobile-web-app-title"]', "content", pro ? "NOHIVO PRO" : "NOHIVO");
    if (pro && !document.title.startsWith("NOHIVO PRO")) document.title = "NOHIVO PRO - Le bon professionnel, partout dans le monde";
    if (!pro && document.title.startsWith("NOHIVO PRO")) document.title = "NOHIVO - Le bon professionnel, partout dans le monde";
  }, [pro]);
}
