/** Where the interface is running: the website in a browser, or one of the mobile apps. */

type CapacitorGlobal = { isNativePlatform?: () => boolean };

/** Public address of the website, shown to professionals who must sign up there. */
export const WEBSITE_URL = "https://nohivo.tonymc522.workers.dev";

/** Android APK, rebuilt and republished at the same address on every release. */
export const ANDROID_APK_URL = "https://github.com/Romaricsokoudjou/Nohivo/releases/download/android/nohivo.apk";

/**
 * True inside the Android app (Capacitor) or the iPhone app (site added to the home screen).
 * In the apps, only client accounts can be created: professionals sign up on the website.
 */
export function isMobileApp(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  if (/NohivoApp/.test(navigator.userAgent)) return true;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
