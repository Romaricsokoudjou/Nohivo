import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { Download, Share, SquarePlus, X } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { androidApkUrl, isNativeApp, type InstallableApp } from "../lib/platform";

function isIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isAndroid() {
  return /Android/i.test(navigator.userAgent);
}

export function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

const NAMES: Record<InstallableApp, string> = {
  nohivo: "NOHIVO",
  pro: "NOHIVO WORKERS",
  ride: "NOHIVO RIDE",
  store: "NOHIVO STORE",
  place: "NOHIVO PLACE",
  lingo: "NOHIVO LINGO",
  lingerie: "NOHIVO LINGERIE",
  admin: "NOHIVO ADMIN",
};

/** First part of the address: the section of the site the visitor is in (accueil, boutique, hebergement...). */
function sectionOf(pathname: string) {
  return pathname.split("/")[1] ?? "";
}

/**
 * Offers to install the NOHIVO application shown, on a phone browser only: the APK on Android,
 * the two steps to the home screen on iPhone (Safari has no install prompt of its own).
 * Shown at every load of the site and every time the visitor moves to another section;
 * closed, it stays closed until the next reload or the next section. Nothing inside an installed app.
 */
export function InstallHint({ app = "nohivo" }: { app?: InstallableApp }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [show, setShow] = useState<"android" | "ios" | null>(null);
  const name = NAMES[app];
  const icon = app === "nohivo" ? "/icons/apple-touch-icon.png" : `/icons/${app}-apple-touch-icon.png`;
  const section = sectionOf(useLocation().pathname);

  useEffect(() => {
    setShow(null);
    if (isNativeApp() || isStandalone()) return;
    const kind = isAndroid() ? "android" : isIos() ? "ios" : null;
    if (!kind) return;
    const timer = setTimeout(() => setShow(kind), 1500);
    return () => clearTimeout(timer);
  }, [section]);

  if (!show) return null;
  const close = () => setShow(null);

  return (
    <div
      role="dialog"
      aria-label={l("Installer l'application", "Install the app")}
      className="fixed inset-x-3 z-50 rounded-2xl border border-gold-300/50 bg-brand-900 p-4 text-white shadow-2xl md:hidden"
      style={{ bottom: "calc(env(safe-area-inset-bottom) + 92px)" }}
    >
      <button onClick={close} className="absolute right-3 top-3 text-brand-200" aria-label={l("Fermer", "Close")}>
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
      <div className="flex items-start gap-3 pr-6">
        <img src={icon} alt="" className="h-12 w-12 rounded-xl" />
        {show === "android" ? (
          <div>
            <p className="font-semibold text-gold-200">{l(`Installez ${name}`, `Install ${name}`)}</p>
            <p className="mt-1 text-sm leading-relaxed text-brand-100">{l("Ouvrez le fichier puis autorisez l'installation.", "Open the file, then allow the installation.")}</p>
          </div>
        ) : (
          <div>
            <p className="font-semibold text-gold-200">{l(`Installez ${name} sur votre iPhone`, `Install ${name} on your iPhone`)}</p>
            <p className="mt-1 text-sm leading-relaxed text-brand-100">
              {l("Touchez", "Tap")} <Share className="inline h-4 w-4 align-[-2px] text-gold-300" aria-label={l("Partager", "Share")} />{" "}
              {l("puis", "then")} <span className="whitespace-nowrap font-semibold text-white"><SquarePlus className="inline h-4 w-4 align-[-2px] text-gold-300" aria-hidden="true" /> {l("Sur l'écran d'accueil", "Add to Home Screen")}</span>.
            </p>
          </div>
        )}
      </div>
      {show === "android" && (
        <a href={androidApkUrl(app)} onClick={close} rel="noopener" className="btn-primary mt-3 w-full">
          <Download className="h-4 w-4" aria-hidden="true" />
          {l("Télécharger l'application (APK)", "Download the app (APK)")}
        </a>
      )}
    </div>
  );
}
