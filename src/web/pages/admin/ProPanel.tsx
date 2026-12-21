import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Check, ChevronDown, ChevronUp, Trash2, X } from "lucide-react";
import { Alert, BlueCheck, GoldCrown, Spinner } from "../../components/ui";
import { api, ApiRequestError } from "../../lib/api";
import { useI18n } from "../../lib/i18n";

export type ProPanelKind = "workers" | "claim" | "lingo" | "supplier" | "place" | "courier" | "care";

interface PanelState { userId: string; name: string; status: string; removed: boolean; blueBadge: boolean; meritCrown: boolean; memberId: string }

/**
 * Opens under a professional in every ADMIN list (Romaric, 2026-12-21): validate, or refuse with a reason sent to them;
 * at any time, even once validated, give or take back the blue badge and the gold crown, or remove them from NOHIVO.
 */
export function ProPanel({ kind, id, pending, onApprove, onReject, detailTo, onChanged, children }: {
  kind: ProPanelKind;
  id: string;
  /** The row waits for a decision: Valider and Refuser are shown. */
  pending: boolean;
  onApprove?: () => Promise<unknown>;
  onReject?: (reason: string) => Promise<unknown>;
  /** The full file, for documents checked one by one. */
  detailTo?: string;
  onChanged: () => void;
  children?: ReactNode;
}) {
  const { errorText } = useI18n();
  const [data, setData] = useState<PanelState | null>(null);
  const [mode, setMode] = useState<"" | "reject" | "remove">("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  const load = () => api.get<PanelState>(`/admin/pro-panel/${kind}/${id}`).then(setData).catch((e) => setMsg({ kind: "error", text: errorText(e.code) }));
  useEffect(() => { void load(); }, [kind, id]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn: () => Promise<unknown>, done: string, refreshList = true) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: "success", text: done });
      setMode("");
      setReason("");
      await load();
      if (refreshList) onChanged();
    } catch (e) {
      setMsg({ kind: "error", text: errorText((e as ApiRequestError).code ?? "unknown") });
    } finally {
      setBusy(false);
    }
  };
  const confirmWithReason = () => {
    if (reason.trim().length < 3) return setMsg({ kind: "error", text: "Écrivez d'abord la raison." });
    if (mode === "reject" && onReject) void run(() => onReject(reason.trim()), "Refus envoyé.");
    if (mode === "remove") void run(() => api.post(`/admin/pro-panel/${kind}/${id}/remove`, { reason: reason.trim() }), "Retiré de NOHIVO.");
  };
  const mark = (key: "blueBadge" | "meritCrown") => data && run(
    () => api.post(`/admin/pro-panel/${kind}/${id}/marks`, { [key]: !data[key] }),
    key === "blueBadge" ? (data.blueBadge ? "Badge bleu retiré." : "Badge bleu donné.") : (data.meritCrown ? "Couronne retirée." : "Couronne en or donnée."),
    false,
  );

  return (
    <div className="space-y-3 border-t border-slate-100 bg-ivory/60 p-4" onClick={(e) => e.stopPropagation()}>
      {children}
      {!data && !msg ? <Spinner /> : null}
      {data && (
        <>
          <p className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
            <span className="font-mono font-semibold text-ink">{data.memberId}</span>
            {data.blueBadge && <BlueCheck className="h-4 w-4" />}
            {data.meritCrown && <GoldCrown className="h-4 w-4" />}
            {data.removed && <span className="font-semibold text-red-700">· Retiré de NOHIVO ou refusé</span>}
          </p>
          {pending && (onApprove || onReject) && (
            <div className="grid grid-cols-2 gap-2">
              {onApprove && (
                <button type="button" className="btn-primary flex items-center justify-center gap-1" disabled={busy} onClick={() => run(onApprove, "Validé.")}>
                  <Check className="h-4 w-4" aria-hidden="true" />Valider
                </button>
              )}
              {onReject && (
                <button type="button" className={`btn-outline flex items-center justify-center gap-1 text-red-700 ${mode === "reject" ? "border-red-400" : ""}`} disabled={busy}
                  onClick={() => { setMode(mode === "reject" ? "" : "reject"); setReason(""); }}>
                  <X className="h-4 w-4" aria-hidden="true" />Refuser
                </button>
              )}
            </div>
          )}
          {mode && (
            <div className="space-y-2 rounded-xl border border-red-200 bg-white p-3">
              <label className="block text-xs font-semibold text-red-700" htmlFor={`reason-${id}`}>
                {mode === "reject" ? "Raison du refus (obligatoire, envoyée au pro)" : "Raison du retrait (obligatoire, envoyée au pro)"}
              </label>
              <textarea id={`reason-${id}`} className="input min-h-[72px] text-sm" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
              <div className="flex gap-2">
                <button type="button" className="btn-primary flex-1 bg-red-700 hover:bg-red-800" disabled={busy} onClick={confirmWithReason}>
                  {mode === "reject" ? "Envoyer le refus" : "Retirer de NOHIVO"}
                </button>
                <button type="button" className="btn-outline" disabled={busy} onClick={() => { setMode(""); setReason(""); }}>Annuler</button>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={() => mark("blueBadge")}
              className={`flex items-center justify-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold ${data.blueBadge ? "border border-[#1d9bf0] text-[#1d9bf0]" : "bg-[#1d9bf0] text-white"}`}>
              <BlueCheck className={`h-4 w-4 ${data.blueBadge ? "" : "fill-white text-[#1d9bf0]"}`} />{data.blueBadge ? "Retirer le badge bleu" : "Badge bleu"}
            </button>
            <button type="button" disabled={busy} onClick={() => mark("meritCrown")}
              className={`flex items-center justify-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold ${data.meritCrown ? "border border-gold-500 text-gold-700" : "bg-gold-400 text-brand-900"}`}>
              <GoldCrown className="h-4 w-4" />{data.meritCrown ? "Retirer la couronne" : "Couronne en or"}
            </button>
          </div>
          {!data.removed && mode !== "remove" && (
            <button type="button" disabled={busy} className="btn-outline flex w-full items-center justify-center gap-1 text-red-700" onClick={() => { setMode("remove"); setReason(""); }}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />Supprimer de NOHIVO
            </button>
          )}
          {detailTo && <Link to={detailTo} className="block text-center text-sm font-semibold text-brand-700">Ouvrir le dossier complet</Link>}
        </>
      )}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
    </div>
  );
}

/** Chevron shown at the end of a row that opens the panel. */
export function PanelChevron({ open }: { open: boolean }) {
  return open ? <ChevronUp className="h-5 w-5 text-slate-400" aria-hidden="true" /> : <ChevronDown className="h-5 w-5 text-slate-400" aria-hidden="true" />;
}

/** A table cell that holds the panel and stays in view when the table scrolls sideways on a phone. */
export function PanelRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="p-0">
        <div className="sticky left-0 w-[min(calc(100vw-2.5rem),640px)]">{children}</div>
      </td>
    </tr>
  );
}
