import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";
import { labelOf, periodLabel, propertyOffers, propertyTypes, statusLabel, vehicleCategories, type Property, type Vehicle } from "../../lib/business";

type Kind = "vehicles" | "properties";

/** Vehicle and property listings waiting for review: approve, or decline with a reason. */
export function AdminListings() {
  const { lang } = useI18n();
  const l = L(lang);
  const [kind, setKind] = useState<Kind>("vehicles");
  const [status, setStatus] = useState("pending");
  const [rows, setRows] = useState<(Vehicle | Property)[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const { msg, busy, run } = useAction();
  const load = useCallback(() => {
    setRows(null);
    api.get<{ listings: (Vehicle | Property)[] }>(`/admin/listings/${kind}?status=${status}`).then((r) => setRows(r.listings)).catch(() => setRows([]));
  }, [kind, status]);
  useEffect(() => { load(); }, [load]);
  const decide = (id: string, decision: "approved" | "rejected") =>
    run(() => api.post(`/admin/listings/${kind}/${id}/decision`, { decision, note: notes[id] || undefined }).then(load), decision === "approved" ? l("Annonce validée.", "Listing approved.") : l("Annonce refusée.", "Listing declined."));
  return (
    <div className="space-y-4">
      <PageTitle sub={l("Location de véhicules et immobilier : chaque annonce est vérifiée avant d'être visible.", "Car rental and real estate: each listing is checked before it shows.")}>{l("Annonces", "Listings")}</PageTitle>
      <div className="flex flex-wrap gap-2">
        {([["vehicles", l("Véhicules", "Vehicles")], ["properties", l("Biens immobiliers", "Properties")]] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setKind(k)} className={kind === k ? "btn-primary" : "btn-outline"}>{label}</button>
        ))}
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          {["pending", "approved", "rejected", "draft"].map((s) => <option key={s} value={s}>{statusLabel(s, lang)}</option>)}
        </select>
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {rows === null ? <Spinner /> : !rows.length ? <p className="text-sm text-slate-500">{l("Aucune annonce.", "No listings.")}</p> : (
        <ul className="space-y-4">
          {rows.map((x) => {
            const v = kind === "vehicles" ? (x as Vehicle) : null;
            const p = kind === "properties" ? (x as Property) : null;
            return (
              <li key={x.id} className="card space-y-3 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <div className="font-display text-lg font-bold">{v ? `${v.brand} ${v.model} ${v.year}` : p!.title}</div>
                    <div className="text-sm text-slate-600">{x.companyName} · {x.city}{p ? ` · ${p.district}` : ""}</div>
                  </div>
                  <div className="font-bold text-brand-700">
                    {v ? `${formatMoney(v.priceDayMinor, v.currency, lang)} ${l("/ jour", "/ day")}` : `${formatMoney(p!.priceMinor, p!.currency, lang)} ${periodLabel(p!.period, lang)}`}
                  </div>
                </div>
                <div className="text-sm text-slate-700">
                  {v ? [labelOf(vehicleCategories(lang), v.category), v.transmission === "automatic" ? l("Automatique", "Automatic") : l("Manuelle", "Manual"), l(`${v.seats} places`, `${v.seats} seats`), v.withDriver ? l("Avec chauffeur", "With driver") : null, v.conditions].filter(Boolean).join(" · ")
                    : [labelOf(propertyOffers(lang), p!.offer), labelOf(propertyTypes(lang), p!.type), p!.bedrooms != null ? l(`${p!.bedrooms} chambres`, `${p!.bedrooms} bedrooms`) : null, p!.surfaceM2 ? `${p!.surfaceM2} m²` : null].filter(Boolean).join(" · ")}
                </div>
                {p && <p className="whitespace-pre-line text-sm text-slate-700">{p.description}</p>}
                <div className="flex gap-2 overflow-x-auto">
                  {(x.photos ?? []).map((ph) => (
                    <a key={ph.id} href={fileUrl(ph.objectKey)!} target="_blank" rel="noreferrer" className="shrink-0">
                      <img src={fileUrl(ph.objectKey)!} alt="" className="h-24 w-32 rounded-lg object-cover" />
                    </a>
                  ))}
                </div>
                {x.reviewNote && <p className="text-sm text-red-700">{x.reviewNote}</p>}
                {(status === "pending" || status === "approved") && (
                  <div className="flex flex-wrap gap-2">
                    <input className="input min-w-0 flex-1" value={notes[x.id] ?? ""} onChange={(e) => setNotes({ ...notes, [x.id]: e.target.value })}
                      placeholder={l("Motif (obligatoire pour refuser)", "Reason (required to decline)")} />
                    {status === "pending" && <button type="button" className="btn-primary" disabled={busy} onClick={() => decide(x.id, "approved")}>{l("Valider", "Approve")}</button>}
                    <button type="button" className="btn-danger" disabled={busy || !notes[x.id]} onClick={() => decide(x.id, "rejected")}>{status === "approved" ? l("Retirer", "Take down") : l("Refuser", "Decline")}</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
