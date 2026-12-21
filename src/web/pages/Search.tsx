import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { BadgeCheck, ChevronLeft, ChevronRight, X } from "lucide-react";
import { SearchBar } from "../components/SearchBar";
import { ProCard } from "../components/ProCard";
import { Alert, Spinner } from "../components/ui";
import { api, qs } from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { ProCard as Pro } from "../lib/types";
import { recordClick } from "../lib/smartSearch";
import { useAds } from "../lib/ads";
import { SponsoredResult } from "../components/SponsoredResult";
import { KnownPressings } from "../components/KnownPressings";

export function SearchPage() {
  const { t, lang, errorText } = useI18n();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ results: Pro[]; total: number; page: number; pageSize: number; understood?: Understood | null; logId?: string | null } | null>(null);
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
      ignore: params.get("ignore"),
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
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  // NOHIVO ADS: one sponsored result at the top of the first page, for the words searched.
  const [ads] = useAds("search", 1, label || null, page === 1);

  // NOHIVO SMART SEARCH: what was understood from the phrase, as filters the client can remove.
  const u = data?.understood;
  const ignore = (key: string) => update({ ignore: [...(params.get("ignore") ?? "").split(",").filter(Boolean), key].join(",") });
  const chips: { key: string; label: string }[] = [];
  if (u?.trades.length) chips.push({ key: "trades", label: u.trades.map((x) => x.name).join(" · ") });
  if (u?.city?.name) chips.push({ key: "city", label: u.city.name });
  if (u?.atHome) chips.push({ key: "mode", label: l("À domicile", "At home") });

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <SearchBar compact initial={{ trade: params.get("trade") ?? undefined, tradeLabel: label, city: params.get("city") ?? undefined }} />

      <div className="mt-8 grid gap-8 lg:grid-cols-[260px_1fr]">
        <aside className="card h-fit space-y-6 p-5">
          <h2 className="font-display font-bold text-lg text-ink">{t("search.filters")}</h2>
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
          {label && <h1 className="mb-1 font-display font-bold text-3xl text-ink">{label}</h1>}
          {!label && verified && <h1 className="mb-1 font-display font-bold text-3xl text-ink">{lang === "en" ? "Verified professionals" : "Professionnels vérifiés"}</h1>}
          <button
            type="button"
            onClick={() => update({ verified: verified ? null : "1" })}
            aria-pressed={verified}
            className={`mb-4 inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ring-1 transition ${verified ? "bg-emerald-600 text-white ring-emerald-700" : "bg-white text-emerald-700 ring-emerald-300 hover:bg-emerald-50"}`}
          >
            <BadgeCheck className="h-4 w-4" aria-hidden="true" />
            {t("search.verifiedOnly")}
          </button>
          {u?.corrected && <p className="mb-2 text-sm text-slate-600">{l("Résultats pour", "Results for")} « <span className="font-semibold text-ink">{u.corrected}</span> »</p>}
          {chips.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-2">
              {chips.map((c) => (
                <button key={c.key} onClick={() => ignore(c.key)} aria-label={`${l("Retirer", "Remove")} ${c.label}`}
                  className="flex items-center gap-1 rounded-full border border-gold-300 bg-gold-50 px-3 py-1.5 text-sm font-semibold text-ink">
                  {c.label}<X className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
          {error && <Alert>{error}</Alert>}
          {!data && !error && <Spinner />}
          {data && (
            <>
              <p className="mb-4 text-sm text-slate-600">{t("search.results", { n: data.total })}</p>
              {ads[0] && <SponsoredResult ad={ads[0]} />}
              {data.results.length === 0 ? (
                <div className="card p-8 text-center text-slate-600">{t("search.none")}</div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {data.results.map((p, i) => (
                    // NOHIVO SMART SEARCH: the profile opened after a search, for ADMIN's statistics.
                    <div key={p.id} onClickCapture={() => recordClick(data.logId ?? null, p.id, (page - 1) * data.pageSize + i)}><ProCard pro={p} /></div>
                  ))}
                </div>
              )}
              {page === 1 && isPressingSearch(params.get("trade"), label, u) && <KnownPressings cityId={params.get("city")} />}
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

interface Understood {
  trades: { slug: string; name: string }[];
  city: { id: string; name?: string } | null;
  atHome: boolean;
  corrected: string | null;
}

/** Searches for a pressing, a laundry or ironing also show the well-known pressings of the city. */
function isPressingSearch(trade: string | null, label: string, u: Understood | null | undefined) {
  const slugs = ["blanchisserie", "repassage", "pressing", "nettoyage-a-sec"];
  if (trade && slugs.includes(trade)) return true;
  if (u?.trades.some((x) => slugs.includes(x.slug))) return true;
  return /pressing|blanchiss|laverie|nettoyage [àa] sec|repassage|dry ?clean|laundry/i.test(label);
}
