/**
 * The application the user is in, kept for this tab (sessionStorage): NOHIVO RIDE or NOHIVO PRO.
 * Shared pages (wallet, messages, notifications...) keep the frame of the application the user came from,
 * so a driver who opens the wallet from NOHIVO RIDE stays in NOHIVO RIDE, even if the same account is also a professional.
 */
export type Space = "nohivo" | "pro" | "ride";

const KEY = "nohivo-space";

export function lastSpace(): Space | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return v === "nohivo" || v === "pro" || v === "ride" ? v : null;
  } catch {
    return null;
  }
}

export function rememberSpace(space: Space) {
  try {
    if (sessionStorage.getItem(KEY) !== space) sessionStorage.setItem(KEY, space);
  } catch {
    /* private browsing: nothing kept */
  }
}

const isUnder = (pathname: string, base: string) => pathname === base || pathname.startsWith(base + "/");

/** Pages that belong to NOHIVO PRO even for a visitor who is not signed in yet. */
export const PRO_PATHS = ["/pro", "/devenir-pro"];

export const isProPath = (pathname: string) => PRO_PATHS.some((p) => isUnder(pathname, p));
export const isRidePath = (pathname: string) => isUnder(pathname, "/ride");

const CLIENT_APP_KEY = "nohivo-client-app";

/**
 * True inside the clients' NOHIVO app: the icon installed from the home screen (it opens on /?source=app) or the
 * future store app (its user agent says NohivoApp). This app always opens on the clients' side, even when the
 * account is also a professional: NOHIVO PRO has its own icon.
 */
export function isClientApp(): boolean {
  if (typeof window === "undefined") return false;
  if (/NohivoApp/.test(navigator.userAgent)) return true;
  try {
    if (new URLSearchParams(window.location.search).get("source") === "app") sessionStorage.setItem(CLIENT_APP_KEY, "client");
    return sessionStorage.getItem(CLIENT_APP_KEY) === "client";
  } catch {
    return false;
  }
}

const ADMIN_APP_KEY = "nohivo-admin-app";

/**
 * True inside NOHIVO ADMIN: its Android app (user agent NohivoAdminApp) or the icon installed on the home screen (it opens on /admin?source=admin-app).
 * The flag lives in sessionStorage, like NOHIVO PRO and NOHIVO RIDE.
 */
export function isAdminApp(): boolean {
  if (typeof window === "undefined") return false;
  if (/NohivoAdminApp/.test(navigator.userAgent)) return true;
  try {
    if (new URLSearchParams(window.location.search).get("source") === "admin-app") sessionStorage.setItem(ADMIN_APP_KEY, "admin");
    return sessionStorage.getItem(ADMIN_APP_KEY) === "admin";
  } catch {
    return false;
  }
}

const STORE_APP_KEY = "nohivo-store-app";

/**
 * True inside NOHIVO STORE: its Android app (user agent NohivoStoreApp) or the icon installed on the home screen (it opens on /store?source=store-app).
 * The flag lives in sessionStorage, like the other NOHIVO applications.
 */
export function isStoreApp(): boolean {
  if (typeof window === "undefined") return false;
  if (/NohivoStoreApp/.test(navigator.userAgent)) return true;
  try {
    if (new URLSearchParams(window.location.search).get("source") === "store-app") sessionStorage.setItem(STORE_APP_KEY, "store");
    return sessionStorage.getItem(STORE_APP_KEY) === "store";
  } catch {
    return false;
  }
}

const PLACE_APP_KEY = "nohivo-place-app";

/** True inside NOHIVO PLACE (owners): its Android app (user agent NohivoPlaceApp) or the icon installed on the home screen (it opens on /place?source=place-app). */
export function isPlaceApp(): boolean {
  if (typeof window === "undefined") return false;
  if (/NohivoPlaceApp/.test(navigator.userAgent)) return true;
  try {
    if (new URLSearchParams(window.location.search).get("source") === "place-app") sessionStorage.setItem(PLACE_APP_KEY, "place");
    return sessionStorage.getItem(PLACE_APP_KEY) === "place";
  } catch {
    return false;
  }
}

const LINGO_APP_KEY = "nohivo-lingo-app";

/** True inside NOHIVO LINGO: its Android app (user agent NohivoLingoApp) or the icon installed on the home screen (/lingo?source=lingo-app). */
export function isLingoApp(): boolean {
  if (typeof window === "undefined") return false;
  if (/NohivoLingoApp/.test(navigator.userAgent)) return true;
  try {
    if (new URLSearchParams(window.location.search).get("source") === "lingo-app") sessionStorage.setItem(LINGO_APP_KEY, "lingo");
    return sessionStorage.getItem(LINGO_APP_KEY) === "lingo";
  } catch {
    return false;
  }
}

const LINGERIE_APP_KEY = "nohivo-lingerie-app";

/** True inside NOHIVO LINGERIE (suppliers): its Android app (user agent NohivoLingerieApp) or the icon installed on the home screen (/lingerie?source=lingerie-app). */
export function isLingerieApp(): boolean {
  if (typeof window === "undefined") return false;
  if (/NohivoLingerieApp/.test(navigator.userAgent)) return true;
  try {
    if (new URLSearchParams(window.location.search).get("source") === "lingerie-app") sessionStorage.setItem(LINGERIE_APP_KEY, "lingerie");
    return sessionStorage.getItem(LINGERIE_APP_KEY) === "lingerie";
  } catch {
    return false;
  }
}
