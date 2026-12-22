import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Bell, ChevronRight } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { PageTitle, Spinner } from "../components/ui";

interface Notification { id: string; title: string; body: string | null; link: string | null; createdAt: string; readAt: string | null }

/** Tells the bottom bar that the unread count went back to zero. */
export const NOTIFICATIONS_READ_EVENT = "nohivo:notifications-read";

export function NotificationsPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [items, setItems] = useState<Notification[] | null>(null);

  useEffect(() => {
    api.get<{ notifications: Notification[]; unread: number }>("/me/notifications")
      .then((r) => {
        setItems(r.notifications);
        // Opening the list counts as reading it; the dots stay visible until the next visit.
        if (r.unread > 0) {
          api.post("/me/notifications/read").then(() => window.dispatchEvent(new Event(NOTIFICATIONS_READ_EVENT))).catch(() => undefined);
        }
      })
      .catch(() => setItems([]));
  }, []);

  const when = (iso: string) => new Date(iso).toLocaleString(lang === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <PageTitle>{l("Notifications", "Notifications")}</PageTitle>
      {items === null ? (
        <Spinner />
      ) : items.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-700"><Bell className="h-7 w-7" aria-hidden="true" /></span>
          <p className="font-semibold text-ink">{l("Tout est calme pour l'instant", "All quiet for now")}</p>
        </div>
      ) : (
        <ul className="card divide-y divide-slate-100 overflow-hidden">
          {items.map((n) => {
            const inner = (
              <>
                <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-gold-400"}`} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className={`block ${n.readAt ? "text-slate-700" : "font-semibold text-ink"}`}>{n.title}</span>
                  {n.body && <span className="mt-0.5 block text-sm text-slate-600">{n.body}</span>}
                  <span className="mt-1 block text-xs text-slate-400">{when(n.createdAt)}</span>
                </span>
                {n.link && <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />}
              </>
            );
            return (
              <li key={n.id}>
                {n.link?.startsWith("/") ? (
                  <Link to={n.link} className="flex gap-3 px-4 py-4 transition hover:bg-brand-50">{inner}</Link>
                ) : n.link?.startsWith("https://") ? (
                  <a href={n.link} target="_blank" rel="noopener noreferrer" className="flex gap-3 px-4 py-4 transition hover:bg-brand-50">{inner}</a>
                ) : (
                  <div className="flex gap-3 px-4 py-4">{inner}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
