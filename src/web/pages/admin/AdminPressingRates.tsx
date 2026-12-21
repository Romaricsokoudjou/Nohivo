import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { flag } from "../../lib/ref";

interface Rate {
  countryCode: string; country: string; currencyCode: string; pressings: number; updatedAt: string | null;
  washFold: number | null; washIron: number | null; ironOnly: number | null;
}
type Key = "washFold" | "washIron" | "ironOnly";
const KEYS: [Key, string][] = [["washFold", "Lavage et pliage"], ["washIron", "Lavage et repassage"], ["ironOnly", "Repassage seul"]];
const decimals = (currency: string) => (["XAF", "XOF", "GNF", "RWF"].includes(currency) ? 0 : 2);

/** Pressing prices per kilo, one row per country, in its currency (Romaric, 2026-12-21). Empty = not set yet. */
export function AdminPressingRates() {
  const { errorText } = useI18n();
  const [rows, setRows] = useState<Rate[] | null>(null);
  const [edits, setEdits] = useState<Record<string, Record<Key, string>>>({});
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(() => {
    api.get<{ rates: Rate[] }>("/admin/pressing-rates").then((r) => {
      setRows(r.rates);
      const next: Record<string, Record<Key, string>> = {};
      for (const x of r.rates) {
        const d = decimals(x.currencyCode);
        next[x.countryCode] = Object.fromEntries(KEYS.map(([k]) => [k, x[k] == null ? "" : String(x[k]! / 10 ** d)])) as Record<Key, string>;
      }
      setEdits(next);
    }).catch((e) => setMsg({ kind: "error", text: errorText(e.code) }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);

  const save = async (r: Rate) => {
    setMsg(null);
    const d = decimals(r.currencyCode);
    const body: Record<Key, number | null> = { washFold: null, washIron: null, ironOnly: null };
    for (const [k, label] of KEYS) {
      const raw = (edits[r.countryCode]?.[k] ?? "").replace(",", ".").replace(/\s/g, "");
      if (!raw) continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0) return setMsg({ kind: "error", text: `${r.country} : prix « ${label} » incorrect.` });
      body[k] = Math.round(n * 10 ** d);
    }
    setBusy(r.countryCode);
    try {
      await api.put(`/admin/pressing-rates/${r.countryCode}`, body);
      setMsg({ kind: "success", text: `Prix au kilo enregistrés pour ${r.country}.` });
      load();
    } catch (e) {
      setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) });
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <PageTitle>Pressings · prix au kilo</PageTitle>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {!rows ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2">Pays</th>{KEYS.map(([k, label]) => <th key={k} className="px-4 py-2">{label}</th>)}<th /></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.countryCode} className="border-t border-slate-100">
                  <td className="px-4 py-3">
                    <p className="font-semibold">{flag(r.countryCode)} {r.country}</p>
                    <p className="text-xs text-slate-500">{r.pressings} pressings · {r.currencyCode} le kg</p>
                  </td>
                  {KEYS.map(([k, label]) => (
                    <td key={k} className="px-4 py-3">
                      <input
                        className="input w-28 py-1.5"
                        inputMode="decimal"
                        aria-label={`${label}, ${r.country}`}
                        value={edits[r.countryCode]?.[k] ?? ""}
                        onChange={(e) => setEdits({ ...edits, [r.countryCode]: { ...edits[r.countryCode], [k]: e.target.value } })}
                      />
                      {r[k] != null && <p className="mt-1 text-xs text-slate-500">{formatMoney(r[k], r.currencyCode, "fr")}</p>}
                    </td>
                  ))}
                  <td className="px-4 py-3 text-right">
                    <button className="btn-primary px-3 py-1.5" disabled={busy === r.countryCode} onClick={() => save(r)}>Enregistrer</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
