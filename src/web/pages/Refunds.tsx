import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Check, ChevronRight, ImagePlus, X } from "lucide-react";
import { Alert, Spinner } from "../components/ui";
import { api, formatMoney, toMinor } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { L, useAction } from "../lib/jobs";
import {
  ACTION_LABEL, CLIENT_STEPS, pick, REASON_LABEL, SERVICE_LABEL, STATUS_LABEL, STATUS_TONE,
  type EligibleOperation, type RefundDetail, type RefundRow, type RefundService, type RefundStatus,
} from "../lib/refunds";

/**
 * The client's refund requests (Romaric's specification and approved mock-up, 16 December 2026):
 * /mes-remboursements (list), /mes-remboursements/nouvelle (pick a paid operation, then the form), /mes-remboursements/:id (follow-up).
 */

function Header({ title, back }: { title: string; back: string }) {
  const { lang } = useI18n();
  const l = L(lang);
  return (
    <div className="mb-5 flex items-center gap-3">
      <Link to={back} aria-label={l("Retour", "Back")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-ink">
        <ArrowLeft className="h-5 w-5" aria-hidden="true" />
      </Link>
      <h1 className="font-display text-2xl font-bold text-ink">{title}</h1>
    </div>
  );
}

export function StatusBadge({ status }: { status: RefundStatus }) {
  const { lang } = useI18n();
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-extrabold ${STATUS_TONE[status]}`}>{pick(lang, STATUS_LABEL[status])}</span>;
}

export function MyRefundsPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const [rows, setRows] = useState<RefundRow[] | null>(null);
  useEffect(() => {
    api.get<{ requests: RefundRow[] }>("/refunds").then((r) => setRows(r.requests)).catch(() => setRows([]));
  }, []);
  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <Header title={l("Mes remboursements", "My refunds")} back="/activite" />
      <Link to="/mes-remboursements/nouvelle" className="btn-primary w-full">{l("Demander un remboursement", "Request a refund")}</Link>
      {rows === null ? <Spinner /> : rows.length === 0 ? null : (
        <ul className="mt-5 space-y-2.5">
          {rows.map((r) => (
            <li key={r.id}>
              <Link to={`/mes-remboursements/${r.id}`} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-extrabold tracking-wide text-brand-700">{SERVICE_LABEL[r.service]} · {r.sourceRef}</span>
                  <span className="block text-sm font-semibold text-ink">{r.number} · {formatMoney(r.approvedMinor ?? r.requestedMinor, r.currency, lang)}</span>
                  <span className="mt-1 block"><StatusBadge status={r.status} /></span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FilePicker({ files, setFiles }: { files: File[]; setFiles: (f: File[]) => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f, i) => (
        <span key={i} className="relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white text-[10px] text-slate-600">
          {f.type.startsWith("image/") ? <img src={URL.createObjectURL(f)} alt="" className="h-full w-full object-cover" /> : "PDF"}
          <button type="button" aria-label={l("Retirer", "Remove")} onClick={() => setFiles(files.filter((_, j) => j !== i))}
            className="absolute right-0.5 top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-ink">
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>
      ))}
      {files.length < 4 && (
        <label className="flex h-16 w-16 cursor-pointer items-center justify-center rounded-xl border border-dashed border-slate-400 bg-white text-brand-700">
          <ImagePlus className="h-5 w-5" aria-hidden="true" />
          <span className="sr-only">{l("Ajouter une photo ou un justificatif", "Add a photo or a document")}</span>
          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple className="sr-only"
            onChange={(e) => { setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, 4)); e.target.value = ""; }} />
        </label>
      )}
    </div>
  );
}

export function NewRefundPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [data, setData] = useState<{ operations: EligibleOperation[]; reasons: Record<RefundService, string[]> } | null>(null);
  const [picked, setPicked] = useState<EligibleOperation | null>(null);
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [done, setDone] = useState<{ id: string; number: string } | null>(null);
  const { msg, busy, run } = useAction();

  useEffect(() => {
    api.get<{ operations: EligibleOperation[]; reasons: Record<RefundService, string[]> }>("/refunds/eligible").then((d) => {
      setData(d);
      const pre = d.operations.find((o) => o.type === params.get("type") && o.id === params.get("id"));
      if (pre) choose(pre);
    }).catch(() => setData({ operations: [], reasons: {} as Record<RefundService, string[]> }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const units = (cur: string) => (["XAF", "XOF", "GNF", "RWF"].includes(cur) ? 0 : 2);
  function choose(o: EligibleOperation) {
    setPicked(o);
    setReason("");
    setAmount(String(o.refundableMinor / 10 ** units(o.currency)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!picked) return;
    const fd = new FormData();
    fd.set("sourceType", picked.type);
    fd.set("sourceId", picked.id);
    fd.set("reason", reason);
    fd.set("requestedMinor", String(toMinor(Number(amount.replace(",", ".")), picked.currency)));
    fd.set("description", description);
    for (const f of files) fd.append("files", f);
    await run(async () => setDone(await api.post<{ id: string; number: string }>("/refunds", fd)));
  }

  if (done) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-800"><Check className="h-7 w-7" aria-hidden="true" /></span>
        <h1 className="mt-4 font-display text-2xl font-bold text-ink">{l("Demande envoyée", "Request sent")}</h1>
        <p className="mt-2 text-lg font-extrabold text-brand-700">{done.number}</p>
        <button type="button" onClick={() => navigate(`/mes-remboursements/${done.id}`)} className="btn-primary mt-6 w-full">{l("Suivre ma demande", "Follow my request")}</button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <Header title={l("Demander un remboursement", "Request a refund")} back="/mes-remboursements" />
      {data === null ? <Spinner /> : !picked ? (
        data.operations.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">{l("Aucune opération payée à rembourser.", "No paid operation to refund.")}</p>
        ) : (
          <ul className="space-y-2.5">
            {data.operations.map((o) => (
              <li key={o.type + o.id}>
                <button type="button" onClick={() => choose(o)} className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-extrabold tracking-wide text-brand-700">{SERVICE_LABEL[o.service]} · {o.ref}</span>
                    <span className="block truncate text-sm font-semibold text-ink">{o.title}</span>
                    <span className="block text-xs text-slate-600">{new Date(o.createdAt).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR")} · {formatMoney(o.paidMinor, o.currency, lang)}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-extrabold tracking-wide text-brand-700">{SERVICE_LABEL[picked.service]}</span>
              <span className="text-slate-600">{picked.ref}</span>
            </div>
            <p className="mt-1 font-semibold text-ink">{picked.title}</p>
            <div className="mt-1 flex justify-between text-sm text-slate-600">
              <span>{l("Payé", "Paid")}</span>
              <span className="font-extrabold text-ink">{formatMoney(picked.paidMinor, picked.currency, lang)}</span>
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-2 font-semibold text-ink">{l("Motif", "Reason")}</legend>
            {(data.reasons[picked.service] ?? []).map((r) => (
              <label key={r} className={`flex min-h-11 items-center gap-3 rounded-xl border bg-white px-3 ${reason === r ? "border-2 border-brand-700" : "border-slate-200"}`}>
                <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} required />
                <span className="text-sm text-ink">{pick(lang, REASON_LABEL[r], r)}</span>
              </label>
            ))}
          </fieldset>
          <label className="block">
            <span className="mb-1 block font-semibold text-ink">{l("Montant demandé", "Amount requested")}</span>
            <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            <span className="mt-1 block text-xs text-slate-500">{l("Au plus", "At most")} {formatMoney(picked.refundableMinor, picked.currency, lang)}</span>
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-ink">{l("Description", "Description")}</span>
            <textarea className="input min-h-28" value={description} onChange={(e) => setDescription(e.target.value)} minLength={10} maxLength={2000} required />
          </label>
          <FilePicker files={files} setFiles={setFiles} />
          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
          <div className="flex gap-2">
            <button type="button" onClick={() => setPicked(null)} className="btn-outline">{l("Changer", "Change")}</button>
            <button type="submit" disabled={busy} className="btn-primary flex-1">{l("Envoyer la demande", "Send the request")}</button>
          </div>
        </form>
      )}
    </div>
  );
}

export function RefundDetailPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const { id = "" } = useParams();
  const [r, setR] = useState<RefundDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const { msg, busy, run } = useAction();
  const load = useCallback(() => {
    api.get<RefundDetail>(`/refunds/${id}`).then(setR).catch(() => setMissing(true));
  }, [id]);
  useEffect(load, [load]);

  if (missing) return <div className="mx-auto max-w-2xl px-4 py-6"><Header title={l("Demande", "Request")} back="/mes-remboursements" /><Alert>{l("Demande introuvable.", "Request not found.")}</Alert></div>;
  if (!r) return <Spinner />;

  const reached = (s: RefundStatus) => r.events.some((e) => e.to === s) || r.status === s;
  const stepDate = (s: RefundStatus) => r.events.filter((e) => e.to === s).pop()?.createdAt;
  const steps = r.status === "rejected" || r.status === "cancelled" || r.status === "info_requested"
    ? [...CLIENT_STEPS.filter((s) => reached(s) && s !== "refunded"), r.status] : CLIENT_STEPS;
  const messages = r.events.filter((e) => (e.role === "admin" || e.role === "system") && e.note && e.action !== "execution_failed");
  const canCancel = ["pending", "reviewing", "info_requested"].includes(r.status);
  const fmt = (d: string) => new Date(d).toLocaleString(lang === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  async function sendInfo(e: FormEvent) {
    e.preventDefault();
    const fd = new FormData();
    fd.set("note", note);
    for (const f of files) fd.append("files", f);
    if (await run(() => api.post(`/refunds/${id}/info`, fd), l("Informations envoyées.", "Information sent."))) {
      setNote("");
      setFiles([]);
      load();
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <Header title={`${l("Demande", "Request")} ${r.number}`} back="/mes-remboursements" />
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <StatusBadge status={r.status} />
          <div className="mt-2 flex justify-between text-sm">
            <span className="text-slate-600">{SERVICE_LABEL[r.service]} · {r.sourceRef}</span>
            <span className="font-extrabold text-ink">{formatMoney(r.approvedMinor ?? r.requestedMinor, r.currency, lang)}</span>
          </div>
          <p className="mt-1 text-sm text-slate-600">{pick(lang, REASON_LABEL[r.reason], r.reason)}</p>
          {r.status === "refunded" && r.method && (
            <p className="mt-1 text-sm font-semibold text-emerald-800">
              {r.method === "wallet" ? l("Crédité sur votre portefeuille NOHIVO", "Credited to your NOHIVO wallet") : `${l("Envoyé", "Sent")} · ${r.providerReference ?? ""}`}
            </p>
          )}
        </div>

        <ol className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          {steps.map((s) => {
            const on = reached(s);
            const now = r.status === s;
            const date = stepDate(s) ?? (s === "pending" ? r.createdAt : undefined);
            return (
              <li key={s} className="flex gap-3">
                <span className={`mt-1 h-3.5 w-3.5 shrink-0 rounded-full ${now ? "border-[3px] border-brand-700 bg-white" : on ? "bg-brand-700" : "border-2 border-slate-300 bg-white"}`} aria-hidden="true" />
                <span>
                  <span className={`block font-semibold ${on ? "text-ink" : "text-slate-500"}`}>{pick(lang, STATUS_LABEL[s])}</span>
                  {on && date && <span className="block text-xs text-slate-500">{fmt(date)}</span>}
                </span>
              </li>
            );
          })}
        </ol>

        {messages.length > 0 && (
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-extrabold tracking-wide text-brand-700">{l("MESSAGES DE NOHIVO", "MESSAGES FROM NOHIVO")}</p>
            {messages.map((m) => (
              <p key={m.id} className="text-sm text-ink"><span className="text-xs text-slate-500">{fmt(m.createdAt)} · </span>{m.note}</p>
            ))}
          </div>
        )}

        {canCancel && (
          <form onSubmit={sendInfo} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <label className="block">
              <span className="mb-1 block font-semibold text-ink">{l("Ajouter une précision", "Add details")}</span>
              <textarea className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
            </label>
            <FilePicker files={files} setFiles={setFiles} />
            <button type="submit" disabled={busy || (note.trim().length < 2 && files.length === 0)} className="btn-primary w-full">{l("Envoyer", "Send")}</button>
          </form>
        )}

        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}

        <details className="rounded-2xl border border-slate-200 bg-white p-4">
          <summary className="cursor-pointer font-semibold text-ink">{l("Historique", "History")}</summary>
          <ul className="mt-3 space-y-1.5 text-sm text-slate-600">
            {r.events.map((e) => (
              <li key={e.id}>{fmt(e.createdAt)} · {pick(lang, ACTION_LABEL[e.action], e.action)}{e.amountMinor ? ` · ${formatMoney(e.amountMinor, r.currency, lang)}` : ""}</li>
            ))}
          </ul>
        </details>

        {canCancel && (
          <button type="button" disabled={busy} onClick={() => run(() => api.post(`/refunds/${id}/cancel`)).then((ok) => ok && load())}
            className="btn-outline w-full text-red-700">{l("Annuler la demande", "Cancel the request")}</button>
        )}
      </div>
    </div>
  );
}
