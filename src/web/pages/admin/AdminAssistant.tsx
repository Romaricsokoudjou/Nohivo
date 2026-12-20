import { useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useAction } from "../../lib/jobs";
import { useAuth } from "../../lib/auth";

interface Settings { enabled: boolean; dailyPerUser: number; dailyTotal: number; model: string }
interface Data {
  settings: Settings; aiReady: boolean; models: string[];
  today: { messages: number; tokens: number; people: number };
  days: { day: string; messages: number; tokens: number; people: number }[];
}

const MODEL_NAMES: Record<string, string> = {
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": "Llama 3.3 70B (conseillé)",
  "@cf/zai-org/glm-4.7-flash": "GLM 4.7 Flash",
  "@cf/deepseek-ai/deepseek-v4.1-flash-1214": "DeepSeek V4.1 Flash (offre payante Workers)",
  "@cf/meta/llama-3.1-8b-instruct-fp8-fast": "Llama 3.1 8B (le moins cher)",
};

/** ADMIN › Assistant NOHIVO: on or off, limits per day, use of the last days (Romaric, 2026-12-20). */
export function AdminAssistant() {
  const { user } = useAuth();
  const canEdit = !!user?.permissions?.includes("security.manage");
  const [data, setData] = useState<Data | null>(null);
  const [s, setS] = useState<Settings | null>(null);
  const { msg, busy, run } = useAction();
  useEffect(() => { api.get<Data>("/admin/assistant").then((d) => { setData(d); setS(d.settings); }); }, []);
  if (!data || !s) return <Spinner />;
  return (
    <>
      <PageTitle>Assistant NOHIVO</PageTitle>
      {!data.aiReady && <Alert kind="info">Cloudflare Workers AI n'est pas relié : l'assistant reste caché.</Alert>}
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><p className="text-xs text-slate-500">Questions aujourd'hui</p><p className="font-display text-2xl font-bold text-brand-800">{data.today.messages}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">Personnes aujourd'hui</p><p className="font-display text-2xl font-bold text-brand-800">{data.today.people}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">Mots utilisés aujourd'hui</p><p className="font-display text-2xl font-bold text-brand-800">{data.today.tokens.toLocaleString("fr-FR")}</p></div>
      </div>
      <fieldset className="card mb-5 space-y-3 p-5" disabled={!canEdit}>
        <label className="flex items-center gap-2 text-sm font-semibold text-brand-800">
          <input type="checkbox" checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />Assistant visible dans les applis
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-xs text-slate-600">Questions par personne et par jour
            <input className="input mt-1" type="number" min={1} value={s.dailyPerUser} onChange={(e) => setS({ ...s, dailyPerUser: Number(e.target.value) })} />
          </label>
          <label className="block text-xs text-slate-600">Questions par jour pour tout NOHIVO
            <input className="input mt-1" type="number" min={1} value={s.dailyTotal} onChange={(e) => setS({ ...s, dailyTotal: Number(e.target.value) })} />
          </label>
          <label className="block text-xs text-slate-600">Modèle
            <select className="input mt-1" value={s.model} onChange={(e) => setS({ ...s, model: e.target.value })}>
              {data.models.map((m) => <option key={m} value={m}>{MODEL_NAMES[m] ?? m}</option>)}
            </select>
          </label>
        </div>
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        {canEdit && <button className="btn-primary" disabled={busy} onClick={() => run(() => api.put("/admin/assistant", s), "Réglages enregistrés.")}>Enregistrer</button>}
      </fieldset>
      {data.days.length > 0 && (
        <section className="card p-5">
          <h2 className="mb-3 font-display text-lg font-bold text-brand-800">14 derniers jours</h2>
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500"><tr><th className="py-1">Jour</th><th>Questions</th><th>Personnes</th><th>Mots</th></tr></thead>
            <tbody>{data.days.map((d) => (
              <tr key={d.day} className="border-t border-slate-100"><td className="py-1.5">{d.day}</td><td>{d.messages}</td><td>{d.people}</td><td>{d.tokens.toLocaleString("fr-FR")}</td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
    </>
  );
}
