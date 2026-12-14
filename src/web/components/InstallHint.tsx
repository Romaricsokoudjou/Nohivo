import { useEffect, useState } from "react";
import { Share, SquarePlus, X } from "lucide-react";
import { useI18n } from "../lib/i18n";

const KEY = "nohivo.installHint.dismissed";

function isIosSafari() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const otherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return ios && !otherBrowser;
}

export function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Explains to iPhone users how to add NOHIVO to their home screen. Safari has no install prompt of its own. */
export function InstallHint({ app = "nohivo" }: { app?: "nohivo" | "pro" | "ride" | "admin" }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [show, setShow] = useState(false);
  const storageKey = app === "nohivo" ? KEY : `${KEY}.${app}`;
  const name = app === "admin" ? "NOHIVO ADMIN" : app === "ride" ? "NOHIVO RIDE" : app === "pro" ? "NOHIVO WORKERS" : "NOHIVO";
  const icon = app === "nohivo" ? "/icons/apple-touch-icon.png" : `/icons/${app}-apple-touch-icon.png`;

  useEffect(() => {
    if (isIosSafari() && !isStandalone() && !localStorage.getItem(storageKey)) {
      const timer = setTimeout(() => setShow(true), 2500);
      return () => clearTimeout(timer);
    }
  }, [storageKey]);

  if (!show) return null;
  const close = () => {
    localStorage.setItem(storageKey, "1");
    setShow(false);
  };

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
        <div>
          <p className="font-semibold text-gold-200">{l(`Installez ${name} sur votre iPhone`, `Install ${name} on your iPhone`)}</p>
          <p className="mt-1 text-sm leading-relaxed text-brand-100">
            {l("Touchez", "Tap")} <Share className="inline h-4 w-4 align-[-2px] text-gold-300" aria-label={l("Partager", "Share")} />{" "}
            {l("puis", "then")} <span className="whitespace-nowrap font-semibold text-white"><SquarePlus className="inline h-4 w-4 align-[-2px] text-gold-300" aria-hidden="true" /> {l("Sur l'écran d'accueil", "Add to Home Screen")}</span>.
          </p>
        </div>
      </div>
    </div>
  );
}
