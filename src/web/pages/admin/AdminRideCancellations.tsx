import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { formatDateTime, useAction } from "../../lib/jobs";
import { useAuth } from "../../lib/auth";
import { flag } from "../../lib/ref";

interface Rules { perKmMinor: number; capMinor: number; freeSeconds: number; delayFactor: number; delayExtraMin: number; idleMin: number }
interface Sanctions { windowDays: number; secondDays: number; countLate: boolean }
interface Country { code: string; name: string; currency: string; go: Rules; flash: Rules; sanctions: Sanctions }
interface Row {
  id: string; rideId: string; kind: "client" | "courier" | "late"; service: "go" | "flash"; country: string | null; approachM: number; feeMinor: number;
  currency: string | null; sanction: string | null; sanctionUntil: string | null; reason: string | null; createdAt: string;
  clientName: string | null; clientMemberId: string | null; courierName: string | null; courierMemberId: string | null;
}

const KIND: Record<Row["kind"], string> = { client: "Annulée par le client", courier: "Rendue par le partenaire", late: "Retard excessif" };
const SANCTION: Record<string, string> = { midnight: "Suspendu jusqu'à minuit", days: "Suspendu quelques jours", disabled: "Hors service" };
const zeroUnits = (cur: string) => ["XAF", "XOF", "GNF", "RWF"].includes(cur);

/** NOHIVO RIDE (Romaric, 2026-12-20): « Gestion des portefeuilles et annulations », réglée par pays, courses et livraisons. */
export function AdminRideCancellations() {
  const { user } = useAuth();
  const canEdit = !!user?.permissions?.some((p) => p === "ride.manage" || p === "rates.manage");
  const [countries, setCountries] = useState<Country[] | null>(null);
  const [code, setCode] = useState("");
  useEffect(() => {
    api.get<{ countries: Country[] }>("/admin/mobility/cancellations/settings").then((r) => {
      setCountries(r.countries);
      setCode((c) => c || r.countries[0]?.code || "");
    });
  }, []);
  const country = countries?.find((k) => k.code === code) ?? null;
  return (
    <>
      <PageTitle>Portefeuilles et annulations</PageTitle>
      {!countries ? <Spinner /> : (
        <>
          <div className="mb-4 flex flex-wrap gap-2 text-sm">
            {countries.map((k) => (
              <button key={k.code} className={`rounded-full px-3 py-1 ${code === k.code ? "bg-gold-100 font-semibold text-brand-900" : "text-slate-600 hover:bg-slate-100"}`}
                onClick={() => setCode(k.code)}>{flag(k.code)} {k.name}</button>
            ))}
          </div>
          {country && <CountryRules key={country.code} country={country} canEdit={canEdit}
            onSaved={(k) => setCountries((all) => all?.map((x) => (x.code === k.code ? k : x)) ?? null)} />}
          <History country={code} />
        </>
      )}
    </>
  );
}

function CountryRules({ country, canEdit, onSaved }: { country: Country; canEdit: boolean; onSaved: (k: Country) => void }) {
  const { msg, busy, run } = useAction();
  const [go, setGo] = useState(country.go);
  const [flash, setFlash] = useState(country.flash);
  const [s, setS] = useState(country.sanctions);
  const save = () => run(async () => {
    await api.put(`/admin/mobility/cancellations/settings/${country.code}`, { go, flash, sanctions: s });
    onSaved({ ...country, go, flash, sanctions: s });
  }, "Règles enregistrées.");
  return (
    <section className="card mb-6 space-y-5 p-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <RulesForm title="COURSES (GO)" rules={go} currency={country.currency} disabled={!canEdit} onChange={setGo} />
        <RulesForm title="LIVRAISONS (FLASH)" rules={flash} currency={country.currency} disabled={!canEdit} onChange={setFlash} />
      </div>
      <fieldset className="space-y-3" disabled={!canEdit}>
        <legend className="font-semibold text-brand-800">Sanctions des chauffeurs et livreurs</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <Num label="Période comptée (jours)" value={s.windowDays} onChange={(v) => setS({ ...s, windowDays: v })} />
          <Num label="2e annulation : jours de suspension" value={s.secondDays} onChange={(v) => setS({ ...s, secondDays: v })} />
          <label className="flex items-center gap-2 self-end text-sm">
            <input type="checkbox" checked={s.countLate} onChange={(e) => setS({ ...s, countLate: e.target.checked })} />Le retard excessif compte
          </label>
        </div>
        <p className="text-xs text-slate-500">1re : jusqu'à minuit · 2e : {s.secondDays} jours · 3e : hors service</p>
      </fieldset>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {canEdit && <button className="btn-primary" disabled={busy} onClick={save}>Enregistrer pour {country.name}</button>}
    </section>
  );
}

