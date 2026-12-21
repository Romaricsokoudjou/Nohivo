import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { CalendarDays, ChevronRight, MapPin } from "lucide-react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { formatDateTime, L, statusColor, statusLabel } from "../../lib/jobs";

interface Row {
  id: string; title: string; status: string; location: string; wantsQuote: boolean; createdAt: string;
  trade: string; city: string; proName: string; proSlug: string; clientName: string;
  bookingId: string | null; bookingStatus: string | null; scheduledAt: string | null; pendingQuotes: number; distanceKm: number | null;
}

/** Order tabs of the professional: each request falls in exactly one. */
const PRO_TABS = ["new", "scheduled", "ongoing", "done", "closed"] as const;
type ProTab = (typeof PRO_TABS)[number];
function proTab(r: Row): ProTab {
  const s = r.bookingStatus ?? r.status;
  if (["open", "quoted"].includes(s)) return "new";
  if (["pending", "accepted"].includes(s)) return "scheduled";
  if (["on_the_way", "arrived", "in_progress"].includes(s)) return "ongoing";
  if (["completed", "confirmed"].includes(s)) return "done";
  return "closed";
}

/** In NOHIVO LINGO the same list shows the language lessons only, with their own addresses. */
export function MyRequestsPage({ trade, base = "/demandes", title, forceAs }: { trade?: string; base?: string; title?: { fr: string; en: string }; forceAs?: "pro" | "client" } = {}) {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const isPro = !!user?.roles.includes("pro");
  const [params, setParams] = useSearchParams();
  // NOHIVO LINGO shows the trainer the lessons received only.
  const as = forceAs ?? (params.get("vue") === "pro" && isPro ? "pro" : "client");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<ProTab | "">("");

  useEffect(() => {
    setRows(null);
    api.get<{ requests: Row[] }>(`/requests?as=${as}${trade ? `&trade=${encodeURIComponent(trade)}` : ""}`).then((r) => setRows(r.requests)).catch((e) => setError(errorText(e.code)));
  }, [as, trade]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <PageTitle sub={as === "pro" ? l("Les demandes que vos clients vous ont envoyées.", "Requests sent to you by clients.") : l("Suivez vos demandes, devis et rendez-vous.", "Track your requests, quotes and appointments.")}>
        {title ? l(title.fr, title.en) : as === "pro" ? l("Demandes reçues", "Incoming requests") : l("Mes demandes", "My requests")}
      </PageTitle>
      {isPro && !forceAs && (
        <div className="mb-6 inline-flex rounded-xl border border-slate-200 bg-white p-1 text-sm">
          <button className={`rounded-lg px-4 py-1.5 ${as === "pro" ? "bg-brand-700 text-white" : ""}`} onClick={() => setParams({ vue: "pro" })}>{l("Reçues", "Received")}</button>
          <button className={`rounded-lg px-4 py-1.5 ${as === "client" ? "bg-brand-700 text-white" : ""}`} onClick={() => setParams({})}>{l("Envoyées", "Sent")}</button>
        </div>
      )}
      {as === "pro" && rows && rows.length > 0 && (
        <div className="mb-4 flex gap-2 overflow-x-auto pb-1 text-sm">
          {(["", ...PRO_TABS] as const).map((k) => {
            const n = k ? rows.filter((r) => proTab(r) === k).length : rows.length;
            const label = { "": l("Toutes", "All"), new: l("Nouvelles", "New"), scheduled: l("Programmées", "Scheduled"), ongoing: l("En cours", "Ongoing"), done: l("Terminées", "Finished"), closed: l("Annulées et litiges", "Cancelled and disputes") }[k];
            return (
              <button key={k} type="button" onClick={() => setTab(k)}
                className={`shrink-0 rounded-full border px-3 py-1.5 ${tab === k ? "border-brand-700 bg-brand-700 text-white" : "border-slate-200 bg-white text-slate-700"}`}>
                {label} <span className="opacity-70">{n}</span>
              </button>
            );
          })}
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      {!rows && !error && <Spinner />}
      {rows && rows.length === 0 && (
        <div className="card p-8 text-center text-slate-600">
          {as === "pro" ? l("Aucune demande pour le moment. Un profil complet et publié attire davantage de clients.", "No requests yet. A complete, published profile attracts more clients.")
            : <>{l("Vous n'avez encore envoyé aucune demande.", "You have not sent any request yet.")} <Link className="text-brand-700 underline" to="/recherche">{l("Trouver un professionnel", "Find a professional")}</Link></>}
        </div>
      )}
      <ul className="space-y-3">
        {rows?.filter((r) => as !== "pro" || !tab || proTab(r) === tab).map((r) => {
          const status = r.bookingStatus ?? r.status;
          return (
            <li key={r.id}>
              <Link to={`${base}/${r.id}`} className="card flex items-center gap-4 p-4 hover:border-brand-300">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-brand-800">{r.title}</span>
                    <span className={`badge ${statusColor(status)}`}>{statusLabel(status, lang)}</span>
                    {as === "pro" && r.status === "open" && <span className="badge bg-gold-500 text-brand-900">{l("Nouvelle", "New")}</span>}
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    {r.trade} · {as === "pro" ? r.clientName : r.proName}
                  </p>
                  <p className="mt-1 flex flex-wrap gap-3 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{r.city}</span>
                    {r.scheduledAt && <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />{formatDateTime(r.scheduledAt, lang)}</span>}
                    {r.distanceKm != null && <span>{l(`à ${r.distanceKm} km`, `${r.distanceKm} km away`)}</span>}
                  </p>
                </div>
                <ChevronRight className="h-5 w-5 text-slate-400" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
