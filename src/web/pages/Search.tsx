import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { SearchBar } from "../components/SearchBar";
import { ProCard } from "../components/ProCard";
import { Alert, Spinner } from "../components/ui";
import { api, qs } from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { ProCard as Pro } from "../lib/types";

export function SearchPage() {
  const { t, lang, errorText } = useI18n();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ results: Pro[]; total: number; page: number; pageSize: number } | null>(null);
  const [error, setError] = useState("");

  const radius = Number(params.get("radiusKm") ?? 25);
  const mode = params.get("mode") ?? "";
  const verified = params.get("verified") === "1";
  const page = Number(params.get("page") ?? 1);

  useEffect(() => {
    setData(null);
    setError("");
    const query = qs({
      trade: params.get("trade"),
      category: params.get("category"),
      q: params.get("q"),
      city: params.get("city"),
      lat: params.get("lat"),
      lng: params.get("lng"),
      radiusKm: radius,
      mode: mode || undefined,
      verified: verified ? "1" : undefined,
      page,
      lang,
    });
    api.get<typeof data & object>(`/pros/search${query}`).then(setData).catch((e) => setError(errorText(e.code)));
  }, [params, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v === null || v === "" ? next.delete(k) : next.set(k, v);
    if (!("page" in patch)) next.delete("page");
    setParams(next);
  };

  const label = params.get("label") ?? params.get("q") ?? "";

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <SearchBar compact initial={{ trade: params.get("trade") ?? undefined, tradeLabel: label, city: params.get("city") ?? undefined }} />

      <div className="mt-8 grid gap-8 lg:grid-cols-[260px_1fr]">
        <aside className="card h-fit space-y-6 p-5">
          <h2 className="font-display text-lg font-medium text-ink">{t("search.filters")}</h2>
          <fieldset>
            <legend className="label">{t("search.mode")}</legend>
            {["", "at_home", "at_workshop"].map((m) => (
              <label key={m} className="flex items-center gap-2 py-1 text-sm">
                <input type="radio" name="mode" className="accent-brand-700" checked={mode === m} onChange={() => update({ mode: m })} />
                {t(m ? (`search.mode.${m}` as "search.mode.at_home") : "search.mode.any")}
              </label>
            ))}
          </fieldset>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-brand-700" checked={verified} onChange={(e) => update({ verified: e.target.checked ? "1" : null })} />
            {t("search.verifiedOnly")}
          </label>
          <label className="block">
            <span className="label">{t("search.radius", { n: radius })}</span>
            <input type="range" min={2} max={100} step={1} value={radius} className="w-full accent-brand-700" onChange={(e) => update({ radiusKm: e.target.value })} />
          </label>
        </aside>

        <section>
          {label && <h1 className="mb-1 font-display text-3xl font-medium text-ink">{label}</h1>}
          {error && <Alert>{error}</Alert>}
          {!data && !error && <Spinner />}
          {data && (
            <>
              <p className="mb-4 text-sm text-slate-600">{t("search.results", { n: data.total })}</p>
              {data.results.length === 0 ? (
                <div className="card p-8 text-center text-slate-600">{t("search.none")}</div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {data.results.map((p) => <ProCard key={p.id} pro={p} />)}
                </div>
              )}
              {data.total > data.pageSize && (
                <div className="mt-6 flex justify-center gap-2">
                  <button className="btn-outline" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })} aria-label="Page précédente"><ChevronLeft className="h-4 w-4" /></button>
                  <span className="px-3 py-2 text-sm">{page} / {Math.ceil(data.total / data.pageSize)}</span>
                  <button className="btn-outline" disabled={page * data.pageSize >= data.total} onClick={() => update({ page: String(page + 1) })} aria-label="Page suivante"><ChevronRight className="h-4 w-4" /></button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