function RulesForm({ title, rules, currency, disabled, onChange }: { title: string; rules: Rules; currency: string; disabled: boolean; onChange: (r: Rules) => void }) {
  const f = zeroUnits(currency) ? 1 : 100;
  const cur = currency === "XAF" || currency === "XOF" ? "FCFA" : currency;
  return (
    <fieldset className="space-y-3 rounded-xl bg-brand-50 p-4" disabled={disabled}>
      <legend className="px-1 font-semibold text-brand-800">{title}</legend>
      <div className="grid grid-cols-2 gap-3">
        <Num label={`Prix par km parcouru (${cur})`} value={rules.perKmMinor / f} step={f === 1 ? 1 : 0.01} onChange={(v) => onChange({ ...rules, perKmMinor: Math.round(v * f) })} />
        <Num label={`Plafond (${cur})`} value={rules.capMinor / f} step={f === 1 ? 1 : 0.01} onChange={(v) => onChange({ ...rules, capMinor: Math.round(v * f) })} />
        <Num label="Gratuit après acceptation (min)" value={rules.freeSeconds / 60} step={0.5} onChange={(v) => onChange({ ...rules, freeSeconds: Math.round(v * 60) })} />
        <Num label="Immobile depuis (min)" value={rules.idleMin} onChange={(v) => onChange({ ...rules, idleMin: v })} />
        <Num label="Retard : temps prévu ×" value={rules.delayFactor} step={0.1} onChange={(v) => onChange({ ...rules, delayFactor: v })} />
        <Num label="Retard : + minutes" value={rules.delayExtraMin} onChange={(v) => onChange({ ...rules, delayExtraMin: v })} />
      </div>
    </fieldset>
  );
}

function Num({ label, value, step = 1, onChange }: { label: string; value: number; step?: number; onChange: (v: number) => void }) {
  return (
    <label className="block text-xs text-slate-600">{label}
      <input className="input mt-1" type="number" min={0} step={step} value={Number.isFinite(value) ? value : 0} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function History({ country }: { country: string }) {
  const [kind, setKind] = useState<"" | Row["kind"]>("");
  const [service, setService] = useState<"" | "go" | "flash">("");
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [totals, setTotals] = useState<{ kind: string; currency: string; n: number; feeMinor: number }[]>([]);
  const load = useCallback(() => {
    setRows(null);
    const q = new URLSearchParams({ days: String(days) });
    if (country) q.set("country", country);
    if (kind) q.set("kind", kind);
    if (service) q.set("service", service);
    api.get<{ cancellations: Row[]; totals: typeof totals }>(`/admin/mobility/cancellations?${q}`).then((r) => { setRows(r.cancellations); setTotals(r.totals); });
  }, [country, kind, service, days]);
  useEffect(load, [load]);
  return (
    <section className="card p-5">
      <h2 className="mb-3 font-display text-lg font-bold text-brand-800">Historique des annulations</h2>
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        <select className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="">Toutes</option>
          {(Object.keys(KIND) as Row["kind"][]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}
        </select>
        <select className="input w-auto" value={service} onChange={(e) => setService(e.target.value as typeof service)}>
          <option value="">Courses et livraisons</option><option value="go">Courses</option><option value="flash">Livraisons</option>
        </select>
        <select className="input w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[7, 30, 90, 365].map((d) => <option key={d} value={d}>{d} jours</option>)}
        </select>
      </div>
      {totals.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2 text-xs">
          {totals.map((t) => (
            <span key={`${t.kind}${t.currency}`} className="badge bg-brand-50 text-brand-800">
              {KIND[t.kind as Row["kind"]] ?? t.kind} : {t.n}{t.feeMinor > 0 && t.currency ? ` · ${formatMoney(t.feeMinor, t.currency, "fr")} versés` : ""}
            </span>
          ))}
        </div>
      )}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="text-sm text-slate-500">Aucune annulation.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr><th className="py-2 pr-3">Date</th><th className="pr-3">Type</th><th className="pr-3">Client</th><th className="pr-3">Partenaire</th><th className="pr-3">Km</th><th className="pr-3">Frais</th><th>Sanction</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 align-top">
                  <td className="py-2 pr-3 whitespace-nowrap">{formatDateTime(r.createdAt, "fr")}<br /><span className="text-xs text-slate-500">{r.service === "flash" ? "Livraison" : "Course"}</span></td>
                  <td className="pr-3">{KIND[r.kind]}{r.reason && r.kind !== "late" ? <span className="block text-xs text-slate-500">{r.reason}</span> : null}</td>
                  <td className="pr-3">{r.clientName}<span className="block font-mono text-xs text-slate-500">{r.clientMemberId}</span></td>
                  <td className="pr-3">{r.courierName ?? "—"}<span className="block font-mono text-xs text-slate-500">{r.courierMemberId}</span></td>
                  <td className="pr-3">{(r.approachM / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</td>
                  <td className="pr-3">{r.feeMinor > 0 && r.currency ? formatMoney(r.feeMinor, r.currency, "fr") : "—"}</td>
                  <td>{r.sanction ? SANCTION[r.sanction] ?? r.sanction : "—"}{r.sanctionUntil ? <span className="block text-xs text-slate-500">jusqu'au {formatDateTime(r.sanctionUntil, "fr")}</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
