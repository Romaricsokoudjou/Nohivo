import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";

type Service = {
  id: string;
  label: string;
  unit: string;
  amountMinor: number | null;
  currency: string;
  description: string | null;
  conditions: string | null;
  hiddenAt: string | null;
  hiddenReason: string | null;
  updatedAt: string;
  proName: string;
  proSlug: string;
  memberId: string | null;
  city: string;
  countryCode: string;
};

/** Services and prices published by professionals: search, and mask a non-compliant one with a reason. */
export function AdminServices() {
  const { lang, t } = useI18n();
  const l = L(lang);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [hidden, setHidden] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ services: Service[]; total: number } | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const { msg, busy, run } = useAction();

  const load = useCallback(() => {
    setData(null);
    const params = new URLSearchParams({ page: String(page) });
    if (query) params.set("q", query);
    if (hidden) params.set("hidden", hidden);
    api.get<{ services: Service[]; total: number }>(`/admin/services?${params}`).then(setData).catch(() => setData({ services: [], total: 0 }));
  }, [query, hidden, page]);
  useEffect(() => { load(); }, [load]);

  const hide = (id: string) => run(() => api.post(`/admin/services/${id}/hide`, { reason: reasons[id] }).then(load), l("Prestation masquée. Le professionnel est prévenu.", "Service hidden. The professional has been notified."));
  const unhide = (id: string) => run(() => api.post(`/admin/services/${id}/unhide`, {}).then(load), l("Prestation de nouveau visible.", "Service visible again."));

  const price = (s: Service) => {
    if (s.unit === "on_quote" || s.amountMinor == null) return t("unit.on_quote");
    return `${formatMoney(s.amountMinor, s.currency, lang)} · ${t(`unit.${s.unit}` as "unit.fixed")}`;
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / 50)) : 1;

  return (
    <div className="space-y-4">
      <PageTitle sub={l("Toutes les prestations publiées par les professionnels. Une prestation masquée n'est plus visible des clients ; le professionnel reçoit le motif.", "Every service published by professionals. A hidden service no longer shows to clients; the professional receives the reason.")}>
        {l("Prestations des professionnels", "Professional services")}
      </PageTitle>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setPage(1); setQuery(q.trim()); }}>
        <input className="input min-w-0 flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder={l("Prestation, professionnel ou identifiant PR", "Service, professional or PR id")} />
        <select className="input w-auto" value={hidden} onChange={(e) => { setPage(1); setHidden(e.target.value); }}>
          <option value="">{l("Toutes", "All")}</option>
          <option value="0">{l("Visibles", "Visible")}</option>
          <option value="1">{l("Masquées", "Hidden")}</option>
        </select>
        <button type="submit" className="btn-primary">{l("Rechercher", "Search")}</button>
      </form>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {data === null ? <Spinner /> : !data.services.length ? <p className="text-sm text-slate-500">{l("Aucune prestation.", "No services.")}</p> : (
        <>
          <p className="text-sm text-slate-500">{l(`${data.total} prestation(s)`, `${data.total} service(s)`)}</p>
          <ul className="space-y-3">
            {data.services.map((s) => (
              <li key={s.id} className="card space-y-2 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <div className="font-semibold">{s.label}</div>
                    <div className="text-sm text-slate-600">
                      <Link to={`/p/${s.proSlug}`} className="text-brand-700 hover:underline">{s.proName}</Link>
                      {s.memberId ? ` · ${s.memberId}` : ""} · {s.city} ({s.countryCode})
                    </div>
                  </div>
                  <div className="font-bold text-brand-700">{price(s)}</div>
                </div>
                {s.description && <p className="whitespace-pre-line text-sm text-slate-700">{s.description}</p>}
                {s.conditions && <p className="whitespace-pre-line text-sm text-slate-500"><span className="font-medium">{l("Conditions : ", "Conditions: ")}</span>{s.conditions}</p>}
                {s.hiddenAt ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">
                    <span>{l("Masquée : ", "Hidden: ")}{s.hiddenReason}</span>
                    <button type="button" className="btn-outline" disabled={busy} onClick={() => unhide(s.id)}>{l("Rendre visible", "Make visible")}</button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <input className="input min-w-0 flex-1" value={reasons[s.id] ?? ""} onChange={(e) => setReasons({ ...reasons, [s.id]: e.target.value })}
                      placeholder={l("Motif (obligatoire pour masquer)", "Reason (required to hide)")} />
                    <button type="button" className="btn-danger" disabled={busy || (reasons[s.id] ?? "").trim().length < 5} onClick={() => hide(s.id)}>{l("Masquer", "Hide")}</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <div className="flex items-center gap-2">
              <button type="button" className="btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{l("Précédent", "Previous")}</button>
              <span className="text-sm text-slate-600">{page} / {pages}</span>
              <button type="button" className="btn-outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>{l("Suivant", "Next")}</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
