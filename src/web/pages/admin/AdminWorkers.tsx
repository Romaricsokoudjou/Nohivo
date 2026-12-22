import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { flag } from "../../lib/ref";

const decimals = (currency: string) => (["XAF", "XOF", "GNF", "RWF"].includes(currency) ? 0 : 2);
const toInput = (minor: number | null, currency: string) => (minor == null ? "" : String(minor / 10 ** decimals(currency)));
const toMinor = (raw: string, currency: string): number | null | "bad" => {
  const v = raw.replace(",", ".").replace(/\s/g, "");
  if (!v) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return "bad";
  return Math.round(n * 10 ** decimals(currency));
};

interface CountryRate {
  countryCode: string; country: string; currencyCode: string; baseMinor: number | null; perKmMinor: number | null;
  travelCapMinor: number | null; tradePrices: number; pros: number;
}
type Edit = { base: string; perKm: string; cap: string };

/**
 * WORKERS prices (Romaric, 2026-12-22): per country the starting price of every service, the Workers' travel per km
 * and its cap; per service, its own starting price when it differs. The client sees one price, travel included.
 */
export function AdminWorkersRates() {
  const { errorText } = useI18n();
  const [rows, setRows] = useState<CountryRate[] | null>(null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(() => {
    api.get<{ rates: CountryRate[] }>("/admin/workers/rates").then((r) => {
      setRows(r.rates);
      setEdits(Object.fromEntries(r.rates.map((x) => [x.countryCode, {
        base: toInput(x.baseMinor, x.currencyCode), perKm: toInput(x.perKmMinor, x.currencyCode), cap: toInput(x.travelCapMinor, x.currencyCode),
      }])));
    }).catch((e) => setMsg({ kind: "error", text: errorText(e.code) }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);

  const save = async (r: CountryRate) => {
    setMsg(null);
    const e = edits[r.countryCode];
    const base = toMinor(e.base, r.currencyCode), perKm = toMinor(e.perKm, r.currencyCode), cap = toMinor(e.cap, r.currencyCode);
    if (base === "bad" || perKm === "bad" || cap === "bad" || base === 0) return setMsg({ kind: "error", text: `${r.country} : montant incorrect.` });
    setBusy(r.countryCode);
    try {
      await api.put(`/admin/workers/rates/${r.countryCode}`, { baseMinor: base, perKmMinor: perKm ?? 0, travelCapMinor: cap ?? 0 });
      setMsg({ kind: "success", text: `Prix WORKERS enregistrés pour ${r.country}.` });
      load();
    } catch (err) {
      setMsg({ kind: "error", text: errorText((err as ApiRequestError).code) });
    } finally {
      setBusy("");
    }
  };
  const set = (code: string, k: keyof Edit, v: string) => setEdits({ ...edits, [code]: { ...edits[code], [k]: v } });

  return (
    <>
      <PageTitle>WORKERS · prix</PageTitle>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {!rows ? <Spinner /> : (
        <div className="space-y-3">
          {rows.map((r) => (
            <section key={r.countryCode} className="card p-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-40 flex-1">
                  <p className="font-semibold">{flag(r.countryCode)} {r.country}</p>
                  <p className="text-xs text-slate-500">{r.pros} Workers · {r.currencyCode}</p>
                </div>
                {([["base", "Prix de départ"], ["perKm", "Déplacement le km"], ["cap", "Déplacement au plus"]] as const).map(([k, label]) => (
                  <label key={k} className="text-xs text-slate-600">
                    {label}
                    <input className="input mt-1 w-32 py-1.5" inputMode="decimal" value={edits[r.countryCode]?.[k] ?? ""} onChange={(e) => set(r.countryCode, k, e.target.value)} />
                  </label>
                ))}
                <button className="btn-primary px-3 py-1.5" disabled={busy === r.countryCode} onClick={() => save(r)}>Enregistrer</button>
              </div>
              <button className="mt-3 text-sm font-semibold text-brand-700 underline" onClick={() => setOpen(open === r.countryCode ? null : r.countryCode)}>
                Prix par service{r.tradePrices ? ` (${r.tradePrices})` : ""}
              </button>
              {open === r.countryCode && <TradePrices country={r} />}
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function TradePrices({ country }: { country: CountryRate }) {
  const { errorText } = useI18n();
  const [trades, setTrades] = useState<{ id: string; name: string; category: string; amountMinor: number | null }[] | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [msg, setMsg] = useState("");
  const load = useCallback(() => {
    api.get<{ trades: { id: string; name: string; category: string; amountMinor: number | null }[] }>(`/admin/workers/rates/${country.countryCode}/trades`).then((r) => {
      setTrades(r.trades);
      setEdits(Object.fromEntries(r.trades.map((t) => [t.id, toInput(t.amountMinor, country.currencyCode)])));
    }).catch((e) => setMsg(errorText(e.code)));
  }, [country.countryCode]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  const save = async (id: string) => {
    const v = toMinor(edits[id] ?? "", country.currencyCode);
    if (v === "bad" || v === 0) return setMsg("Montant incorrect.");
    try {
      await api.put(`/admin/workers/rates/${country.countryCode}/trades/${id}`, { amountMinor: v });
      setMsg("");
      load();
    } catch (e) {
      setMsg(errorText((e as ApiRequestError).code));
    }
  };
  if (!trades) return <Spinner />;
  const q = query.trim().toLowerCase();
  const list = q ? trades.filter((t) => t.name.toLowerCase().includes(q) || t.category.toLowerCase().includes(q)) : trades;
  return (
    <div className="mt-3 space-y-2">
      <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher un service" />
      {msg && <Alert>{msg}</Alert>}
      <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
        {list.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
            <span className="min-w-40 flex-1">{t.name} <span className="text-xs text-slate-400">· {t.category}</span></span>
            <input className="input w-28 py-1" inputMode="decimal" value={edits[t.id] ?? ""} placeholder={toInput(country.baseMinor, country.currencyCode)}
              onChange={(e) => setEdits({ ...edits, [t.id]: e.target.value })} aria-label={`Prix de départ, ${t.name}`} />
            <button className="btn-outline px-2 py-1 text-xs" onClick={() => save(t.id)}>OK</button>
            {t.amountMinor != null && <span className="text-xs text-slate-500">{formatMoney(t.amountMinor, country.currencyCode, "fr")}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface Proposal {
  id: string; name: string; description: string; amountMinor: number; currency: string; countryCode: string; status: string;
  reason: string | null; createdAt: string; proName: string; memberId: string; city: string;
}

/** Services proposed by Workers (« ajouter votre service »): validate (the service is created) or reject with a reason. */
export function AdminTradeProposals() {
  const { errorText } = useI18n();
  const [status, setStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const [rows, setRows] = useState<Proposal[] | null>(null);
  const [cats, setCats] = useState<{ id: string; name: string }[]>([]);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const load = useCallback(() => {
    setRows(null);
    api.get<{ proposals: Proposal[] }>(`/admin/workers/proposals?status=${status}`).then((r) => setRows(r.proposals))
      .catch((e) => setMsg({ kind: "error", text: errorText(e.code) }));
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  useEffect(() => { api.get<{ categories: { id: string; name: string }[] }>("/ref/catalog?lang=fr&module=workers").then((r) => setCats(r.categories)).catch(() => null); }, []);

  return (
    <>
      <PageTitle>WORKERS · services proposés</PageTitle>
      <div className="mb-4 flex gap-2">
        {([["pending", "À valider"], ["approved", "Validés"], ["rejected", "Refusés"]] as const).map(([k, label]) => (
          <button key={k} className={`badge py-1.5 ${status === k ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700"}`} onClick={() => setStatus(k)}>{label}</button>
        ))}
      </div>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {!rows ? <Spinner /> : !rows.length ? <p className="text-sm text-slate-500">Aucun service.</p> : (
        <div className="space-y-3">
          {rows.map((p) => <ProposalCard key={p.id} p={p} cats={cats} onDone={(text) => { setMsg({ kind: "success", text }); load(); }} />)}
        </div>
      )}
    </>
  );
}

function ProposalCard({ p, cats, onDone }: { p: Proposal; cats: { id: string; name: string }[]; onDone: (text: string) => void }) {
  const { errorText } = useI18n();
  const [panel, setPanel] = useState<"" | "approve" | "reject">("");
  const [name, setName] = useState(p.name);
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState(toInput(p.amountMinor, p.currency));
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, text: string) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      onDone(text);
    } catch (e) {
      setError(errorText((e as ApiRequestError).code));
    } finally {
      setBusy(false);
    }
  };
  const approve = () => {
    const v = toMinor(amount, p.currency);
    if (!category) return setError("Choisissez une catégorie.");
    if (v == null || v === "bad" || v === 0) return setError("Montant incorrect.");
    void run(() => api.post(`/admin/workers/proposals/${p.id}/approve`, { categoryId: category, nameFr: name.trim(), amountMinor: v }), `« ${name.trim()} » validé.`);
  };
  return (
    <section className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-display text-lg font-bold text-ink">{p.name}</p>
          <p className="text-xs text-slate-500">{p.proName} · {p.memberId} · {flag(p.countryCode)} {p.city}</p>
        </div>
        <p className="font-semibold text-brand-800">{formatMoney(p.amountMinor, p.currency, "fr")}</p>
      </div>
      <p className="whitespace-pre-line rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{p.description}</p>
      {p.reason && <p className="text-sm text-red-700">Raison : {p.reason}</p>}
      {p.status === "pending" && (
        <>
          <div className="flex gap-2">
            <button className="btn-primary px-3 py-1.5" onClick={() => setPanel(panel === "approve" ? "" : "approve")}>Valider</button>
            <button className="btn-outline px-3 py-1.5" onClick={() => setPanel(panel === "reject" ? "" : "reject")}>Refuser</button>
          </div>
          {panel === "approve" && (
            <div className="grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-3">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom du service" />
              <select className="input" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Catégorie">
                <option value="">Catégorie</option>
                {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Prix de départ" />
              <button className="btn-gold sm:col-span-3" disabled={busy} onClick={approve}>Créer le service</button>
            </div>
          )}
          {panel === "reject" && (
            <div className="space-y-2 rounded-xl bg-slate-50 p-3">
              <textarea className="input min-h-20" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Raison envoyée au Workers" />
              <button className="btn-danger w-full" disabled={busy || reason.trim().length < 3}
                onClick={() => run(() => api.post(`/admin/workers/proposals/${p.id}/reject`, { reason: reason.trim() }), `« ${p.name} » refusé.`)}>Refuser</button>
            </div>
          )}
        </>
      )}
      {error && <Alert>{error}</Alert>}
    </section>
  );
}
