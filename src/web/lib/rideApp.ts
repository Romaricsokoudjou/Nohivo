import { useLocation } from "react-router";
import { isProPath, isRidePath, lastSpace, rememberSpace } from "./space";

const RIDE_APP_KEY = "nohivo-ride-app";

/** Pages that belong to NOHIVO RIDE, the drivers' and riders' application. */
export const RIDE_HOME = "/ride";

/**
 * True inside NOHIVO RIDE itself: the RIDE Android app (user agent NohivoRideApp), or the site installed
 * from NOHIVO RIDE (it opens on /ride?source=ride-app). The flag lives in sessionStorage, so a driver who opens
 * NOHIVO RIDE never turns the consumer site of the same browser into RIDE.
 */
export function isRideApp(): boolean {
  if (typeof window === "undefined") return false;
  if (/NohivoRideApp/.test(navigator.userAgent)) return true;
  try {
    if (new URLSearchParams(window.location.search).get("source") === "ride-app") sessionStorage.setItem(RIDE_APP_KEY, "ride");
    return sessionStorage.getItem(RIDE_APP_KEY) === "ride";
  } catch {
    return false;
  }
}

/**
 * True when the interface shows NOHIVO RIDE: a NOHIVO RIDE page, the RIDE app itself, a sign-in or
 * sign-up started from NOHIVO RIDE (?next=/ride or ?type=driver), or a shared page (wallet, messages...)
 * opened from NOHIVO RIDE in this tab.
 */
export function useRideChrome(): boolean {
  const { pathname, search } = useLocation();
  if (isRidePath(pathname)) {
    rememberSpace("ride");
    return true;
  }
  if (isRideApp()) return true;
  const params = new URLSearchParams(search);
  if (params.get("next")?.startsWith(RIDE_HOME) || params.get("type") === "driver") return true;
  if (isProPath(pathname)) return false;
  return lastSpace() === "ride";
}
