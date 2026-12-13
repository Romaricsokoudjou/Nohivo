import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Mail, MessageSquareText } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Alert } from "./ui";

type Channel = { enabled: boolean; available: boolean; address: string | null; ready: boolean };
type Channels = { email: Channel; sms: Channel };
type Delivery = { id: string; channel: "email" | "sms"; status: "sent" | "failed"; createdAt: string; title: string };

/**
 * NOHIVO PRO: copies of important notifications by e-mail and SMS.
 * Each channel says plainly whether it works, is off, needs a verified address, or awaits integration.
 */
export function ProNotificationChannels() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [channels, setChannels] = useState<Channels | null>(null);
  const [recent, setRecent] = useState<Delivery[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<{ channels: Channels; recent: Delivery[] }>("/me/pro/notification-channels")
      .then((r) => { setChannels(r.channels); setRecent(r.recent); })
      .catch(() => setError(l("Impossible de charger vos préférences pour le moment.", "Could not load your preferences right now.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async (channel: "email" | "sms", enabled: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.put<{ channels: Channels }>("/me/pro/notification-channels", { [channel]: enabled });
      setChannels(r.channels);
    } catch {
      setError(l("Enregistrement impossible. Réessayez.", "Could not save. Try again."));
    } finally {
      setBusy(false);
    }
  };

  if (!channels) return error ? <Alert kind="error">{error}</Alert> : null;

  const state = (c: Channel, kind: "email" | "sms") => {
    if (!c.available) return { tone: "text-slate-500", text: l("En attente d'intégration : aucun envoi pour le moment.", "Awaiting integration: nothing is sent for now.") };
    if (!c.ready) {
      return kind === "email"
        ? { tone: "text-gold-700", text: l("Ajoutez et vérifiez votre adresse e-mail pour recevoir ces copies.", "Add and verify your e-mail address to receive these copies.") }
        : { tone: "text-gold-700", text: l("Ajoutez et vérifiez votre numéro de téléphone pour recevoir ces SMS.", "Add and verify your phone number to receive these texts.") };
    }
    if (!c.enabled) return { tone: "text-slate-500", text: l("Désactivé.", "Off.") };
    return { tone: "text-brand-700", text: l(`Actif, envoyé à ${c.address}.`, `On, sent to ${c.address}.`) };
  };

  const rows: { id: "email" | "sms"; icon: LucideIcon; label: string; what: string }[] = [
    {
      id: "email", icon: Mail, label: "E-mail",
      what: l("Nouvelles demandes et commandes, annulations, paiements, avis, réclamations, décisions sur votre compte.",
        "New requests and orders, cancellations, payments, reviews, complaints, decisions on your account."),
    },
    {
      id: "sms", icon: MessageSquareText, label: "SMS",
      what: l("Seulement l'urgent : nouvelles demandes et commandes, annulations, décisions sur votre compte.",
        "Urgent only: new requests and orders, cancellations, decisions on your account."),
    },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-semibold text-ink">{l("Copies par e-mail et SMS", "Copies by e-mail and SMS")}</h2>
        <p className="text-sm text-slate-600">
          {l("Les notifications importantes de NOHIVO PRO vous sont aussi envoyées hors de l'application.",
            "Important NOHIVO PRO notifications are also sent to you outside the app.")}
        </p>
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      <ul className="space-y-3">
        {rows.map(({ id, icon: Icon, label, what }) => {
          const c = channels[id];
          const s = state(c, id);
          return (
            <li key={id} className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-200">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-ink">{label}</span>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                    <span className="sr-only">{l(`Recevoir par ${label}`, `Receive by ${label}`)}</span>
                    <input
                      type="checkbox"
                      className="h-5 w-5 accent-brand-600"
                      checked={c.enabled}
                      disabled={busy}
                      onChange={(e) => void toggle(id, e.target.checked)}
                    />
                  </label>
                </div>
                <p className="mt-1 text-sm text-slate-600">{what}</p>
                <p className={`mt-1 text-sm ${s.tone}`}>{s.text}</p>
                {c.available && !c.ready && id === "email" && (
                  <Link to="/parametres#email" className="mt-1 inline-block text-sm font-medium text-brand-700 underline">
                    {l("Gérer mon e-mail", "Manage my e-mail")}
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {recent.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">{l("Derniers envois", "Latest sends")}</h3>
          <ul className="divide-y divide-slate-100 text-sm">
            {recent.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate text-ink">{d.title}</span>
                <span className={`shrink-0 ${d.status === "sent" ? "text-brand-700" : "text-red-600"}`}>
                  {d.channel === "email" ? "E-mail" : "SMS"} · {d.status === "sent" ? l("envoyé", "sent") : l("échec", "failed")} ·{" "}
                  {new Date(d.createdAt).toLocaleString(lang === "en" ? "en-GB" : "fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
