import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Eye, FileUp, Mail, Plus, Send } from "lucide-react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate, formatDateTime } from "../../lib/jobs";
import { useCities, useCountries } from "../../lib/ref";
import { ESTABLISHMENT_STATUS, LODGING_TYPES, POLICIES, STAY_STATES, tx, usePlaceAction } from "../../lib/place";
import { CalendarManager, ConditionsForm, PhotosManager, UnitsManager, useManaged } from "../../components/place/ManageEstablishment";
import { EstablishmentView } from "../place/Place";
import type { PlacePage } from "../../lib/place";
import { PanelChevron, PanelRow, ProPanel } from "./ProPanel";

/** NOHIVO ADMIN > NOHIVO PLACE: establishments, owners, checks, bookings, stays and finances. */

function Chip({ tone, children }: { tone: string; children: ReactNode }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${tone}`}>{children}</span>;
}

function Tabs({ items, value, onChange }: { items: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      {items.map(([k, label]) => (
        <button key={k} type="button" onClick={() => onChange(k)}
          className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${value === k ? "border-brand-800 bg-brand-800 text-gold-100" : "border-slate-200 bg-white text-slate-700"}`}>{label}</button>
      ))}
    </div>
  );
}

export function PlaceAdminNav() {
  const links: [string, string][] = [["/admin/place", "Établissements"], ["/admin/place/reservations", "Réservations et séjours"], ["/admin/place/finances", "Finances et statistiques"]];
  return (
    <div className="mb-4 flex flex-wrap gap-2 text-sm">
      {links.map(([to, label]) => <Link key={to} to={to} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold hover:border-brand-700">{label}</Link>)}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Establishments                                                      */
/* ------------------------------------------------------------------ */

interface Row { id: string; code: string; name: string; type: string; status: string; needsReview: boolean; country: string; city: string; ownerName: string;
  ownerMemberId: string | null; ownerEmail: string; pendingPhotos: number; units: number; bookings: number; createdAt: string }

export function AdminPlace() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get("vue") ?? "all";
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = () => setTick((n) => n + 1);
  useEffect(() => { setRows(null); setOpenId(null); }, [status, q]);
  useEffect(() => {
    const t = setTimeout(() => api.get<{ establishments: Row[] }>(`/admin/place/establishments?status=${status}${q ? `&q=${encodeURIComponent(q)}` : ""}`)
      .then((r) => setRows(r.establishments)).catch(() => setRows([])), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [status, q, tick]);
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle sub="Hôtels, résidences et logements : comptes propriétaires créés gratuitement par NOHIVO, vérification, photos et commission (15 % par défaut).">NOHIVO PLACE</PageTitle>
        {user?.permissions.includes("place.manage") && <button type="button" className="btn-primary" onClick={() => setCreating(!creating)}><Plus className="h-4 w-4" aria-hidden="true" />Ajouter un établissement</button>}
      </div>
      <PlaceAdminNav />
      {creating && <CreateEstablishment onDone={() => setCreating(false)} />}
      <Tabs value={status} onChange={(v) => setParams({ vue: v })} items={[["all", "Tous"], ["review", "À revoir"], ["pending", "En attente"], ["verified", "Vérifiés"], ["suspended", "Suspendus"], ["refused", "Refusés"]]} />
      <input className="input mb-4 max-w-sm" placeholder="Nom, code PL ou e-mail du propriétaire…" value={q} onChange={(e) => setQ(e.target.value)} />
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-8 text-center text-slate-600">Aucun établissement.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">Établissement</th><th className="p-3">Propriétaire</th><th className="p-3">Ville</th><th className="p-3">Statut</th><th className="p-3">Logements</th><th className="p-3">Réservations</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.id}>
                <tr className="cursor-pointer hover:bg-brand-50 border-t border-slate-100" aria-expanded={openId === r.id} onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                    <td className="p-3"><span className="font-semibold text-brand-700">{r.name}</span><div className="text-xs text-slate-500">{r.code} · {tx("fr", LODGING_TYPES[r.type] ?? LODGING_TYPES.other)}</div></td>
                    <td className="p-3">{r.ownerName}<div className="text-xs text-slate-500">{r.ownerMemberId} · {r.ownerEmail}</div></td>
                    <td className="p-3">{r.city} ({r.country})</td>
                    <td className="p-3 space-y-1"><Chip tone={ESTABLISHMENT_STATUS[r.status]?.tone ?? ""}>{tx("fr", ESTABLISHMENT_STATUS[r.status]?.t ?? { fr: r.status, en: r.status })}</Chip>
                      {(r.needsReview || r.pendingPhotos > 0) && <div className="text-xs font-semibold text-amber-700">{r.pendingPhotos ? `${r.pendingPhotos} photo(s) à valider` : "Changements à revoir"}</div>}</td>
                    <td className="p-3">{r.units}</td>
                    <td className="p-3">{r.bookings}</td>
                    <td className="px-4 py-2 text-right"><PanelChevron open={openId === r.id} /></td>
                  </tr>
                {openId === r.id && (
                  <PanelRow colSpan={7}>
                    <ProPanel kind="place" id={r.id} pending={r.status === "pending"} detailTo={`/admin/place/${r.id}`} onChanged={reload}
                        onApprove={() => api.post(`/admin/place/establishments/${r.id}/status`, { status: "verified" })}
                        onReject={(note) => api.post(`/admin/place/establishments/${r.id}/status`, { status: "refused", note })} />
                  </PanelRow>
                )}
              </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function CreateEstablishment({ onDone }: { onDone: () => void }) {
  const navigate = useNavigate();
  const countries = useCountries();
  const [o, setO] = useState({ email: "", firstName: "", lastName: "", phone: "", language: "fr" });
  const [e, setE] = useState({ tradeName: "", type: "hotel", stars: "", countryCode: "CM", cityId: "", district: "", address: "", lat: "", lng: "", phone: "", email: "", cancellationPolicy: "moderate" });
  const cities = useCities(e.countryCode);
  const { msg, busy, run } = usePlaceAction();
  const save = () => run(async () => {
    const r = await api.post<{ id: string; ownerCreated: boolean; accessSent: boolean }>("/admin/place/establishments", {
      owner: { ...o, phone: o.phone || undefined },
      establishment: { tradeName: e.tradeName, type: e.type, stars: e.stars ? Number(e.stars) : null, countryCode: e.countryCode, cityId: e.cityId, district: e.district || null,
        address: e.address, lat: e.lat ? Number(e.lat) : null, lng: e.lng ? Number(e.lng) : null, phone: e.phone, email: e.email || null, cancellationPolicy: e.cancellationPolicy },
    });
    onDone();
    navigate(`/admin/place/${r.id}?cree=${r.ownerCreated ? (r.accessSent ? "acces" : "compte") : "existant"}`);
  });
  const so = (k: keyof typeof o) => (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setO({ ...o, [k]: ev.target.value });
  const se = (k: keyof typeof e) => (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setE({ ...e, [k]: ev.target.value, ...(k === "countryCode" ? { cityId: "" } : {}) });
  return (
    <div className="card mb-6 space-y-4 p-4">
      <div>
        <h2 className="mb-2 font-display text-lg font-extrabold">Propriétaire ou gestionnaire</h2>
        <p className="mb-2 text-sm text-slate-600">S'il a déjà un compte NOHIVO avec cet e-mail, l'établissement y est rattaché. Sinon un compte professionnel gratuit est créé et il reçoit un e-mail pour choisir son mot de passe.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className="input" placeholder="E-mail" type="email" value={o.email} onChange={so("email")} />
          <input className="input" placeholder="Téléphone" value={o.phone} onChange={so("phone")} />
          <input className="input" placeholder="Prénom" value={o.firstName} onChange={so("firstName")} />
          <input className="input" placeholder="Nom" value={o.lastName} onChange={so("lastName")} />
          <select className="input" value={o.language} onChange={so("language")}><option value="fr">Français</option><option value="en">English</option></select>
        </div>
      </div>
      <div>
        <h2 className="mb-2 font-display text-lg font-extrabold">Établissement</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className="input" placeholder="Nom commercial" value={e.tradeName} onChange={se("tradeName")} />
          <select className="input" value={e.type} onChange={se("type")}>{Object.entries(LODGING_TYPES).map(([k, t]) => <option key={k} value={k}>{t.fr}</option>)}</select>
          <select className="input" value={e.countryCode} onChange={se("countryCode")}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select>
          <select className="input" value={e.cityId} onChange={se("cityId")}><option value="">Ville…</option>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <input className="input" placeholder="Quartier" value={e.district} onChange={se("district")} />
          <input className="input" placeholder="Adresse complète" value={e.address} onChange={se("address")} />
          <input className="input" placeholder="Latitude (ex. 4.0511)" inputMode="decimal" value={e.lat} onChange={se("lat")} />
          <input className="input" placeholder="Longitude (ex. 9.7008)" inputMode="decimal" value={e.lng} onChange={se("lng")} />
          <input className="input" placeholder="Téléphone de l'établissement" value={e.phone} onChange={se("phone")} />
          <input className="input" placeholder="E-mail de l'établissement (facultatif)" value={e.email} onChange={se("email")} />
          <select className="input" value={e.stars} onChange={se("stars")}><option value="">Étoiles : aucune</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{"★".repeat(n)}</option>)}</select>
          <select className="input" value={e.cancellationPolicy} onChange={se("cancellationPolicy")}>{Object.entries(POLICIES).map(([k, p]) => <option key={k} value={k}>Annulation {p.t.fr.toLowerCase()}</option>)}</select>
        </div>
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="flex gap-2">
        <button type="button" className="btn-outline" onClick={onDone}>Fermer</button>
        <button type="button" className="btn-primary" disabled={busy || !o.email || !o.firstName || !o.lastName || !e.tradeName || !e.cityId || !e.address || !e.phone} onClick={save}>Créer</button>
      </div>
    </div>
  );
}

interface AdminDetail {
  establishment: Record<string, string | number | boolean | null | string[]> & { id: string; name: string; code: string; status: string; statusNote: string | null;
    needsReview: boolean; currency: string; commissionBp: number; ownerFirstName: string; ownerLastName: string; ownerEmail: string; ownerPhone: string | null;
    ownerMemberId: string | null; ownerLastLogin: string | null; tradeName?: string; type: string; stars: number | null; country: string; cityId: string;
    district: string | null; address: string; lat: number | null; lng: number | null; createdAt: string; verifiedAt: string | null };
  documents: { id: string; kind: string; fileName: string | null; status: string; note: string | null; createdAt: string }[];
  stats: { bookings: number; keptMinor: number; commissionMinor: number; paidOwnerMinor: number; heldOwnerMinor: number };
}

const DOC_KINDS: Record<string, string> = { identity: "Pièce d'identité", ownership: "Titre de propriété", authorization: "Autorisation de gestion", business: "Registre de commerce",
  safety: "Sécurité", contract: "Contrat de partenariat", other: "Autre" };

export function AdminPlaceDetail() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const can = (p: string) => !!user?.permissions.includes(p);
  const [detail, setDetail] = useState<AdminDetail | null>(null);
  const managed = useManaged(id);
  const [tab, setTab] = useState("dossier");
  const [preview, setPreview] = useState<PlacePage | null>(null);
  const { msg, busy, run } = usePlaceAction();
  const load = () => api.get<AdminDetail>(`/admin/place/establishments/${id}`).then(setDetail);
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (tab === "apercu") api.get<PlacePage>(`/me/place/manage/${id}/preview`).then(setPreview); }, [tab, id, managed.data]);
  if (!detail || !managed.data) return <Spinner />;
  const e = detail.establishment;
  const reloadAll = () => { load(); managed.reload(); };
  const setStatus = (status: string) => {
    const note = status === "refused" || status === "suspended" ? prompt("Raison (envoyée au propriétaire)") : null;
    if ((status === "refused" || status === "suspended") && !note) return;
    run(async () => { await api.post(`/admin/place/establishments/${id}/status`, { status, note: note ?? undefined }); reloadAll(); }, "Statut changé et propriétaire prévenu.");
  };
  const approve = (photoId: string, status: "approved" | "rejected") => run(async () => { await api.post(`/admin/place/establishments/${id}/photos/${photoId}`, { status }); managed.reload(); load(); });
  return (
    <>
      <Link to="/admin/place" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />NOHIVO PLACE</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle sub={`${e.code} · ${tx("fr", LODGING_TYPES[e.type] ?? LODGING_TYPES.other)} · commission ${(e.commissionBp / 100).toLocaleString("fr-FR")} %`}>{e.name}</PageTitle>
        <Chip tone={ESTABLISHMENT_STATUS[e.status]?.tone ?? ""}>{tx("fr", ESTABLISHMENT_STATUS[e.status]?.t ?? { fr: e.status, en: e.status })}</Chip>
      </div>
      {params.get("cree") === "acces" && <Alert kind="success">Établissement créé. Le propriétaire a reçu son identifiant et un code pour choisir son mot de passe.</Alert>}
      {params.get("cree") === "compte" && <Alert kind="info">Établissement et compte créés. L'e-mail n'est pas parti : utilisez « Renvoyer les accès ».</Alert>}
      {params.get("cree") === "existant" && <Alert kind="info">Établissement rattaché au compte NOHIVO existant de cet e-mail.</Alert>}
      {msg && <div className="my-3"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {e.statusNote && <p className="my-2 text-sm text-slate-600">Note : {e.statusNote}</p>}
      {can("place.manage") && (
        <div className="my-4 flex flex-wrap gap-2">
          {e.status !== "verified" && <button className="btn-primary" disabled={busy} onClick={() => setStatus("verified")}>Vérifier et publier</button>}
          {e.status === "verified" && <button className="btn-danger" disabled={busy} onClick={() => setStatus("suspended")}>Suspendre</button>}
          {e.status === "suspended" && <button className="btn-outline" disabled={busy} onClick={() => setStatus("verified")}>Réactiver</button>}
          {e.status === "pending" && <button className="btn-outline" disabled={busy} onClick={() => setStatus("refused")}>Refuser</button>}
          {e.needsReview && <button className="btn-outline" disabled={busy} onClick={() => run(async () => { await api.post(`/admin/place/establishments/${id}/reviewed`, {}); reloadAll(); }, "Changements vus.")}>Changements vus</button>}
          {managed.data.photos.some((p) => p.status === "pending") && <button className="btn-outline" disabled={busy} onClick={() => run(async () => { await api.post(`/admin/place/establishments/${id}/photos-approve-all`, {}); reloadAll(); })}>Valider toutes les photos</button>}
        </div>
      )}
      <Tabs value={tab} onChange={setTab} items={[["dossier", "Dossier"], ["logements", "Logements"], ["photos", "Photos"], ["calendrier", "Calendrier"], ["conditions", "Textes et conditions"], ["apercu", "Aperçu public"]]} />
      {tab === "dossier" && <Dossier detail={detail} reload={reloadAll} can={can} />}
      {tab === "logements" && <UnitsManager data={managed.data} reload={managed.reload} />}
      {tab === "photos" && <PhotosManager data={managed.data} reload={managed.reload} onApprove={can("place.manage") ? approve : undefined} />}
      {tab === "calendrier" && <CalendarManager data={managed.data} reload={managed.reload} />}
      {tab === "conditions" && <ConditionsForm data={managed.data} reload={managed.reload} />}
      {tab === "apercu" && (preview ? <div className="card overflow-hidden"><EstablishmentView page={preview} preview /></div> : <Spinner />)}
    </>
  );
}

function Dossier({ detail, reload, can }: { detail: AdminDetail; reload: () => void; can: (p: string) => boolean }) {
  const e = detail.establishment;
  const countries = useCountries();
  const [f, setF] = useState({ tradeName: e.name, type: e.type, stars: e.stars ? String(e.stars) : "", countryCode: e.country, cityId: e.cityId, district: e.district ?? "",
    address: e.address, lat: e.lat != null ? String(e.lat) : "", lng: e.lng != null ? String(e.lng) : "", commission: String(e.commissionBp / 100) });
  const cities = useCities(f.countryCode);
  const [docKind, setDocKind] = useState("identity");
  const [notice, setNotice] = useState({ title: "", body: "" });
  const { msg, busy, run } = usePlaceAction();
  const set = (k: keyof typeof f) => (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: ev.target.value, ...(k === "countryCode" ? { cityId: "" } : {}) });
  const save = () => run(async () => {
    await api.patch(`/admin/place/establishments/${e.id}`, { tradeName: f.tradeName, type: f.type, stars: f.stars ? Number(f.stars) : null, countryCode: f.countryCode, cityId: f.cityId,
      district: f.district || null, address: f.address, lat: f.lat ? Number(f.lat) : null, lng: f.lng ? Number(f.lng) : null, commissionBp: Math.round(Number(f.commission) * 100) });
    reload();
  }, "Enregistré.");
  const upload = (file: File | undefined) => file && run(async () => {
    const fd = new FormData(); fd.set("kind", docKind); fd.set("file", file);
    await api.post(`/admin/place/establishments/${e.id}/documents`, fd); reload();
  }, "Document ajouté.");
  const s = detail.stats;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="card space-y-3 p-4">
        <h2 className="font-display text-lg font-extrabold">Propriétaire</h2>
        <p className="text-sm">{e.ownerFirstName} {e.ownerLastName} · {e.ownerMemberId}<br />{e.ownerEmail}{e.ownerPhone ? ` · ${e.ownerPhone}` : ""}</p>
        <p className="text-xs text-slate-500">Dernière connexion : {e.ownerLastLogin ? formatDateTime(e.ownerLastLogin, "fr") : "jamais"} · Créé le {formatDate(e.createdAt, "fr")}</p>
        {can("place.manage") && <button className="btn-outline" disabled={busy} onClick={() => run(async () => { await api.post(`/admin/place/establishments/${e.id}/send-access`, {}); }, "Accès renvoyés par e-mail.")}>
          <Mail className="h-4 w-4" aria-hidden="true" />Renvoyer les accès</button>}
        <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-sm">
          <div>Réservations<br /><b>{s.bookings}</b></div>
          <div>Montant gardé<br /><b>{formatMoney(s.keptMinor, String(e.currency), "fr")}</b></div>
          <div>Commission NOHIVO<br /><b>{formatMoney(s.commissionMinor, String(e.currency), "fr")}</b></div>
          <div>Versé au propriétaire<br /><b>{formatMoney(s.paidOwnerMinor, String(e.currency), "fr")}</b></div>
          <div>En attente<br /><b>{formatMoney(s.heldOwnerMinor, String(e.currency), "fr")}</b></div>
        </div>
      </div>
      <div className="card space-y-3 p-4">
        <h2 className="font-display text-lg font-extrabold">Justificatifs</h2>
        <p className="text-sm text-slate-600">Identité du propriétaire, titre de propriété ou autorisation de gestion, contrat. Visibles par NOHIVO seulement.</p>
        {can("place.manage") && (
          <div className="flex flex-wrap items-center gap-2">
            <select className="input max-w-[14rem]" value={docKind} onChange={(ev) => setDocKind(ev.target.value)}>{Object.entries(DOC_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <label className="btn-outline cursor-pointer"><FileUp className="h-4 w-4" aria-hidden="true" />Ajouter<input type="file" hidden accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(ev) => { upload(ev.target.files?.[0]); ev.target.value = ""; }} /></label>
          </div>
        )}
        <ul className="space-y-2 text-sm">
          {detail.documents.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
              <span><b>{DOC_KINDS[d.kind] ?? d.kind}</b> · {d.fileName} <span className={d.status === "approved" ? "text-emerald-700" : d.status === "rejected" ? "text-red-700" : "text-amber-700"}>
                ({d.status === "approved" ? "validé" : d.status === "rejected" ? "refusé" : "à vérifier"})</span></span>
              <span className="flex gap-2">
                <a className="text-brand-700 underline" href={`/api/v1/admin/place/establishments/${e.id}/documents/${d.id}/file`} target="_blank" rel="noreferrer"><Eye className="inline h-4 w-4" aria-hidden="true" /> Voir</a>
                {can("place.manage") && d.status !== "approved" && <button className="text-emerald-700" onClick={() => run(async () => { await api.post(`/admin/place/establishments/${e.id}/documents/${d.id}`, { status: "approved" }); reload(); })}>Valider</button>}
                {can("place.manage") && d.status !== "rejected" && <button className="text-red-700" onClick={() => { const note = prompt("Raison"); if (note) run(async () => { await api.post(`/admin/place/establishments/${e.id}/documents/${d.id}`, { status: "rejected", note }); reload(); }); }}>Refuser</button>}
              </span>
            </li>
          ))}
          {!detail.documents.length && <li className="text-slate-500">Aucun document.</li>}
        </ul>
      </div>
      {can("place.manage") && (
        <div className="card space-y-3 p-4">
          <h2 className="font-display text-lg font-extrabold">Identité et emplacement</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm font-semibold">Nom commercial<input className="input mt-1" value={f.tradeName} onChange={set("tradeName")} /></label>
            <label className="text-sm font-semibold">Type<select className="input mt-1" value={f.type} onChange={set("type")}>{Object.entries(LODGING_TYPES).map(([k, t]) => <option key={k} value={k}>{t.fr}</option>)}</select></label>
            <label className="text-sm font-semibold">Pays<select className="input mt-1" value={f.countryCode} onChange={set("countryCode")}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
            <label className="text-sm font-semibold">Ville<select className="input mt-1" value={f.cityId} onChange={set("cityId")}><option value="">…</option>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label className="text-sm font-semibold">Quartier<input className="input mt-1" value={f.district} onChange={set("district")} /></label>
            <label className="text-sm font-semibold">Adresse<input className="input mt-1" value={f.address} onChange={set("address")} /></label>
            <label className="text-sm font-semibold">Latitude<input className="input mt-1" value={f.lat} onChange={set("lat")} /></label>
            <label className="text-sm font-semibold">Longitude<input className="input mt-1" value={f.lng} onChange={set("lng")} /></label>
            <label className="text-sm font-semibold">Étoiles<select className="input mt-1" value={f.stars} onChange={set("stars")}><option value="">Aucune</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
            <label className="text-sm font-semibold">Commission NOHIVO (%)<input className="input mt-1" inputMode="decimal" value={f.commission} onChange={set("commission")} /></label>
          </div>
          <p className="text-xs text-slate-500">La commission est figée sur chaque réservation au moment du paiement : la changer ne touche pas les réservations déjà payées.</p>
          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
          <button className="btn-primary" disabled={busy || !f.cityId} onClick={save}>Enregistrer</button>
        </div>
      )}
      {can("place.manage") && (
        <div className="card space-y-3 p-4">
          <h2 className="font-display text-lg font-extrabold">Message au propriétaire</h2>
          <input className="input" placeholder="Titre" value={notice.title} onChange={(ev) => setNotice({ ...notice, title: ev.target.value })} />
          <textarea className="input min-h-24" placeholder="Message" value={notice.body} onChange={(ev) => setNotice({ ...notice, body: ev.target.value })} />
          <button className="btn-outline" disabled={busy || notice.title.length < 2 || notice.body.length < 2}
            onClick={() => run(async () => { await api.post(`/admin/place/establishments/${e.id}/notify`, notice); setNotice({ title: "", body: "" }); }, "Message envoyé.")}>
            <Send className="h-4 w-4" aria-hidden="true" />Envoyer</button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Bookings and stays                                                  */
/* ------------------------------------------------------------------ */

interface BookingRow { id: string; reference: string; status: string; state: string; progress: number; payoutState: string; checkin: string; checkout: string; nights: number;
  guests: number; guestName: string; unitName: string; totalMinor: number; refundedMinor: number; commissionMinor: number; ownerMinor: number; currency: string;
  establishmentId: string; establishmentName: string; city: string; clientName: string; clientMemberId: string | null }

const PAYOUT: Record<string, string> = { held: "En attente", released: "Versé", refunded: "Remboursé" };

export function AdminPlaceBookings() {
  const [params, setParams] = useSearchParams();
  const status = params.get("vue") ?? "all";
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<BookingRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = () => api.get<{ bookings: BookingRow[] }>(`/admin/place/bookings?status=${status}${q ? `&q=${encodeURIComponent(q)}` : ""}`).then((r) => setRows(r.bookings)).catch(() => setRows([]));
  useEffect(() => { setRows(null); const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t); }, [status, q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageTitle sub="Toutes les réservations NOHIVO PLACE, séjours en cours, remboursements et versements aux propriétaires.">NOHIVO PLACE · Réservations</PageTitle>
      <PlaceAdminNav />
      <Tabs value={status} onChange={(v) => setParams({ vue: v })} items={[["all", "Toutes"], ["upcoming", "À venir"], ["in_stay", "Séjours en cours"], ["finished", "Terminées"], ["cancelled", "Annulées"], ["held", "Part du propriétaire en attente"]]} />
      <input className="input mb-4 max-w-sm" placeholder="Référence NP-…, nom du client ou e-mail" value={q} onChange={(e) => setQ(e.target.value)} />
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-8 text-center text-slate-600">Aucune réservation.</p> : (
        <div className="space-y-2">
          {rows.map((b) => (
            <div key={b.id} className="card p-3">
              <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpen(open === b.id ? null : b.id)}>
                <span><b>{b.reference}</b> · {b.establishmentName} ({b.city}) · {b.unitName}<br /><span className="text-sm text-slate-600">{b.clientName} {b.clientMemberId} · {b.checkin} → {b.checkout} · {b.nights} nuit(s)</span></span>
                <span className="flex flex-wrap items-center gap-2">
                  <Chip tone={STAY_STATES[b.state]?.tone ?? ""}>{tx("fr", STAY_STATES[b.state]?.t ?? { fr: b.state, en: b.state })}</Chip>
                  <b>{formatMoney(b.totalMinor - b.refundedMinor, b.currency, "fr")}</b>
                  <span className="text-xs text-slate-500">NOHIVO {formatMoney(b.commissionMinor, b.currency, "fr")} · propriétaire {formatMoney(b.ownerMinor, b.currency, "fr")} ({PAYOUT[b.payoutState]})</span>
                </span>
              </button>
              {["in_stay", "departing", "arrival_expected"].includes(b.state) && <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-brand-700" style={{ width: `${Math.round(b.progress * 100)}%` }} /></div>}
              {open === b.id && <BookingActions booking={b} reload={load} />}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function BookingActions({ booking: b, reload }: { booking: BookingRow; reload: () => void }) {
  const { user } = useAuth();
  const [detail, setDetail] = useState<{ events: { event: string; note: string | null; createdAt: string; actor: string | null }[]; finance: { kind: string; amountMinor: number; currency: string; note: string | null; createdAt: string }[] } | null>(null);
  const [refund, setRefund] = useState("");
  const [reason, setReason] = useState("");
  const { msg, busy, run } = usePlaceAction();
  useEffect(() => { api.get<typeof detail>(`/admin/place/bookings/${b.id}`).then(setDetail); }, [b.id]);
  const minor = (v: string) => Math.round(Number(v) * (["XAF", "XOF", "GNF", "RWF"].includes(b.currency) ? 1 : 100));
  const finance = user?.permissions.includes("place.finance");
  return (
    <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-sm">
      {detail && (
        <div className="grid gap-3 md:grid-cols-2">
          <ul className="space-y-1">{detail.events.map((ev, i) => <li key={i}><span className="text-slate-500">{formatDateTime(ev.createdAt, "fr")}</span> · {ev.event}{ev.note ? ` · ${ev.note}` : ""}{ev.actor ? ` · ${ev.actor}` : ""}</li>)}</ul>
          <ul className="space-y-1">{detail.finance.map((f, i) => <li key={i} className="flex justify-between gap-2"><span>{f.kind}{f.note ? ` · ${f.note}` : ""}</span><b>{formatMoney(f.amountMinor, f.currency, "fr")}</b></li>)}</ul>
        </div>
      )}
      {finance && (
        <div className="flex flex-wrap items-end gap-2">
          <input className="input max-w-[10rem]" inputMode="decimal" placeholder={`Montant (${b.currency})`} value={refund} onChange={(e) => setRefund(e.target.value.replace(/[^\d.]/g, ""))} />
          <input className="input max-w-sm" placeholder="Raison" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn-outline" disabled={busy || !Number(refund) || reason.length < 3} onClick={() => run(async () => { await api.post(`/admin/place/bookings/${b.id}/refund`, { amountMinor: minor(refund), reason }); reload(); }, "Remboursé.")}>Rembourser</button>
          {b.status !== "cancelled" && <button className="btn-danger" disabled={busy || reason.length < 3}
            onClick={() => run(async () => { await api.post(`/admin/place/bookings/${b.id}/cancel`, { reason, ...(refund ? { refundMinor: minor(refund) } : {}) }); reload(); }, "Annulée.")}>Annuler {refund ? "avec ce montant" : "et tout rembourser"}</button>}
          {b.payoutState === "held" && <button className="btn-outline" disabled={busy} onClick={() => run(async () => { await api.post(`/admin/place/bookings/${b.id}/release`, {}); reload(); }, "Part versée au propriétaire.")}>Verser au propriétaire maintenant</button>}
        </div>
      )}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Finances                                                            */
/* ------------------------------------------------------------------ */

interface Finance {
  totals: { currency: string; bookings: number; grossMinor: number; refundedMinor: number; commissionMinor: number; ownerMinor: number; ownerPaidMinor: number;
    ownerHeldMinor: number; providerFeeMinor: number; cancelled: number }[];
  byCountry: { country: string; currency: string; bookings: number; keptMinor: number; commissionMinor: number; nights: number }[];
  byCity: { city: string; country: string; currency: string; bookings: number; keptMinor: number; commissionMinor: number }[];
  byEstablishment: { id: string; name: string; currency: string; bookings: number; keptMinor: number; commissionMinor: number; ownerMinor: number }[];
  withdrawals: { currency: string; status: string; n: number; amountMinor: number }[];
  failedPayments: number;
}

export function AdminPlaceFinance() {
  const countries = useCountries();
  const [f, setF] = useState({ from: "", to: "", country: "", city: "" });
  const cities = useCities(f.country || null);
  const [data, setData] = useState<Finance | null>(null);
  useEffect(() => {
    setData(null);
    const p = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    api.get<Finance>(`/admin/place/finance?${p}`).then(setData).catch(() => setData(null));
  }, [f]);
  const m = (v: number, c: string) => formatMoney(v, c, "fr");
  return (
    <>
      <PageTitle sub="Chiffre d'affaires, commissions NOHIVO (15 %), parts des propriétaires, retraits et remboursements, par période, pays, ville et établissement.">NOHIVO PLACE · Finances</PageTitle>
      <PlaceAdminNav />
      <div className="mb-4 flex flex-wrap gap-2">
        <label className="text-xs font-semibold">Du<input type="date" className="input mt-1" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="text-xs font-semibold">Au<input type="date" className="input mt-1" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <label className="text-xs font-semibold">Pays<select className="input mt-1" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value, city: "" })}><option value="">Tous</option>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
        <label className="text-xs font-semibold">Ville<select className="input mt-1" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })}><option value="">Toutes</option>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      </div>
      {!data ? <Spinner /> : (
        <div className="space-y-5">
          {data.totals.length === 0 && <p className="card p-6 text-center text-slate-600">Aucune réservation sur cette période.</p>}
          {data.totals.map((t) => (
            <div key={t.currency} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[["Chiffre d'affaires", t.grossMinor], ["Commissions NOHIVO", t.commissionMinor], ["Total des propriétaires", t.ownerMinor], ["Versé aux propriétaires", t.ownerPaidMinor],
                ["En attente de versement", t.ownerHeldMinor], ["Remboursements", t.refundedMinor], ["Frais des prestataires", t.providerFeeMinor]].map(([label, v]) => (
                <div key={label as string} className="card p-4"><p className="text-xs uppercase text-slate-500">{label}</p><p className="mt-1 font-display text-xl font-extrabold">{m(v as number, t.currency)}</p></div>
              ))}
              <div className="card p-4"><p className="text-xs uppercase text-slate-500">Réservations</p><p className="mt-1 font-display text-xl font-extrabold">{t.bookings}</p><p className="text-xs text-slate-500">dont {t.cancelled} annulée(s)</p></div>
            </div>
          ))}
          <div className="card p-4 text-sm">
            <h2 className="mb-2 font-display text-lg font-extrabold">Retraits des propriétaires</h2>
            {data.withdrawals.length === 0 ? <p className="text-slate-600">Aucun retrait.</p> : data.withdrawals.map((w) => <p key={w.currency + w.status}>{w.status === "pending" ? "En attente" : w.status === "paid" ? "Effectués" : w.status} : {w.n} · {m(w.amountMinor, w.currency)}</p>)}
            <p className="mt-2 text-slate-600">Les retraits se valident dans <Link className="font-semibold text-brand-700" to="/admin/portefeuilles">Portefeuilles et retraits</Link>. Paiements échoués : {data.failedPayments}.</p>
          </div>
          {[["Par pays", data.byCountry.map((r) => [`${r.country}`, r.bookings, m(r.keptMinor, r.currency), m(r.commissionMinor, r.currency)])],
            ["Par ville", data.byCity.map((r) => [`${r.city} (${r.country})`, r.bookings, m(r.keptMinor, r.currency), m(r.commissionMinor, r.currency)])],
            ["Par établissement", data.byEstablishment.map((r) => [r.name, r.bookings, m(r.keptMinor, r.currency), m(r.commissionMinor, r.currency)])]].map(([title, rows]) => (
            <div key={title as string} className="card overflow-x-auto">
              <h2 className="p-4 pb-2 font-display text-lg font-extrabold">{title as string}</h2>
              <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3"></th><th className="p-3">Réservations</th><th className="p-3">Montant gardé</th><th className="p-3">Commission</th></tr></thead>
                <tbody>{(rows as (string | number)[][]).map((r, i) => <tr key={i} className="border-t border-slate-100">{r.map((c, j) => <td key={j} className="p-3">{c}</td>)}</tr>)}</tbody></table>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
