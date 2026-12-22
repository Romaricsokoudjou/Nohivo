import { useCallback, useState } from "react";
import { ApiRequestError } from "./api";
import { useI18n } from "./i18n";

export type Msg = { kind: "error" | "success" | "info"; text: string } | null;

/** Runs an action and keeps a success or error message for display. */
export function useAction() {
  const { errorText } = useI18n();
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (fn: () => Promise<unknown>, success?: string | ((result: unknown) => string | undefined)) => {
      setMsg(null);
      setBusy(true);
      try {
        const result = await fn();
        const text = typeof success === "function" ? success(result) : success;
        if (text) setMsg({ kind: "success", text });
        return true;
      } catch (e) {
        const err = e as ApiRequestError;
        if (err.code === "sent_for_approval") {
          setMsg({ kind: "info", text: errorText(err.code) });
          return false;
        }
        setMsg({ kind: "error", text: err.issues?.length ? errorText("validation_failed") : errorText(err.code) });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  return { msg, setMsg, busy, run };
}

const statusText = {
  fr: {
    open: "En attente de réponse",
    quoted: "Devis reçu",
    booked: "Réservée",
    cancelled: "Annulée",
    expired: "Expirée",
    pending: "En attente",
    accepted: "Intervention programmée",
    on_the_way: "En route",
    arrived: "Arrivé sur place",
    declined: "Refusée",
    in_progress: "En cours",
    completed: "Terminée, à confirmer",
    confirmed: "Confirmée",
    disputed: "Réclamation en cours",
  },
  en: {
    open: "Awaiting reply",
    quoted: "Quote received",
    booked: "Booked",
    cancelled: "Cancelled",
    expired: "Expired",
    pending: "Pending",
    accepted: "Job scheduled",
    on_the_way: "On the way",
    arrived: "Arrived",
    declined: "Declined",
    in_progress: "In progress",
    completed: "Finished, to confirm",
    confirmed: "Confirmed",
    disputed: "Complaint open",
  },
} as const;

export function statusLabel(status: string, lang: string) {
  const dict = lang === "en" ? statusText.en : statusText.fr;
  return (dict as Record<string, string>)[status] ?? status;
}

export function statusColor(status: string) {
  if (["confirmed", "booked", "accepted"].includes(status)) return "bg-brand-50 text-brand-700";
  if (["cancelled", "declined", "expired"].includes(status)) return "bg-slate-100 text-slate-600";
  if (status === "disputed") return "bg-red-50 text-red-700";
  return "bg-amber-50 text-amber-800";
}

export function formatDateTime(value: string, lang: string) {
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "fr-FR", { dateStyle: "full", timeStyle: "short" }).format(new Date(value));
}

export function formatDate(value: string, lang: string) {
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "fr-FR", { dateStyle: "medium" }).format(new Date(value));
}

/** Converts a value from an <input type="datetime-local"> to an ISO date with the browser's offset. */
export function localInputToIso(value: string) {
  return new Date(value).toISOString();
}

/** Default value for a datetime-local input: tomorrow 9:00, or the given date at 9:00. */
export function defaultLocalInput(date?: string | null) {
  const d = date ? new Date(date + "T09:00") : new Date(Date.now() + 24 * 3600 * 1000);
  if (!date) d.setHours(9, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const L = (lang: string) => (fr: string, en: string) => (lang === "en" ? en : fr);
