
/** Where the interface is running: the website in a browser, or one of the mobile apps. */

type CapacitorGlobal = { isNativePlatform?: () => boolean };

/** Public address of the website, shown to professionals who must sign up there. */
export const WEBSITE_URL = "https://nohivo.space";

/** Android APKs, rebuilt and republished at the same addresses on every release: one per NOHIVO application. */
const APK_BASE = "https://github.com/Romaricsokoudjou/Nohivo/releases/download/android/";
export const ANDROID_APK_URL = APK_BASE + "nohivo.apk";

export type InstallableApp = "nohivo" | "pro" | "ride" | "store" | "place" | "admin" | "lingo" | "lingerie";

export function androidApkUrl(app: InstallableApp): string {
  if (app === "nohivo") return ANDROID_APK_URL;
  return `${APK_BASE}nohivo-${app === "pro" ? "workers" : app}.apk`;
}

/** True inside any of the NOHIVO Android applications (Capacitor), whichever space it opens. */
export function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor;
  return !!cap?.isNativePlatform?.() || /Nohivo\w*App/.test(navigator.userAgent);
}

const PRO_APP_KEY = "nohivo-app";

/**
 * True inside NOHIVO PRO, the professionals' application: the PRO Android app (user agent NohivoProApp),
 * or the site installed from NOHIVO PRO (it opens on /pro?source=pro-app). The flag lives in sessionStorage,
 * so a professional who opens the PRO app never turns the consumer site of the same browser into PRO.
 */
export function isProApp(): boolean {
  if (typeof window === "undefined") return false;
  if (/NohivoProApp/.test(navigator.userAgent)) return true;
  try {
    if (new URLSearchParams(window.location.search).get("source") === "pro-app") sessionStorage.setItem(PRO_APP_KEY, "pro");
    return sessionStorage.getItem(PRO_APP_KEY) === "pro";
  } catch {
    return false;
  }
}

/**
 * True inside the consumer Android app (Capacitor) or the consumer iPhone app (site added to the home screen).
 * NOHIVO PRO is not a consumer app: professionals can sign up and manage everything there.
 * In the apps, only client accounts can be created: professionals sign up on the website.
 */
export function isMobileApp(): boolean {
  if (typeof window === "undefined") return false;
  if (isProApp()) return false;
  const cap = (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  if (/NohivoApp/.test(navigator.userAgent)) return true;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Address of the guided professional sign-up on the website. */
export const PRO_SIGNUP_PATH = "/devenir-pro/inscription";

/**
 * Opens a page of the website outside the app: in the system browser on Android,
 * in Safari from the iPhone app. Returns false when nothing could be opened.
 */
export async function openOnWebsite(path: string): Promise<boolean> {
  const url = WEBSITE_URL + path;
  try {
    const { Browser } = await import("@capacitor/browser");
    await Browser.open({ url });
    return true;
  } catch {
    // Older Android builds have no browser plugin: fall back to a new window.
    return !!window.open(url, "_blank", "noopener");
  }
}

/** Newest build of the NOHIVO Android applications (android/apk-version.json), shipped with the site. */

/**
 * Build of the NOHIVO Android application this page runs in ("NohivoBuild/N" in its user agent), 1 for the
 * applications installed before the number existed, null on the website and in the iPhone icon (always up to date).
 */
export function installedApkBuild(): number | null {
  if (typeof navigator === "undefined" || !/Nohivo\w*App/.test(navigator.userAgent)) return null;
  const m = navigator.userAgent.match(/NohivoBuild\/(\d+)/);
  return m ? Number(m[1]) : 1;
}

/** Which NOHIVO Android application this is, from its user agent. */
export function installedApp(): InstallableApp | null {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (/NohivoProApp/.test(ua)) return "pro";
  if (/NohivoRideApp/.test(ua)) return "ride";
  if (/NohivoStoreApp/.test(ua)) return "store";
  if (/NohivoPlaceApp/.test(ua)) return "place";
  if (/NohivoAdminApp/.test(ua)) return "admin";
  if (/NohivoLingoApp/.test(ua)) return "lingo";
  if (/NohivoLingerieApp/.test(ua)) return "lingerie";
  if (/NohivoApp/.test(ua)) return "nohivo";
  return null;
}
