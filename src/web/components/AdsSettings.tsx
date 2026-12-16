import { useEffect, useState } from "react";
import { Link } from "react-router";
import { X } from "lucide-react";
import { Alert, Spinner } from "./ui";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { AdSettings } from "../lib/ads";

function Switch({ label, sub, checked, disabled, onChange }: { label: string; sub?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-[56px] items-center gap-3 py-2">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold text-ink">{label}</span>
        {sub && <span className="text-sm text-slate-500">{sub}</span>}
      </span>
      <input type="checkbox" role="switch" className="h-6 w-11 shrink-0 accent-brand-700" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** Paramètres › Publicités: the yes or no to ads after one's interests, the sources used, the interests found, and a clean slate. */
export function AdsSettings() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [s, setS] = useState<AdSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  useEffect(() => { api.get<AdSettings>("/me/ads/settings").then(setS).catch(() => setS(null)); }, []);

  const save = async (call: Promise<AdSettings>, message = "") => {
    setBusy(true);
    setDone("");
    try { setS(await call); setDone(message); } catch { /* the switch stays as it was */ } finally { setBusy(false); }
  };
  if (!s) return <Spinner />;
  const on = s.consent === true;
  const sources: { key: keyof AdSettings["sources"]; label: string; sub: string }[] = [
    { key: "place", label: l("Pays et ville", "Country and city"), sub: l("Votre ville", "Your city") },
    { key: "search", label: l("Mes recherches", "My searches"), sub: l("90 derniers jours", "Last 90 days") },
    { key: "shop", label: l("Produits vus et achats", "Products seen and bought"), sub: l("Boutique", "Shop") },
    { key: "services", label: l("Services utilisés", "Services used"), sub: l("GO, livraison, pros, hébergement", "GO, delivery, pros, lodging") },
    { key: "follows", label: l("Comptes que je suis", "Accounts I follow"), sub: l("Fil", "Feed") },
  ];
  const kept = s.interests.filter((i) => !i.blocked);
  const removed = s.interests.filter((i) => i.blocked);

  return (
    <div className="space-y-5">
      <div className="divide-y divide-slate-100">
        <Switch label={l("Pubs selon mes centres d'intérêt", "Ads based on my interests")} checked={on} disabled={busy}
          onChange={(v) => save(api.put<AdSettings>("/me/ads/consent", { consent: v }))} />
        {on && sources.map((x) => (
          <Switch key={x.key} label={x.label} sub={x.sub} checked={s.sources[x.key]} disabled={busy}
            onChange={(v) => save(api.put<AdSettings>("/me/ads/sources", { [x.key]: v }))} />
        ))}
      </div>
      {on && (
        <section>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">{l("Mes centres d'intérêt", "My interests")}</h2>
          {kept.length === 0
            ? <p className="text-sm text-slate-500">{l("Aucun pour l'instant.", "None yet.")}</p>
            : (
              <div className="flex flex-wrap gap-2">
                {kept.map((i) => (
                  <span key={i.code} className="inline-flex items-center gap-1 rounded-full bg-brand-100 py-1 pl-3 pr-1 text-sm font-semibold text-brand-800">
                    {i.label}
                    <button type="button" disabled={busy} aria-label={l(`Retirer ${i.label}`, `Remove ${i.label}`)}
                      onClick={() => save(api.post<AdSettings>(`/me/ads/interests/${encodeURIComponent(i.code)}/remove`))}
                      className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-brand-200"><X className="h-4 w-4" aria-hidden="true" /></button>
                  </span>
                ))}
              </div>
            )}
          {removed.length > 0 && (
            <p className="mt-3 text-sm text-slate-500">
              {l("Retirés : ", "Removed: ")}
              {removed.map((i, n) => (
                <span key={i.code}>{n > 0 && ", "}
                  <button type="button" disabled={busy} className="font-semibold text-brand-700 underline"
                    onClick={() => save(api.post<AdSettings>(`/me/ads/interests/${encodeURIComponent(i.code)}/restore`))}>{i.label}</button>
                </span>
              ))}
            </p>
          )}
        </section>
      )}
      <div className="divide-y divide-slate-100 border-t border-slate-100">
        <div className="flex h-12 items-center justify-between text-[15px]"><span>{l("Pubs masquées", "Hidden ads")}</span><span className="text-slate-500">{s.hidden}</span></div>
        <button type="button" disabled={busy} onClick={() => save(api.post<AdSettings>("/me/ads/clear"), l("Historique publicitaire effacé.", "Advertising history cleared."))}
          className="block h-12 w-full text-left text-[15px] font-bold text-red-700">{l("Effacer mon historique publicitaire", "Clear my advertising history")}</button>
      </div>
      {done && <Alert kind="success">{done}</Alert>}
      <Link to="/confidentialite" className="block text-sm font-semibold text-brand-700 underline">{l("Politique de confidentialité", "Privacy policy")}</Link>
    </div>
  );
}
