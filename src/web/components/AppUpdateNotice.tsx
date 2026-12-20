import { useEffect, useRef, useState } from "react";
import { registerPlugin } from "@capacitor/core";
import { Download, RefreshCw } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { androidApkUrl, installedApkBuild, installedApp } from "../lib/platform";

const LATER_KEY = "nohivo.update.later";
const AUTO_KEY = "nohivo.update.auto";

interface UpdaterPlugin {
  install(o: { url: string }): Promise<void>;
  addListener(event: "progress", cb: (p: { percent: number }) => void): Promise<{ remove: () => Promise<void> }>;
}
const NativeUpdater = registerPlugin<UpdaterPlugin>("NohivoUpdater");

type CapacitorGlobal = { isNativePlatform?: () => boolean; isPluginAvailable?: (name: string) => boolean };
function updaterAvailable(): boolean {
  const cap = (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor;
  return !!cap?.isNativePlatform?.() && !!cap.isPluginAvailable?.("NohivoUpdater");
}

function readSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeSession(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* comes back at the next opening */
  }
}

type Phase = "downloading" | "installer" | "failed" | "not_allowed";

/**
 * Android applications older than the newest published build (read from the server, which reads the
 * release once all six APKs are uploaded). Applications that carry the updater download the new APK by
 * themselves and open Android's installer, where one tap on "Update" is enough. Older applications, signed
 * for testing, show the steps of one last reinstall. The account also gets one notification per new version.
 * Nothing on the website or the iPhone icon, which are always up to date.
 */
export function AppUpdateNotice() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user } = useAuth();
  const installed = installedApkBuild();
  const app = installedApp();
  const [latest, setLatest] = useState<number | null>(null);
  const [hidden, setHidden] = useState(false);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [percent, setPercent] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    if (installed === null || app === null) return;
    let alive = true;
    api
      .get<{ build: number | null }>("/app/android-version")
      .then((r) => {
        if (alive) setLatest(r.build);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [installed, app]);

  const outdated = installed !== null && app !== null && latest !== null && installed < latest;
  const automatic = outdated && updaterAvailable();

  useEffect(() => {
    if (outdated) setHidden(readSession(LATER_KEY) === String(latest));
  }, [outdated, latest]);

  useEffect(() => {
    if (!outdated || !user || !app) return;
    void api.post("/me/app-update", { app, installed }).catch(() => null);
  }, [outdated, user, app, installed]);

  const update = async () => {
    if (!app) return;
    setPhase("downloading");
    setPercent(0);
    const listener = await NativeUpdater.addListener("progress", (p) => setPercent(p.percent)).catch(() => null);
    try {
      await NativeUpdater.install({ url: androidApkUrl(app) });
      setPhase("installer");
    } catch (e) {
      const code = (e as { message?: string })?.message ?? "";
      setPhase(code === "install_not_allowed" ? "not_allowed" : code === "already_up_to_date" ? null : "failed");
    } finally {
      void listener?.remove();
    }
  };

  // Starts by itself once per opening of the application for each new version.
  useEffect(() => {
    if (!automatic || started.current || readSession(AUTO_KEY) === String(latest)) return;
    started.current = true;
    writeSession(AUTO_KEY, String(latest));
    void update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [automatic, latest]);

  if (!outdated || !app) return null;
  const later = () => {
    writeSession(LATER_KEY, String(latest));
    setHidden(true);
  };

  if (automatic) {
    if (phase === null && hidden) return null;
    return (
      <div role="status" className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-md">
        <div className="card space-y-3 p-4 shadow-lg">
          <div className="flex items-center gap-3">
            <RefreshCw className={`h-6 w-6 shrink-0 text-gold-500 ${phase === "downloading" ? "animate-spin" : ""}`} aria-hidden="true" />
            <p className="text-sm font-semibold text-ink">
              {phase === "downloading"
                ? l(`Mise à jour en cours… ${percent} %`, `Updating… ${percent}%`)
                : phase === "installer"
                  ? l("Touchez « Mettre à jour ».", "Tap “Update”.")
                  : phase === "not_allowed"
                    ? l("Autorisez l'installation des mises à jour, puis réessayez.", "Allow installing updates, then try again.")
                    : phase === "failed"
                      ? l("La mise à jour n'a pas abouti.", "The update did not finish.")
                      : l("Nouvelle version disponible", "New version available")}
            </p>
          </div>
          {phase !== "downloading" && (
            <div className="flex gap-2">
              <button type="button" className="btn-primary flex-1" onClick={() => void update()}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                {l("Mettre à jour", "Update")}
              </button>
              <button
                type="button"
                className="px-3 text-sm font-semibold text-slate-500"
                onClick={() => {
                  later();
                  setPhase(null);
                }}
              >
                {l("Plus tard", "Later")}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (hidden) return null;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="app-update-title" className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-3 sm:items-center">
      <div className="card w-full max-w-md space-y-4 p-6">
        <div className="flex items-center gap-3">
          <RefreshCw className="h-7 w-7 shrink-0 text-gold-500" aria-hidden="true" />
          <h2 id="app-update-title" className="text-lg font-bold text-ink">{l("Nouvelle version disponible", "New version available")}</h2>
        </div>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
          <li>{l("Touchez « Télécharger » ci-dessous.", "Tap “Download” below.")}</li>
          <li>{l("Désinstallez cette application : appui long sur son icône, puis « Désinstaller ».", "Uninstall this app: long-press its icon, then “Uninstall”.")}</li>
          <li>{l("Ouvrez le fichier téléchargé et autorisez l'installation.", "Open the downloaded file and allow the installation.")}</li>
          <li>{l("Ouvrez la nouvelle application et reconnectez-vous.", "Open the new app and sign in again.")}</li>
        </ol>
        <p className="text-xs text-slate-500">{l("C'est la dernière fois : ensuite, l'application se mettra à jour toute seule.", "This is the last time: after this, the app updates itself.")}</p>
        <a href={androidApkUrl(app)} rel="noopener" className="btn-primary w-full">
          <Download className="h-4 w-4" aria-hidden="true" />
          {l("Télécharger", "Download")}
        </a>
        <button type="button" className="w-full py-2 text-sm font-semibold text-slate-500" onClick={later}>
          {l("Plus tard", "Later")}
        </button>
      </div>
    </div>
  );
}
