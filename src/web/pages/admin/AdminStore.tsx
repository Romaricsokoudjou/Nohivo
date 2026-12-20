import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft, FileText, Settings } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate, formatDateTime } from "../../lib/jobs";
import {
  DOC_KINDS, DOC_LABELS, SELLER_TYPE_LABELS, STATUS_LABELS, loadStoreSectors, missingLabel, percent, useStoreAction,
  type DocKind, type ShopStatus, type StoreContract, type StoreDocument, type StoreEvent, type StoreShop,
} from "../../lib/store";
import { StatusChip } from "../store/StoreSeller";

type Group = "todo" | "waiting" | "active" | "suspended" | "refused" | "draft";
const GROUPS: [Group, string][] = [
  ["todo", "À traiter"], ["waiting", "En attente du vendeur"], ["active", "Boutiques activées"], ["suspended", "Suspendues"], ["refused", "Refusées"], ["draft", "Brouillons"],
];

interface Row {
  id: string; code: string; status: ShopStatus; tradeName: string | null; companyName: string | null; sellerType: string | null;
  city: string | null; countryName: string | null; commissionBp: number; submittedAt: string | null; responsible: string; documents: number;
}

/** NOHIVO ADMIN > NOHIVO STORE: sellers' files, shops and their commission. */
export function AdminStore() {
  const [params, setParams] = useSearchParams();
  const group = (params.get("vue") ?? "todo") as Group;
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const { user } = useAuth();
  useEffect(() => {
    setRows(null);
    const t = setTimeout(() => {
      api.get<{ shops: Row[]; counts: { status: ShopStatus; n: number }[] }>(`/admin/store/shops?status=${group}${q ? `&q=${encodeURIComponent(q)}` : ""}`)
        .then((d) => { setRows(d.shops); setCounts(Object.fromEntries(d.counts.map((c) => [c.status, c.n]))); })
        .catch(() => setRows([]));
    }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [group, q]);
  const groupCount = (g: Group) => {
    const map: Record<Group, ShopStatus[]> = {
      todo: ["submitted", "pending_review", "under_review", "contract_signed"], waiting: ["incomplete", "accepted", "contract_pending"],
      active: ["active"], suspended: ["suspended"], refused: ["refused"], draft: ["draft"],
    };
    return map[g].reduce((s, st) => s + (counts[st] ?? 0), 0);
  };
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle sub="Dossiers des vendeurs, contrats, activation des boutiques et commission de chaque boutique.">NOHIVO STORE · Vendeurs</PageTitle>
        {(user?.permissions.includes("store.finance") || user?.permissions.includes("store.sellers")) && (
          <Link to="/admin/store/parametres" className="btn-outline"><Settings className="h-4 w-4" aria-hidden="true" />Paramètres</Link>
        )}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {GROUPS.map(([g, label]) => (
          <button key={g} onClick={() => setParams({ vue: g })}
            className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${group === g ? "border-brand-800 bg-brand-800 text-gold-100" : "border-slate-200 bg-white text-slate-700"}`}>
            {label} <span className="opacity-70">{groupCount(g)}</span>
          </button>
        ))}
      </div>
      <input className="input mb-4 max-w-sm" placeholder="Rechercher un nom ou un numéro ST…" value={q} onChange={(e) => setQ(e.target.value)} />
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-8 text-center text-slate-600">Aucune boutique.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Boutique</th><th className="px-3 py-2">Responsable</th><th className="px-3 py-2">Statut</th><th className="px-3 py-2">Commission</th><th className="px-3 py-2">Envoyé</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-3 py-2">
                    <p className="font-semibold text-ink">{r.tradeName || r.companyName || "—"}</p>
                    <p className="text-xs text-slate-500">{r.code} · {[r.city, r.countryName].filter(Boolean).join(", ")} · {r.documents} doc.</p>
                  </td>
                  <td className="px-3 py-2">{r.responsible || "—"}</td>
                  <td className="px-3 py-2"><StatusChip status={r.status} /></td>
                  <td className="px-3 py-2 font-semibold">{percent(r.commissionBp)} %</td>
                  <td className="px-3 py-2">{r.submittedAt ? formatDate(r.submittedAt, "fr") : "—"}</td>
                  <td className="px-3 py-2 text-right"><Link to={`/admin/store/${r.id}`} className="font-semibold text-brand-700">Ouvrir</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

interface Detail {
  shop: StoreShop;
  owner: { memberId: string; email: string | null; phone: string | null; status: string } | null;
  documents: StoreDocument[];
  contracts: StoreContract[];
  events: StoreEvent[];
  commissionLog: { id: string; oldBp: number | null; newBp: number; reason: string; createdAt: string; actorName: string }[];
  missing: string[];
}

function Box({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card space-y-3 p-5">
      <div className="flex items-center justify-between gap-2"><h2 className="font-display text-lg font-bold text-ink">{title}</h2>{right}</div>
      {children}
    </section>
  );
}

export function AdminStoreDetail() {
  const { shopId } = useParams();
  const { user } = useAuth();
  const perms = user?.permissions ?? [];
  const canSellers = perms.includes("store.sellers");
  const canFinance = perms.includes("store.finance");
  const [d, setD] = useState<Detail | null>(null);
  const action = useStoreAction();
  const load = useCallback(() => api.get<Detail>(`/admin/store/shops/${shopId}`).then(setD), [shopId]);
  useEffect(() => { load(); }, [load]);
  const [note, setNote] = useState("");
  const [askDocs, setAskDocs] = useState<DocKind[]>([]);
  const [acceptPercent, setAcceptPercent] = useState("");
  const [newPercent, setNewPercent] = useState("");
  const [reason, setReason] = useState("");
  const [sectorNames, setSectorNames] = useState<Record<string, string>>({});
  useEffect(() => {
    loadStoreSectors().then((list) => setSectorNames(Object.fromEntries(list.map((x) => [x.code, x.nameFr])))).catch(() => null);
  }, []);
  if (!d) return <Spinner />;
  const s = d.shop;
  const decide = (act: string, extra: Record<string, unknown> = {}) =>
    action.run(() => api.post(`/admin/store/shops/${s.id}/decision`, { action: act, note: note.trim() || undefined, ...extra }).then(() => { setNote(""); setAskDocs([]); return load(); }), "Décision enregistrée.");
  const inReview = ["submitted", "pending_review", "under_review"].includes(s.status);
  const info: [string, ReactNode][] = [
    ["Type", s.sellerType ? SELLER_TYPE_LABELS[s.sellerType].fr : "—"],
    ["Catégories", (s.sectors ?? []).length ? s.sectors.map((c) => sectorNames[c] ?? c).join(", ") : "—"],
    ...((s.brands ?? []).length ? [["Marques", s.brands.map((b) => b.name).join(", ")] as [string, ReactNode]] : []),
    ...(s.restaurantName ? [["Restaurant", `${s.restaurantName}${s.restaurantProId ? " (déjà sur NOHIVO)" : " (ajouté par le fournisseur)"}`] as [string, ReactNode]] : []),
    ["Entreprise", s.companyName ?? "—"],
    ["RCCM", s.rccm ?? "—"],
    ["Identifiant fiscal", s.taxId ?? "—"],
    ["Adresse de la boutique", s.shopAddress ?? "—"],
    ["Responsable", `${s.firstName ?? ""} ${s.lastName ?? ""}`.trim() || "—"],
    ["Téléphone", s.phone ?? "—"],
    ["E-mail", s.email ?? "—"],
    ["Ville, pays", [s.city, s.countryName].filter(Boolean).join(", ") || "—"],
    ["Adresse du responsable", s.address ?? "—"],
    ["Compte NOHIVO", d.owner ? `${d.owner.memberId} · ${d.owner.email ?? d.owner.phone ?? ""}` : "—"],
    ["Paiement", s.payoutMethod === "bank" ? "Virement bancaire" : s.payoutMethod === "mobile_money" ? "Mobile Money" : "—"],
  ];
  const payoutKeys = Object.entries(s.payoutDetails ?? {});
  return (
    <div className="space-y-5">
      <Link to="/admin/store" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Vendeurs</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle sub={`${s.code} · créé le ${formatDate(s.createdAt, "fr")}`}>{s.tradeName || s.companyName || s.code}</PageTitle>
        <StatusChip status={s.status} />
      </div>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}

      {canSellers && (
        <Box title="Décision">
          {d.missing.length > 0 && inReview && <Alert kind="info">Manque encore : {d.missing.map((m) => missingLabel(m, "fr")).join(", ")}</Alert>}
          <Field label="Message au vendeur (obligatoire pour refuser, suspendre ou demander des pièces)">
            <textarea className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          </Field>
          {inReview && (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-ink">Pièces à demander</p>
              <div className="flex flex-wrap gap-2">
                {DOC_KINDS.map((k) => (
                  <label key={k} className="flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1 text-sm">
                    <input type="checkbox" checked={askDocs.includes(k)} onChange={(e) => setAskDocs((p) => e.target.checked ? [...p, k] : p.filter((x) => x !== k))} />
                    {DOC_LABELS[k].fr}
                  </label>
                ))}
              </div>
            </div>
          )}
          {inReview && canFinance && (
            <Field label={`Commission de cette boutique à l'acceptation (%, actuellement ${percent(s.commissionBp)} %)`}>
              <input className="input max-w-40" inputMode="decimal" value={acceptPercent} onChange={(e) => setAcceptPercent(e.target.value)} placeholder={percent(s.commissionBp)} />
            </Field>
          )}
          <div className="flex flex-wrap gap-2">
            {(s.status === "submitted" || s.status === "pending_review") && <button className="btn-outline" disabled={action.busy} onClick={() => decide("start_review")}>Commencer la vérification</button>}
            {inReview && <button className="btn-outline" disabled={action.busy} onClick={() => decide("request_documents", { documents: askDocs })}>Demander des pièces</button>}
            {inReview && (
              <button className="btn-primary" disabled={action.busy} onClick={() => {
                const p = acceptPercent.trim() ? Number(acceptPercent.replace(",", ".")) : undefined;
                decide("accept", p !== undefined && Number.isFinite(p) ? { commissionPercent: p } : {});
              }}>Accepter le dossier</button>
            )}
            {["accepted", "active", "contract_signed"].includes(s.status) && (
              <button className="btn-primary" disabled={action.busy}
                onClick={() => action.run(() => api.post(`/admin/store/shops/${s.id}/contract`).then(load), "Contrat envoyé.")}>
                {s.status === "accepted" ? "Envoyer le contrat" : "Envoyer un nouveau contrat (avenant)"}
              </button>
            )}
            {s.status === "contract_signed" && <button className="btn-gold" disabled={action.busy} onClick={() => decide("activate")}>Activer la boutique</button>}
            {["active", "contract_signed", "contract_pending", "accepted"].includes(s.status) && <button className="btn-outline text-red-700" disabled={action.busy} onClick={() => decide("suspend")}>Suspendre</button>}
            {s.status === "suspended" && <button className="btn-primary" disabled={action.busy} onClick={() => decide("reactivate")}>Réactiver</button>}
            {[...["submitted", "pending_review", "under_review", "incomplete", "accepted", "contract_pending"]].includes(s.status) && (
              <button className="btn-outline text-red-700" disabled={action.busy} onClick={() => decide("refuse")}>Refuser</button>
            )}
          </div>
        </Box>
      )}

      <Box title="Commission de la boutique" right={<span className="font-display text-2xl font-bold text-ink">{percent(s.commissionBp)} %</span>}>
        <p className="text-sm text-slate-600">Vendeur : {percent(10000 - s.commissionBp)} % du prix de vente. Les frais de livraison sont à part.</p>
        {(() => {
          const signed = d.contracts.find((c) => c.status === "signed");
          return signed && signed.commissionBp !== s.commissionBp
            ? <Alert kind="info">Le dernier contrat signé indique {percent(signed.commissionBp)} %. Envoyez un nouveau contrat (avenant) avec le taux actuel.</Alert>
            : null;
        })()}
        {canFinance && (
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
            <Field label="Nouveau taux (%)"><input className="input" inputMode="decimal" value={newPercent} onChange={(e) => setNewPercent(e.target.value)} /></Field>
            <Field label="Raison (journalisée)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>
            <button className="btn-primary" disabled={action.busy || !newPercent.trim() || reason.trim().length < 3}
              onClick={() => action.run(() => api.put(`/admin/store/shops/${s.id}/commission`, { percent: Number(newPercent.replace(",", ".")), reason: reason.trim() })
                .then(() => { setNewPercent(""); setReason(""); return load(); }), "Commission mise à jour.")}>
              Appliquer
            </button>
          </div>
        )}
        {d.commissionLog.length > 0 && (
          <ul className="divide-y divide-slate-100 text-sm">
            {d.commissionLog.map((c) => (
              <li key={c.id} className="flex flex-wrap gap-2 py-2">
                <span className="text-xs text-slate-500">{formatDateTime(c.createdAt, "fr")}</span>
                <span className="font-semibold">{c.oldBp == null ? "" : `${percent(c.oldBp)} % → `}{percent(c.newBp)} %</span>
                <span className="text-slate-600">{c.reason}</span>
                {c.actorName && <span className="text-xs text-slate-500">· {c.actorName}</span>}
              </li>
            ))}
          </ul>
        )}
      </Box>

      <Box title="Dossier">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {info.map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-semibold text-ink">{v}</dd></div>)}
        </dl>
        {payoutKeys.length > 0 && (
          <div className="rounded-xl bg-ivory p-3 text-sm">
            {payoutKeys.map(([k, v]) => <p key={k}><span className="text-slate-500">{k} :</span> <span className="font-semibold">{v}</span></p>)}
          </div>
        )}
        {s.description && <p className="whitespace-pre-wrap text-sm text-slate-700">{s.description}</p>}
      </Box>

      <Box title={`Documents (${d.documents.length})`}>
        {d.documents.length === 0 ? <p className="text-sm text-slate-500">Aucun document.</p> : (
          <ul className="divide-y divide-slate-100">
            {d.documents.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block text-xs text-slate-500">{DOC_LABELS[doc.kind].fr}</span>
                  {canSellers ? (
                    <a href={`/api/v1/admin/store/documents/${doc.id}/file`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand-700">
                      <FileText className="h-4 w-4" aria-hidden="true" />{doc.fileName}
                    </a>
                  ) : <span className="font-semibold">{doc.fileName}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <span className={`text-xs font-semibold ${doc.status === "approved" ? "text-emerald-700" : doc.status === "rejected" ? "text-red-700" : "text-slate-500"}`}>
                    {doc.status === "approved" ? "Validé" : doc.status === "rejected" ? "Refusé" : "À vérifier"}
                  </span>
                  {canSellers && doc.status !== "approved" && (
                    <button className="btn-outline px-2 py-1 text-xs" onClick={() => action.run(() => api.post(`/admin/store/documents/${doc.id}/review`, { status: "approved" }).then(load))}>Valider</button>
                  )}
                  {canSellers && doc.status !== "rejected" && (
                    <button className="btn-outline px-2 py-1 text-xs text-red-700" onClick={() => action.run(() => api.post(`/admin/store/documents/${doc.id}/review`, { status: "rejected", note: note.trim() || undefined }).then(load))}>Refuser</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Box>

      {d.contracts.length > 0 && (
        <Box title="Contrats">
          {d.contracts.map((c) => (
            <details key={c.id} className="rounded-xl border border-slate-200 p-3">
              <summary className="cursor-pointer text-sm font-semibold text-ink">
                v{c.version} · {percent(c.commissionBp)} % · envoyé le {formatDate(c.sentAt, "fr")} ·{" "}
                {c.status === "signed" ? `signé le ${formatDateTime(c.signedAt!, "fr")} par ${c.signerName}` : c.status === "sent" ? "en attente de signature" : "annulé"}
              </summary>
              <pre className="mt-3 max-h-96 overflow-y-auto whitespace-pre-wrap font-sans text-sm text-slate-700">{c.body}</pre>
              <p className="mt-2 break-all text-xs text-slate-400">SHA-256 {c.sha256}</p>
            </details>
          ))}
        </Box>
      )}

      <Box title="Historique">
        <ol className="space-y-2 text-sm">
          {d.events.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-2">
              <span className="text-xs text-slate-500">{formatDateTime(e.createdAt, "fr")}</span>
              <span className="font-semibold text-ink">{e.fromStatus ? `${STATUS_LABELS[e.fromStatus].fr} → ` : ""}{STATUS_LABELS[e.toStatus].fr}</span>
              {e.note && <span className="text-slate-600">{e.note}</span>}
              {e.actorName && <span className="text-xs text-slate-500">· {e.actorName}</span>}
            </li>
          ))}
        </ol>
      </Box>
    </div>
  );
}

interface Settings {
  defaultCommissionBp: number;
  contractVersions: { id: string; version: number; title: string; body: string; active: boolean; createdAt: string }[];
  defaultContract: { title: string; body: string };
}

export function AdminStoreSettings() {
  const { user } = useAuth();
  const perms = user?.permissions ?? [];
  const [s, setS] = useState<Settings | null>(null);
  const action = useStoreAction();
  const [pct, setPct] = useState("");
  const [reason, setReason] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const load = useCallback(() => api.get<Settings>("/admin/store/settings").then((r) => {
    setS(r);
    const active = r.contractVersions.find((v) => v.active);
    setTitle(active?.title ?? r.defaultContract.title);
    setBody(active?.body ?? r.defaultContract.body);
  }), []);
  useEffect(() => { load(); }, [load]);
  if (!s) return <Spinner />;
  return (
    <div className="space-y-5">
      <Link to="/admin/store" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Vendeurs</Link>
      <PageTitle>NOHIVO STORE · Paramètres</PageTitle>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <Box title="Commission des nouvelles boutiques" right={<span className="font-display text-2xl font-bold">{percent(s.defaultCommissionBp)} %</span>}>
        <p className="text-sm text-slate-600">Taux donné à chaque nouvelle boutique à l'ouverture de son dossier. Les boutiques existantes gardent leur taux.</p>
        {perms.includes("store.finance") && (
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
            <Field label="Nouveau taux (%)"><input className="input" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} /></Field>
            <Field label="Raison (journalisée)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>
            <button className="btn-primary" disabled={action.busy || !pct.trim() || reason.trim().length < 3}
              onClick={() => action.run(() => api.put("/admin/store/settings/commission", { percent: Number(pct.replace(",", ".")), reason: reason.trim() })
                .then(() => { setPct(""); setReason(""); return load(); }), "Taux par défaut mis à jour.")}>
              Appliquer
            </button>
          </div>
        )}
      </Box>
      <Box title="Modèle du contrat commercial">
        <Alert kind="info">À faire relire par un juriste avant la première signature réelle. Champs remplis automatiquement : {"{{seller_company}}, {{seller_trade_name}}, {{seller_rccm}}, {{commission_percent}}, {{seller_percent}}, {{shop_code}}…"}</Alert>
        {s.contractVersions.length > 0 && (
          <p className="text-sm text-slate-600">Versions : {s.contractVersions.map((v) => `v${v.version}${v.active ? " (active)" : ""}`).join(", ")}</p>
        )}
        {perms.includes("store.sellers") ? (
          <>
            <Field label="Titre"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} /></Field>
            <Field label="Texte"><textarea className="input min-h-[28rem] font-mono text-xs" value={body} onChange={(e) => setBody(e.target.value)} /></Field>
            <button className="btn-primary" disabled={action.busy}
              onClick={() => action.run(() => api.post("/admin/store/settings/contract", { title, body }).then(load), "Nouvelle version enregistrée. Elle servira pour les prochains contrats envoyés.")}>
              Enregistrer une nouvelle version
            </button>
          </>
        ) : <pre className="max-h-96 overflow-y-auto whitespace-pre-wrap font-sans text-sm">{body}</pre>}
      </Box>
    </div>
  );
}
