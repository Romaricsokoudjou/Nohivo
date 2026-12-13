import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { formatDateTime, L, useAction } from "../lib/jobs";
import { Alert } from "./ui";

interface CaseState {
  explanationRequest: string | null; explanationRequestedAt: string | null;
  explanationReply: string | null; explanationRepliedAt: string | null; suspendedUntil: string | null;
}

/**
 * Explanation asked by NOHIVO after reports, in NOHIVO PRO and NOHIVO HOME SERVICES, with the end of a suspension if any.
 * Shows nothing while no explanation is asked.
 */
export function CaseExplanation({ subject, className = "" }: { subject: "pro" | "care"; className?: string }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<CaseState | null>(null);
  const [text, setText] = useState("");
  const action = useAction();
  const load = useCallback(() => { api.get<{ case: CaseState | null }>(`/cases/${subject}/me`).then((r) => setData(r.case)).catch(() => null); }, [subject]);
  useEffect(load, [load]);
  if (!data?.explanationRequest) return null;
  return (
    <section className={`card space-y-3 border-red-200 p-5 ${className}`}>
      <h2 className="font-display text-lg font-bold text-ink">{l("Demande d'explication", "Explanation requested")}</h2>
      <p className="text-sm text-slate-700">{data.explanationRequest}</p>
      {data.suspendedUntil && new Date(data.suspendedUntil) > new Date() && (
        <p className="text-sm font-semibold text-red-700">{l("Suspendu jusqu'au ", "Suspended until ")}{formatDateTime(data.suspendedUntil, lang)}</p>
      )}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {data.explanationReply ? (
        <p className="rounded-xl bg-ivory p-3 text-sm text-slate-700">{data.explanationReply}</p>
      ) : (
        <>
          <textarea className="input" rows={4} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder={l("Votre explication", "Your explanation")} />
          <button className="btn-primary w-full" disabled={action.busy || text.trim().length < 10}
            onClick={() => action.run(() => api.post(`/cases/${subject}/me/explanation`, { text: text.trim() }), l("Explication envoyée à NOHIVO.", "Explanation sent to NOHIVO.")).then((ok) => { if (ok) load(); })}>
            {l("Envoyer mon explication", "Send my explanation")}
          </button>
        </>
      )}
    </section>
  );
}
