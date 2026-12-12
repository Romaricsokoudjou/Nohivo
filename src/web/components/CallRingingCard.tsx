import { useEffect, useState } from "react";
import { BellOff, BellRing, Smartphone } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { disablePush, enablePush, isAndroidApp, pushStatus, testPush, type PushStatus } from "../lib/push";
import { WEBSITE_URL } from "../lib/platform";
import { Alert } from "./ui";
import { pick } from "../lib/lang";

/**
 * Lets a user make incoming calls ring on this device even when NOHIVO is closed
 * (push notifications). Shown on the account page and in the professional space.
 * With `compact`, nothing is shown once ringing is on.
 */
export function CallRingingCard({ compact = false }: { compact?: boolean }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string, vars?: readonly (string | number)[]) => pick(lang, fr, en, vars);
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "success" | "error" | "info"; text: string } | null>(null);

  useEffect(() => {
    void pushStatus().then(setStatus).catch(() => setStatus("unsupported"));
  }, []);

  if (!status) return null;
  if (compact && (status === "on" || status === "unsupported")) return null;

  const run = async (fn: () => Promise<PushStatus>) => {
    setBusy(true);
    setMsg(null);
    try {
      const next = await fn();
      setStatus(next);
      if (next === "on") setMsg({ kind: "success", text: l("La sonnerie des appels est activée sur cet appareil.", "Call ringing is on for this device.") });
      if (next === "denied") setMsg({ kind: "error", text: l("Les notifications sont bloquées. Autorisez-les dans les réglages du navigateur ou du téléphone, puis réessayez.", "Notifications are blocked. Allow them in your browser or phone settings, then try again.") });
    } catch {
      setMsg({ kind: "error", text: l("Activation impossible pour le moment. Réessayez.", "Could not turn it on right now. Try again.") });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await testPush();
      setMsg(r.sent > 0
        ? { kind: "info", text: l("Appel de test envoyé. Fermez l'application : la notification doit arriver dans quelques secondes.", "Test call sent. Close the app: the notification should arrive within seconds.") }
        : { kind: "error", text: l("Aucun appareil n'a reçu le test. Désactivez puis réactivez la sonnerie.", "No device received the test. Turn ringing off and on again.") });
    } catch {
      setMsg({ kind: "error", text: l("Patientez quelques secondes avant un nouveau test.", "Wait a few seconds before another test.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card space-y-3 p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-200">
          {status === "on" ? <BellRing className="h-5 w-5" aria-hidden="true" /> : status === "needs_install" || status === "unsupported" ? <Smartphone className="h-5 w-5" aria-hidden="true" /> : <BellOff className="h-5 w-5" aria-hidden="true" />}
        </span>
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-ink">{l("Sonnerie des appels", "Call ringing")}</h2>
          <p className="text-sm text-slate-600">
            {status === "on" && l("Quand un client vous appelle, ce téléphone sonne et vibre, même si NOHIVO est fermé.", "When a client calls you, this phone rings and vibrates, even when NOHIVO is closed.")}
            {status === "off" && l("Activez-la pour être prévenu d'un appel même quand NOHIVO est fermé ou le téléphone verrouillé.", "Turn it on to be alerted of a call even when NOHIVO is closed or the phone is locked.")}
            {status === "denied" && l("Les notifications de NOHIVO sont bloquées sur cet appareil : autorisez-les dans les réglages, puis touchez Activer.", "NOHIVO notifications are blocked on this device: allow them in settings, then tap Turn on.")}
            {status === "needs_install" && l("Sur iPhone, ajoutez d'abord NOHIVO à l'écran d'accueil (Safari, Partager, Sur l'écran d'accueil), ouvrez-le depuis l'icône, puis revenez ici pour activer la sonnerie.", "On iPhone, first add NOHIVO to your home screen (Safari, Share, Add to Home Screen), open it from the icon, then come back here to turn ringing on.")}
            {status === "unsupported" && (isAndroidApp()
              ? l("Dans l'application Android, les appels sonnent quand l'application est ouverte. Pour qu'ils sonnent aussi application fermée, ouvrez {0} dans Chrome, installez le site et activez la sonnerie.", "In the Android app, calls ring while the app is open. To make them ring when it is closed too, open {0} in Chrome, install the site and turn ringing on.", [WEBSITE_URL])
              : l("Ce navigateur ne permet pas de faire sonner les appels quand NOHIVO est fermé. Utilisez Chrome, Edge, Firefox ou Safari récent.", "This browser cannot ring for calls when NOHIVO is closed. Use Chrome, Edge, Firefox or a recent Safari."))}
          </p>
        </div>
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="flex flex-wrap gap-2">
        {(status === "off" || status === "denied") && (
          <button className="btn-gold" disabled={busy} onClick={() => run(enablePush)}>{l("Activer la sonnerie", "Turn ringing on")}</button>
        )}
        {status === "on" && (
          <>
            <button className="btn-gold" disabled={busy} onClick={test}>{l("Tester", "Test")}</button>
            <button className="btn-outline" disabled={busy} onClick={() => run(disablePush)}>{l("Désactiver sur cet appareil", "Turn off on this device")}</button>
          </>
        )}
      </div>
    </section>
  );
}
