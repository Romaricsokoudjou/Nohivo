import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";
import { PLACEMENT_LABEL, STATUS_LABEL, type Campaign } from "../../lib/ads";

type Row = Campaign & { memberId: string; advertiserName: string; reports: number };
type Overview = {
  active: number; pending: number; consentYes: number; answered: number;
  revenue: { currency: string; amount: number }[];
  rules: { minAudience: number; historyDays: number; feedEvery: number };
};
type Rate = { country: string; name: string; currency: string; click: number; views: number; homeDay: number; active: boolean };
type View = "pending" | "active" | "reported" | "all";

/** ADMIN « Régie publicitaire »: every ad is checked before it runs; prices per country; revenue of the month. */
export function AdminAds() {
  const { lang } = useI18n();
  const l = L(lang);
  const [view, setView] = useState<View>("pending");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [o, setO] = useState<Overview | null>(null);
  const [rates, setRates] = useState<Rate[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [edit, setEdit] = useState<{ country: string; click: string; views: string; homeDay: string } | null>(null);
  const { msg, busy, run } = useAction();

  const load = useCallback(() => {
    setRows(null);
    api.get<{ campaigns: Row[] }>(`/admin/ads/campaigns?view=${view}`).then((r) => setRows(r.campaigns)).catch(() => setRows([]));
    api.get<Overview>("/admin/ads/overview").then(setO).catch(() => setO(null));
    api.get<{ rates: Rate[] }>("/admin/ads/rates").then((r) => setRates(r.rates)).catch(() => setRates([]));
  }, [view]);
  useEffect(() => { load(); }, [load]);

  const money = (m: number, cur: string) => formatMoney(m, cur, lang);
  const need = (id: string) => (reasons[id]?.trim().length ?? 0) >= 3;
  const approve = (id: string) => run(() => api.post(`/admin/ads/campaigns/${id}/approve`, {}).then(load), l("Pub validée, elle est en ligne.", "Ad approved, it is live."));
  const reject = (id: string, pending: boolean) => run(() => api.post(`/admin/ads/campaigns/${id}/reject`, { reason: reasons[id] }).then(load),
    pending ? l("Pub refusée. L'annonceur est remboursé et prévenu.", "Ad refused. The advertiser is refunded and told.") : l("Pub arrêtée. Le reste du budget est rendu.", "Ad stopped. The rest of the budget is returned."));
  const saveRate = () => edit && run(() => api.put(`/admin/ads/rates/${edit.country}`, {
    click: Math.round(Number(edit.click)), views: Math.round(Number(edit.views)), homeDay: Math.round(Number(edit.homeDay)), active: true,
  }).then(() => { setEdit(null); load(); }), l("Tarifs enregistrés.", "Prices saved."));

  const pill = (v: View, label: string) => (
    <button type="button" onClick={() => setView(v)} className={`h-10 rounded-full px-4 text-sm font-semibold ${view === v ? "bg-brand-700 text-white" : "border border-slate-300 bg-white text-ink"}`}>{label}</button>
  );
  const kpi = (v: string | number, label: string) => (
    <div className="card p-4"><div className="text-2xl font-extrabold text-ink">{v}</div><div className="text-sm text-slate-500">{label}</div></div>
  );

  return (
    <div className="space-y-6">
      <PageTitle>{l("Régie publicitaire", "Advertising")}</PageTitle>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {o && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {kpi(o.revenue.length ? o.revenue.map((r) => money(r.amount, r.currency)).join(" · ") : money(0, "XAF"), l("Revenus pub ce mois", "Ad revenue this month"))}
          {kpi(o.active, l("Pubs en cours", "Running ads"))}
          {kpi(o.pending, l("À valider", "To review"))}
          {kpi(o.answered ? `${Math.round((o.consentYes / o.answered) * 100)} %` : "–", l("Clients qui acceptent le ciblage", "Clients who accept targeting"))}
        </div>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {pill("pending", l("À valider", "To review"))}{pill("active", l("En cours", "Running"))}{pill("reported", l("Signalées", "Reported"))}{pill("all", l("Toutes", "All"))}
        </div>
        {!rows && <Spinner />}
        {rows?.length === 0 && <div className="card p-6 text-center text-slate-500">{l("Aucune pub ici.", "No ads here.")}</div>}
        {rows?.map((c) => {
          const img = fileUrl(c.imageKey);
          const alert = c.reports >= 2;
          return (
            <article key={c.id} className={`card space-y-3 p-4 ${alert ? "border-red-400 bg-red-50" : ""}`}>
              <div className="flex flex-wrap items-start gap-3">
                {img && <img src={img} alt="" className="h-20 w-32 rounded-xl object-cover" />}
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-ink">{c.title}</div>
                  {c.body && <div className="text-sm text-slate-600">{c.body}</div>}
                  <div className="mt-1 text-sm text-slate-500">
                    {c.advertiserName} ({c.memberId}) · {PLACEMENT_LABEL[c.placement][lang === "en" ? 1 : 0]} · {c.country}{c.cities.length ? ` · ${c.cities.join(", ")}` : ""}
                  </div>
                  <div className="text-sm text-slate-500">{l("Lien", "Link")} : <span className="break-all font-mono">{c.link}</span></div>
                  {(c.interests.length > 0 || c.keywords.length > 0) && (
                    <div className="text-sm text-slate-500">{[...c.interests, ...c.keywords.map((k) => `« ${k} »`)].join(", ")}</div>
                  )}
                  <div className="text-sm text-slate-500">
                    {money(c.daily, c.currency)} / {l("jour", "day")} · {c.days} {l("jours", "days")} · {l("payé", "paid")} {money(c.reserved, c.currency)} · {l("dépensé", "spent")} {money(c.spent, c.currency)} · {c.impressions} {l("vues", "views")} · {c.clicks} {l("clics", "clicks")}
                  </div>
                  {c.reports > 0 && <div className={`text-sm font-bold ${alert ? "text-red-700" : "text-gold-700"}`}>{c.reports} {l("signalement(s)", "report(s)")}</div>}
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">{STATUS_LABEL[c.status][lang === "en" ? 1 : 0]}</span>
              </div>
              {["pending", "active", "paused"].includes(c.status) && (
                <div className="flex flex-wrap items-center gap-2">
                  {c.status === "pending" && <button type="button" disabled={busy} onClick={() => approve(c.id)} className="btn-primary h-10 rounded-lg">{l("Valider", "Approve")}</button>}
                  <input className="input h-10 min-w-0 flex-1" placeholder={l("Motif (obligatoire pour refuser ou arrêter)", "Reason (needed to refuse or stop)")}
                    value={reasons[c.id] ?? ""} onChange={(e) => setReasons({ ...reasons, [c.id]: e.target.value })} />
                  <button type="button" disabled={busy || !need(c.id)} onClick={() => reject(c.id, c.status === "pending")} className="btn-outline h-10 rounded-lg text-red-700">
                    {c.status === "pending" ? l("Refuser", "Refuse") : l("Arrêter", "Stop")}
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </section>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <section className="card p-4">
          <h2 className="mb-2 font-display text-lg font-bold">{l("Tarifs par pays", "Prices per country")}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr><th className="py-2">{l("Pays", "Country")}</th><th>{l("Clic", "Click")}</th><th>{l("1 000 vues", "1,000 views")}</th><th>{l("Accueil / jour / ville", "Home / day / city")}</th><th /></tr>
              </thead>
              <tbody>
                {rates.map((r) => edit?.country === r.country ? (
                  <tr key={r.country} className="border-t border-slate-100">
                    <td className="py-2 font-bold">{r.name}</td>
                    {(["click", "views", "homeDay"] as const).map((k) => (
                      <td key={k} className="pr-2"><input className="input h-9 w-24" inputMode="numeric" aria-label={k} value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></td>
                    ))}
                    <td><button type="button" disabled={busy} onClick={saveRate} className="btn-primary h-9 rounded-lg">{l("Enregistrer", "Save")}</button></td>
                  </tr>
                ) : (
                  <tr key={r.country} className="border-t border-slate-100">
                    <td className="py-2 font-bold">{r.name}</td>
                    <td>{money(r.click, r.currency)}</td><td>{money(r.views, r.currency)}</td><td>{money(r.homeDay, r.currency)}</td>
                    <td><button type="button" onClick={() => setEdit({ country: r.country, click: String(r.click), views: String(r.views), homeDay: String(r.homeDay) })} className="h-9 px-2 font-semibold text-brand-700">{l("Modifier", "Edit")}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500">{l("Montants en plus petite unité de la monnaie du pays (FCFA, centimes).", "Amounts in the smallest unit of the country's currency (FCFA, cents).")}</p>
        </section>
        {o && (
          <section className="card space-y-2 p-4 text-sm">
            <h2 className="font-display text-lg font-bold">{l("Règles", "Rules")}</h2>
            <div className="flex justify-between"><span>{l("Audience minimum (intérêts)", "Minimum audience (interests)")}</span><span className="font-bold">{o.rules.minAudience}</span></div>
            <div className="flex justify-between"><span>{l("Historique lu", "History read")}</span><span className="font-bold">{o.rules.historyDays} {l("jours", "days")}</span></div>
            <div className="flex justify-between"><span>{l("Pubs dans le fil", "Ads in the feed")}</span><span className="font-bold">1 / {o.rules.feedEvery}</span></div>
            <p className="pt-1 text-slate-600">{l("Jamais ciblés : santé, religion, politique, origine, vie sexuelle, mineurs.", "Never targeted: health, religion, politics, origin, sex life, minors.")}</p>
          </section>
        )}
      </div>
    </div>
  );
}
