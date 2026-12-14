import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useStoreAction } from "../../lib/store";

/**
 * NOHIVO ADMIN > NOHIVO SMART SEARCH: what clients search in the NOHIVO app (STORE, pros, stays),
 * what finds nothing, what they open, what the AI reads and costs, and the shop's synonyms.
 */

type Domain = "all" | "shop" | "pro" | "place";
type Tab = "overview" | "none" | "top" | "recent" | "synonyms";

const DOMAIN_LABEL: Record<string, string> = { all: "Tout", shop: "Boutique", pro: "Pros", place: "Hébergements" };
const BY_LABEL: Record<string, string> = { rules: "Règles", ai: "IA", cache: "Déjà lu", classic: "Recherche simple" };

interface DomainStats {
  domain: string; searches: number; signedInUsers: number; noResult: number; onlyAlternatives: number; readByAi: number; readFromCache: number;
  classicFallback: number; aiErrors: number; neurons: number; avgMs: number; p95Ms: number; withClick: number; clicks: number;
}
interface Overview {
  days: number;
  domains: DomainStats[];
  daily: { day: string; searches: number; noResult: number; neurons: number }[];
  today: { readByAi: number; aiLimit: number; neurons: number; freeNeurons: number };
  cost: { neurons: number; paidUsd: number; usdPer1000: number };
  index: { indexed: number; withVector: number; products: number };
}
interface Grouped { domain: string; query: string; normalized: string; searches: number; lastAt: string; avgResults?: number; noResult?: number; withClick?: number; people?: number; alternatives?: number; criteria?: Record<string, unknown> }
interface Recent {
  id: string; domain: string; query: string; by: string; results: number; alternatives: number; ms: number; neurons: number; createdAt: string;
  signedIn: boolean; criteria: Record<string, unknown>; aiError: string | null; clicks: number;
}
interface Synonym { id: string; term: string; expandsTo: string; active: boolean }

const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)} %` : "–");
const n = (x: number) => x.toLocaleString("fr-FR");
const when = (iso: string) => new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/** What the engine understood, in a few words (category, brand, budget, trade, city…). */
function criteriaText(c: Record<string, unknown> | undefined): string {
  if (!c) return "";
  const parts: string[] = [];
  const add = (v: unknown) => { if (v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)) parts.push(Array.isArray(v) ? v.join(", ") : String(v)); };
  add(c.categories); add(c.brand); add(c.model); add(c.storage); add(c.color); add(c.trades); add(c.type); add(c.amenities); add(c.cityName);
  if (typeof c.guests === "number") parts.push(`${c.guests} pers.`);
  if (typeof c.maxPrice === "number") parts.push(`≤ ${n(c.maxPrice)} FCFA`);
  if (typeof c.minPrice === "number") parts.push(`≥ ${n(c.minPrice)} FCFA`);
  if (c.cheap || (Array.isArray(c.features) && c.features.includes("prix bas"))) parts.push("pas cher");
  return parts.join(" · ");
}

function Box({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-lg font-bold text-ink">{title}</h2>{right}</div>
      {children}
    </section>
  );
}

function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 font-display text-2xl font-bold text-ink">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-600">{sub}</div>}
    </div>
  );
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="w-full min-w-[640px] text-sm">
        <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">{head.map((h) => <th key={h} className="py-2 pr-3 font-semibold">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}

export function AdminSearch() {
  const { user } = useAuth();
  const canEdit = !!user?.permissions.includes("catalog.manage");
  const [tab, setTab] = useState<Tab>("overview");
  const [days, setDays] = useState(7);
  const [domain, setDomain] = useState<Domain>("all");
  const [synonymDraft, setSynonymDraft] = useState("");

  const tabs: [Tab, string][] = [["overview", "Vue d'ensemble"], ["none", "Sans résultat"], ["top", "Les plus cherchées"], ["recent", "Dernières recherches"], ["synonyms", "Synonymes"]];

  return (
    <div className="space-y-5">
      <PageTitle sub="Ce que les clients cherchent dans l'appli NOHIVO (boutique, pros, hébergements), ce qui ne trouve rien, ce qu'ils ouvrent, et ce que coûte l'IA.">
        NOHIVO SMART SEARCH
      </PageTitle>
      <div className="flex flex-wrap items-center gap-2">
        {tabs.map(([t, label]) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${tab === t ? "bg-ink text-white" : "border border-slate-200 bg-white text-ink"}`}>{label}</button>
        ))}
      </div>
      {tab !== "synonyms" && (
        <div className="flex flex-wrap gap-2">
          <select className="input w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Période">
            {[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d === 1 ? "Dernières 24 h" : `${d} derniers jours`}</option>)}
          </select>
          <select className="input w-auto" value={domain} onChange={(e) => setDomain(e.target.value as Domain)} aria-label="Volet">
            {Object.entries(DOMAIN_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      )}
      {tab === "overview" && <OverviewTab days={days} domain={domain} />}
      {tab === "none" && <NoResultTab days={days} domain={domain} onSynonym={canEdit ? (q) => { setSynonymDraft(q); setTab("synonyms"); } : undefined} />}
      {tab === "top" && <TopTab days={days} domain={domain} />}
      {tab === "recent" && <RecentTab days={days} domain={domain} />}
      {tab === "synonyms" && <SynonymsTab canEdit={canEdit} draft={synonymDraft} />}
    </div>
  );
}

function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setData(null);
    setError("");
    api.get<T>(path).then(setData).catch(() => setError("Impossible de charger ces chiffres pour le moment."));
  }, [path]);
  return { data, error };
}

function OverviewTab({ days, domain }: { days: number; domain: Domain }) {
  const { data, error } = useLoad<Overview>(`/admin/search/overview?days=${days}&domain=${domain}`);
  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner />;
  const t = data.domains.reduce((s, d) => ({
    searches: s.searches + d.searches, noResult: s.noResult + d.noResult, withClick: s.withClick + d.withClick, readByAi: s.readByAi + d.readByAi,
    readFromCache: s.readFromCache + d.readFromCache, aiErrors: s.aiErrors + d.aiErrors, ms: s.ms + d.avgMs * d.searches,
  }), { searches: 0, noResult: 0, withClick: 0, readByAi: 0, readFromCache: 0, aiErrors: 0, ms: 0 });
  const maxDay = Math.max(1, ...data.daily.map((d) => d.searches));
  const aiUse = data.today.readByAi / data.today.aiLimit;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Recherches" value={n(t.searches)} sub="Recherches validées (pas chaque lettre tapée)" />
        <Kpi label="Sans résultat" value={pct(t.noResult, t.searches)} sub={`${n(t.noResult)} recherche${t.noResult > 1 ? "s" : ""}`} />
        <Kpi label="Résultat ouvert" value={pct(t.withClick, t.searches)} sub="Le client a ouvert au moins un résultat" />
        <Kpi label="Durée moyenne" value={t.searches ? `${(t.ms / t.searches / 1000).toFixed(1)} s` : "–"} sub={`Lues par l'IA : ${n(t.readByAi)} · déjà lues : ${n(t.readFromCache)}`} />
      </div>

      <Box title="Par volet">
        {data.domains.length === 0 ? <p className="text-sm text-slate-600">Aucune recherche sur cette période.</p> : (
          <Table head={["Volet", "Recherches", "Sans résultat", "Seulement des produits proches", "Résultat ouvert", "Lues par l'IA", "Erreurs IA", "Durée moy. / lente"]}>
            {data.domains.map((d) => (
              <tr key={d.domain}>
                <td className="py-2 pr-3 font-semibold text-ink">{DOMAIN_LABEL[d.domain] ?? d.domain}</td>
                <td className="py-2 pr-3">{n(d.searches)}</td>
                <td className="py-2 pr-3">{n(d.noResult)} ({pct(d.noResult, d.searches)})</td>
                <td className="py-2 pr-3">{d.domain === "shop" ? n(d.onlyAlternatives) : "–"}</td>
                <td className="py-2 pr-3">{pct(d.withClick, d.searches)}</td>
                <td className="py-2 pr-3">{n(d.readByAi)}{d.readFromCache ? ` (+${n(d.readFromCache)} déjà lues)` : ""}</td>
                <td className="py-2 pr-3">{d.aiErrors ? <span className="font-semibold text-red-700">{n(d.aiErrors)}</span> : "0"}</td>
                <td className="py-2 pr-3">{(d.avgMs / 1000).toFixed(1)} s / {(d.p95Ms / 1000).toFixed(1)} s</td>
              </tr>
            ))}
          </Table>
        )}
      </Box>

      <div className="grid gap-5 lg:grid-cols-2">
        <Box title="IA aujourd'hui">
          <div>
            <div className="flex justify-between text-sm"><span>Phrases lues par l'IA</span><span className="font-semibold">{n(data.today.readByAi)} / {n(data.today.aiLimit)}</span></div>
            <div className="mt-1 h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${aiUse >= 0.9 ? "bg-red-500" : "bg-brand-700"}`} style={{ width: `${Math.min(100, aiUse * 100)}%` }} /></div>
            <p className="mt-1 text-xs text-slate-500">Au-delà de la limite du jour, la recherche continue avec les règles seules, sans IA.</p>
          </div>
          <div>
            <div className="flex justify-between text-sm"><span>Neurones utilisés</span><span className="font-semibold">{n(Math.round(data.today.neurons))} / {n(data.today.freeNeurons)} gratuits</span></div>
            <div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-gold-500" style={{ width: `${Math.min(100, (data.today.neurons / data.today.freeNeurons) * 100)}%` }} /></div>
          </div>
          <p className="text-sm text-slate-600">
            Sur la période : {n(Math.round(data.cost.neurons))} neurones, coût payant estimé {data.cost.paidUsd > 0 ? `${data.cost.paidUsd.toFixed(2)} USD` : "0 (dans la part gratuite)"}.
            Au-delà de la part gratuite, Cloudflare compte {data.cost.usdPer1000} USD pour 1 000 neurones.
          </p>
          <p className="text-xs text-slate-500">Les lectures pendant la frappe ne passent jamais par l'IA. Une phrase déjà lue n'est pas relue.</p>
        </Box>
        <Box title="Recherches par jour">
          {data.daily.length === 0 ? <p className="text-sm text-slate-600">Aucune recherche sur cette période.</p> : (
            <div className="flex h-36 items-end gap-1">
              {data.daily.map((d) => (
                <div key={d.day} className="flex flex-1 flex-col items-center justify-end" title={`${d.day} : ${d.searches} recherches, ${d.noResult} sans résultat`}>
                  <div className="w-full rounded-t bg-brand-700" style={{ height: `${(d.searches / maxDay) * 100}%` }}>
                    <div className="w-full rounded-t bg-red-400" style={{ height: `${d.searches ? (d.noResult / d.searches) * 100 : 0}%` }} />
                  </div>
                  <span className="mt-1 text-[10px] text-slate-500">{d.day.slice(8)}</span>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-slate-500">En rouge, la part sans résultat.</p>
          <p className="text-sm text-slate-600">Produits de la boutique indexés pour la recherche par le sens : {n(data.index.withVector)} sur {n(data.index.products)} visibles.</p>
        </Box>
      </div>
    </div>
  );
}

function NoResultTab({ days, domain, onSynonym }: { days: number; domain: Domain; onSynonym?: (q: string) => void }) {
  const { data, error } = useLoad<{ searches: Grouped[] }>(`/admin/search/no-results?days=${days}&domain=${domain}`);
  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner />;
  return (
    <Box title="Recherches sans résultat">
      <p className="text-sm text-slate-600">Ce que les clients veulent et que NOHIVO n'a pas encore, ou des mots que le moteur ne comprend pas. Un synonyme aide le moteur à lire un mot de la boutique.</p>
      {data.searches.length === 0 ? <p className="text-sm text-slate-600">Aucune recherche sans résultat sur cette période.</p> : (
        <Table head={["Recherche", "Volet", "Fois", "Personnes", "Compris", "Dernière", ""]}>
          {data.searches.map((s) => (
            <tr key={s.domain + s.normalized}>
              <td className="py-2 pr-3 font-semibold text-ink">{s.query}</td>
              <td className="py-2 pr-3">{DOMAIN_LABEL[s.domain] ?? s.domain}{s.domain === "shop" && s.alternatives ? " · produits proches montrés" : ""}</td>
              <td className="py-2 pr-3">{n(s.searches)}</td>
              <td className="py-2 pr-3">{n(s.people ?? 0)}</td>
              <td className="py-2 pr-3 text-slate-600">{criteriaText(s.criteria) || "–"}</td>
              <td className="py-2 pr-3 text-slate-600">{when(s.lastAt)}</td>
              <td className="py-2 pr-3">{onSynonym && s.domain === "shop" && <button className="text-sm font-semibold text-brand-700" onClick={() => onSynonym(s.normalized)}>Synonyme</button>}</td>
            </tr>
          ))}
        </Table>
      )}
    </Box>
  );
}

function TopTab({ days, domain }: { days: number; domain: Domain }) {
  const { data, error } = useLoad<{ searches: Grouped[] }>(`/admin/search/top?days=${days}&domain=${domain}`);
  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner />;
  return (
    <Box title="Les plus cherchées">
      {data.searches.length === 0 ? <p className="text-sm text-slate-600">Aucune recherche sur cette période.</p> : (
        <Table head={["Recherche", "Volet", "Fois", "Résultats en moyenne", "Sans résultat", "Résultat ouvert", "Dernière"]}>
          {data.searches.map((s) => (
            <tr key={s.domain + s.normalized}>
              <td className="py-2 pr-3 font-semibold text-ink">{s.query}</td>
              <td className="py-2 pr-3">{DOMAIN_LABEL[s.domain] ?? s.domain}</td>
              <td className="py-2 pr-3">{n(s.searches)}</td>
              <td className="py-2 pr-3">{s.avgResults ?? 0}</td>
              <td className="py-2 pr-3">{n(s.noResult ?? 0)}</td>
              <td className="py-2 pr-3">{pct(s.withClick ?? 0, s.searches)}</td>
              <td className="py-2 pr-3 text-slate-600">{when(s.lastAt)}</td>
            </tr>
          ))}
        </Table>
      )}
    </Box>
  );
}

function RecentTab({ days, domain }: { days: number; domain: Domain }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [days, domain]);
  const { data, error } = useLoad<{ searches: Recent[]; pageSize: number }>(`/admin/search/recent?days=${days}&domain=${domain}&page=${page}`);
  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner />;
  return (
    <Box title="Dernières recherches" right={
      <div className="flex gap-2">
        <button className="btn-outline px-3 py-1" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédentes</button>
        <button className="btn-outline px-3 py-1" disabled={data.searches.length < data.pageSize} onClick={() => setPage(page + 1)}>Suivantes</button>
      </div>
    }>
      <p className="text-sm text-slate-600">Aucun nom de client n'est montré : seulement si la personne était connectée.</p>
      {data.searches.length === 0 ? <p className="text-sm text-slate-600">Aucune recherche sur cette période.</p> : (
        <Table head={["Quand", "Recherche", "Volet", "Compris", "Lu par", "Résultats", "Ouverts", "Durée"]}>
          {data.searches.map((s) => (
            <tr key={s.id} className="align-top">
              <td className="whitespace-nowrap py-2 pr-3 text-slate-600">{when(s.createdAt)}</td>
              <td className="py-2 pr-3 font-semibold text-ink">{s.query}{!s.signedIn && <span className="ml-1 text-xs font-normal text-slate-500">(visiteur)</span>}</td>
              <td className="py-2 pr-3">{DOMAIN_LABEL[s.domain] ?? s.domain}</td>
              <td className="py-2 pr-3 text-slate-600">{criteriaText(s.criteria) || "–"}</td>
              <td className="py-2 pr-3">
                {BY_LABEL[s.by] ?? s.by}
                {s.aiError && <span className="block text-xs text-red-700" title={s.aiError}>IA indisponible, règles utilisées</span>}
              </td>
              <td className="py-2 pr-3">{s.results}{s.alternatives ? ` (+${s.alternatives} proches)` : ""}</td>
              <td className="py-2 pr-3">{s.clicks}</td>
              <td className="py-2 pr-3">{(s.ms / 1000).toFixed(1)} s</td>
            </tr>
          ))}
        </Table>
      )}
    </Box>
  );
}

function SynonymsTab({ canEdit, draft }: { canEdit: boolean; draft: string }) {
  const action = useStoreAction();
  const [list, setList] = useState<Synonym[] | null>(null);
  const [term, setTerm] = useState(draft);
  const [expandsTo, setExpandsTo] = useState("");
  const [filter, setFilter] = useState("");
  const load = useCallback(() => api.get<{ synonyms: Synonym[] }>("/admin/search/synonyms").then((r) => setList(r.synonyms)).catch(() => setList([])), []);
  useEffect(() => { load(); }, [load]);
  const add = () => action.run(async () => {
    await api.post("/admin/search/synonyms", { term, expandsTo });
    setTerm(""); setExpandsTo("");
    await load();
  }, "Synonyme ajouté. Il est utilisé dans les minutes qui suivent.");
  const toggle = (s: Synonym) => action.run(async () => {
    await api.patch(`/admin/search/synonyms/${s.id}`, { active: !s.active });
    await load();
  }, s.active ? "Synonyme désactivé." : "Synonyme réactivé.");
  const shown = (list ?? []).filter((s) => !filter || `${s.term} ${s.expandsTo}`.includes(filter.toLowerCase()));
  return (
    <Box title="Synonymes de la boutique">
      <p className="text-sm text-slate-600">
        Un mot du client et ce qu'il veut dire dans le catalogue : « ordi » veut dire « ordinateur », « baffle » veut dire « enceinte ».
        Un synonyme ne change aucun produit ni aucun prix, il aide seulement le moteur à lire la phrase.
      </p>
      {canEdit && (
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Mot du client"><input className="input" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Ex. : baffle" /></Field>
          <Field label="Veut dire"><input className="input" value={expandsTo} onChange={(e) => setExpandsTo(e.target.value)} placeholder="Ex. : enceinte" /></Field>
          <button className="btn-primary" disabled={action.busy || term.trim().length < 2 || expandsTo.trim().length < 2} onClick={add}>Ajouter</button>
        </div>
      )}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <input className="input" placeholder="Chercher un synonyme" value={filter} onChange={(e) => setFilter(e.target.value)} />
      {!list ? <Spinner /> : (
        <Table head={["Mot du client", "Veut dire", "État", ""]}>
          {shown.map((s) => (
            <tr key={s.id}>
              <td className="py-2 pr-3 font-semibold text-ink">{s.term}</td>
              <td className="py-2 pr-3">{s.expandsTo}</td>
              <td className="py-2 pr-3">{s.active ? "Actif" : <span className="text-slate-500">Désactivé</span>}</td>
              <td className="py-2 pr-3 text-right">{canEdit && <button className="text-sm font-semibold text-brand-700" disabled={action.busy} onClick={() => toggle(s)}>{s.active ? "Désactiver" : "Réactiver"}</button>}</td>
            </tr>
          ))}
        </Table>
      )}
    </Box>
  );
}
