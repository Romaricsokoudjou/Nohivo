import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError, formatMoney, qs, toMinor } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { flag, useCities } from "../../lib/ref";
import { PanelChevron, ProPanel } from "./ProPanel";

interface Claim {
  id: string; kind: string; status: string; legalName: string; rccm: string; taxId: string;
  registrationDocumentId: string | null; identityDocumentId: string | null; reviewNote: string | null; createdAt: string;
  countryCode: string; isNew: boolean; name: string; city: string; memberId: string; userName: string; proId: string | null; proName: string | null;
  role: string | null; phone: string | null; establishmentId: string | null;
}

interface Business {
  id: string; kind: string; name: string; countryCode: string; city: string; districts: string | null; address: string | null;
  category: string | null; stars: number | null; sourceUrls: string[]; sourceNote: string | null; photoUrl: string | null;
  photoCredit: string | null; photoLicense: string | null; photoPage: string | null; status: string; active: boolean;
  normalPriceMinor: number | null; currency: string | null;
}

const statusLabel: Record<string, string> = { pending: "À vérifier", approved: "Validées", rejected: "Refusées", directory: "Annuaire" };
const kindLabel: Record<string, string> = { pressing: "Pressing", hotel: "Hôtel" };
const roleLabel: Record<string, string> = { director: "Directeur", owner: "Propriétaire" };
const categories = ["luxe", "affaires", "standard", "resort"];

/**
 * Well-known businesses claimed by their managers (pressings in NOHIVO WORKERS, hotels in NOHIVO PLACE): the
 * administrator checks the company's information and approves, asks for more or declines; and keeps the list itself.
 */
export function AdminKnownClaims() {
  const { errorText } = useI18n();
  const [status, setStatus] = useState("pending");
  const [data, setData] = useState<{ claims: Claim[]; counts: { pending: number; known: number; claimed: number } } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [cityFor, setCityFor] = useState<Claim | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  const load = useCallback(() => {
    if (status === "directory") return;
    setData(null);
    api.get<NonNullable<typeof data>>(`/admin/known/claims?status=${status}`).then(setData).catch((e) => setMsg({ kind: "error", text: errorText(e.code) }));
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);

  const act = async (fn: () => Promise<unknown>, done: string): Promise<string | true> => {
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: "success", text: done });
      setCityFor(null);
      load();
      return true;
    } catch (e) {
      const code = (e as ApiRequestError).code ?? "unknown";
      setMsg({ kind: "error", text: code === "city_required" ? "Ville introuvable : choisissez la ville de l'hôtel." : errorText(code) });
      return code;
    }
  };
  /** From the panel: a hotel whose city is not found asks for it at the top of the page. */
  const approveClaim = async (r: Claim) => {
    try {
      await api.post(`/admin/known/claims/${r.id}/approve`, {});
    } catch (e) {
      if ((e as ApiRequestError).code === "city_required") setCityFor(r);
      throw e;
    }
  };
  const approve = async (r: Claim, cityId?: string) => {
    const res = await act(() => api.post(`/admin/known/claims/${r.id}/approve`, cityId ? { cityId } : {}), `${r.name} validé.`);
    if (res === "city_required") setCityFor(r);
  };
  const withNote = (r: Claim, path: "ask", done: string) => {
    if ((notes[r.id] ?? "").trim().length < 3) return setMsg({ kind: "error", text: "Écrivez d'abord le message." });
    act(() => api.post(`/admin/known/claims/${r.id}/${path}`, { note: notes[r.id].trim() }), done);
  };

  return (
    <>
      <PageTitle sub={data ? `${data.counts.known} fiches connues · ${data.counts.claimed} validées · ${data.counts.pending} à vérifier` : undefined}>Fiches réclamées</PageTitle>
      <div className="mb-4 flex flex-wrap gap-2">
        {["pending", "approved", "rejected", "directory"].map((s) => (
          <button key={s} className={s === status ? "btn-primary" : "btn-outline"} onClick={() => { setMsg(null); setStatus(s); }}>
            {statusLabel[s]}{s === "pending" && data ? ` · ${data.counts.pending}` : ""}
          </button>
        ))}
      </div>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {cityFor && <CityPicker claim={cityFor} onPick={(cityId) => approve(cityFor, cityId)} onCancel={() => setCityFor(null)} />}
      {status === "directory" ? <Directory /> : !data ? <Spinner /> : data.claims.length === 0 ? <p className="card p-6 text-sm text-slate-500">Aucune demande.</p> : (
        <div className="card divide-y divide-slate-100 overflow-hidden">
          {data.claims.map((r) => {
            const isOpen = openId === r.id;
            return (
              <div key={r.id}>
                <button type="button" className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-brand-50" aria-expanded={isOpen}
                  onClick={() => setOpenId(isOpen ? null : r.id)}>
                  <span className="min-w-0">
                    <span className="block font-semibold">{r.name}</span>
                    <span className="block text-xs text-slate-500">{kindLabel[r.kind] ?? r.kind} · {flag(r.countryCode)} {r.city} · {r.memberId} {r.userName}{r.isNew ? " · nouveau, pas dans la liste" : ""}</span>
                  </span>
                  <PanelChevron open={isOpen} />
                </button>
                {isOpen && (
                  <ProPanel kind="claim" id={r.id} pending={r.status === "pending"} onChanged={load}
                    onApprove={() => approveClaim(r)}
                    onReject={(note) => api.post(`/admin/known/claims/${r.id}/reject`, { note })}>
                    <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-sm">
                      <dt className="text-slate-500">Demandeur</dt><dd>{r.userName}{r.role ? ` · ${roleLabel[r.role] ?? r.role}` : ""}{r.phone ? ` · ${r.phone}` : ""}</dd>
                      <dt className="text-slate-500">Raison sociale</dt><dd>{r.legalName}</dd>
                      <dt className="text-slate-500">RCCM</dt><dd className="break-all">{r.rccm}</dd>
                      <dt className="text-slate-500">N° fiscal</dt><dd className="break-all">{r.taxId}</dd>
                      <dt className="text-slate-500">Papiers</dt>
                      <dd>
                        {r.registrationDocumentId && <a className="mr-3 font-semibold text-brand-700 underline" href={`/api/v1/admin/documents/${r.registrationDocumentId}/file`} target="_blank" rel="noreferrer">Registre</a>}
                        {r.identityDocumentId && <a className="font-semibold text-brand-700 underline" href={`/api/v1/admin/documents/${r.identityDocumentId}/file`} target="_blank" rel="noreferrer">Pièce d'identité</a>}
                        {!r.registrationDocumentId && !r.identityDocumentId && <span className="text-slate-400">Informations seules</span>}
                      </dd>
                    </dl>
                    <p className="flex flex-wrap gap-3 text-xs">
                      {r.establishmentId && <Link className="font-semibold text-brand-700" to="/admin/place">Fiche PLACE</Link>}
                      {r.proId && <Link className="font-semibold text-brand-700" to={`/admin/verifications/${r.proId}`}>Dossier WORKERS</Link>}
                    </p>
                    {r.reviewNote && <p className="text-xs text-slate-500">{r.status === "pending" ? "Déjà demandé : " : "Note : "}{r.reviewNote}</p>}
                    {r.status === "pending" && (
                      <div className="flex gap-2">
                        <input className="input py-1.5 text-xs" placeholder="Message pour demander un complément" aria-label={`Complément pour ${r.name}`} value={notes[r.id] ?? ""} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
                        <button type="button" className="btn-outline shrink-0 px-3 py-1.5 text-xs" onClick={() => withNote(r, "ask", `Message envoyé pour ${r.name}.`)}>Demander</button>
                      </div>
                    )}
                  </ProPanel>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

/** The hotel's city was not found among NOHIVO's cities: the administrator picks it. */
function CityPicker({ claim, onPick, onCancel }: { claim: Claim; onPick: (cityId: string) => void; onCancel: () => void }) {
  const cities = useCities(claim.countryCode);
  const [cityId, setCityId] = useState("");
  return (
    <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
      <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-sm">
        <span className="font-semibold">Ville de {claim.name} ({claim.city})</span>
        <select className="input" value={cityId} onChange={(e) => setCityId(e.target.value)}>
          <option value="">Choisir</option>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <button className="btn-primary" disabled={!cityId} onClick={() => onPick(cityId)}>Valider avec cette ville</button>
      <button className="btn-outline" onClick={onCancel}>Annuler</button>
    </div>
  );
}

const emptyForm = { name: "", countryCode: "CM", city: "", districts: "", address: "", category: "", stars: "", sourceUrl: "", photoUrl: "", photoCredit: "", photoLicense: "", photoPage: "", price: "" };
const CATEGORY_LABEL: Record<string, string> = { luxe: "Luxe", affaires: "Affaires", resort: "Resort", standard: "Standard" };

/** Normal price per night by category and currency (Romaric, 2026-12-21); a hotel's own price replaces it. */
function HotelPrices() {
  const { errorText } = useI18n();
  const [data, setData] = useState<{ prices: Record<string, Record<string, number>>; currencies: string[]; categories: string[] } | null>(null);
  const [form, setForm] = useState<Record<string, Record<string, string>>>({});
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const minorOf = (cur: string) => toMinor(1, cur);
  useEffect(() => {
    api.get<NonNullable<typeof data>>("/admin/known/hotel-prices").then((r) => {
      setData(r);
      setForm(Object.fromEntries(r.currencies.map((cur) => [cur, Object.fromEntries(r.categories.map((k) => [k, r.prices[cur]?.[k] != null ? String(r.prices[cur][k] / minorOf(cur)) : ""]))])));
    }).catch((e) => setMsg({ kind: "error", text: errorText(e.code) }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  const save = async () => {
    setMsg(null);
    const body = Object.fromEntries(Object.entries(form).map(([cur, row]) => [cur, Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v.trim() ? toMinor(Number(v.replace(/\s/g, "").replace(",", ".")), cur) : null]))]));
    try {
      await api.put("/admin/known/hotel-prices", body);
      setMsg({ kind: "success", text: "Prix normaux enregistrés." });
    } catch (e) {
      setMsg({ kind: "error", text: errorText((e as ApiRequestError).code ?? "unknown") });
    }
  };
  return (
    <div className="card space-y-3 p-4">
      <p className="font-semibold">Prix normal par nuit, par catégorie</p>
      <div className="overflow-x-auto">
        <table className="text-sm">
          <thead><tr><th className="px-2 py-1 text-left text-xs text-slate-500">Monnaie</th>{data.categories.map((k) => <th key={k} className="px-2 py-1 text-left text-xs text-slate-500">{CATEGORY_LABEL[k] ?? k}</th>)}</tr></thead>
          <tbody>
            {data.currencies.map((cur) => (
              <tr key={cur}>
                <td className="px-2 py-1 font-mono text-xs">{cur}</td>
                {data.categories.map((k) => (
                  <td key={k} className="px-2 py-1">
                    <input className="input w-28 py-1.5 text-sm" inputMode="decimal" aria-label={`${CATEGORY_LABEL[k] ?? k} en ${cur}`} value={form[cur]?.[k] ?? ""}
                      onChange={(e) => setForm({ ...form, [cur]: { ...form[cur], [k]: e.target.value } })} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <button className="btn-primary" onClick={save}>Enregistrer les prix</button>
    </div>
  );
}

/** The list of known businesses: add one, change it, hide it or show it again. */
function Directory() {
  const { errorText } = useI18n();
  const [kind, setKind] = useState("hotel");
  const [country, setCountry] = useState("");
  const [q, setQ] = useState("");
  const [show, setShow] = useState("all");
  const [data, setData] = useState<{ items: Business[]; counts: { countryCode: string; total: number; visible: number; photos: number; claimed: number }[] } | null>(null);
  const [edit, setEdit] = useState<{ id: string | null; currency?: string | null; form: typeof emptyForm } | null>(null);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  const load = useCallback(() => {
    api.get<NonNullable<typeof data>>(`/admin/known/businesses${qs({ kind, country: country.length === 2 ? country : undefined, q: q || undefined, show })}`)
      .then(setData).catch((e) => setMsg({ kind: "error", text: errorText(e.code) }));
  }, [kind, country, q, show]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const save = async () => {
    if (!edit) return;
    const f = edit.form;
    const body = {
      name: f.name.trim(), countryCode: f.countryCode.trim().toUpperCase(), city: f.city.trim(),
      districts: f.districts.trim() || null, address: f.address.trim() || null, category: f.category || null,
      stars: f.stars ? Number(f.stars.replace(",", ".")) : null,
      photoUrl: f.photoUrl.trim() || null, photoCredit: f.photoCredit.trim() || null, photoLicense: f.photoLicense.trim() || null, photoPage: f.photoPage.trim() || null,
      normalPriceMinor: f.price.trim() ? toMinor(Number(f.price.replace(/\s/g, "").replace(",", ".")), edit.currency ?? "XAF") : null,
      ...(f.sourceUrl.trim() ? { sourceUrls: f.sourceUrl.split(/\s+/).filter(Boolean) } : {}),
    };
    setMsg(null);
    try {
      if (edit.id) await api.patch(`/admin/known/businesses/${edit.id}`, body);
      else await api.post("/admin/known/businesses", { ...body, kind });
      setMsg({ kind: "success", text: `${body.name} enregistré.` });
      setEdit(null);
      load();
    } catch (e) {
      setMsg({ kind: "error", text: errorText((e as ApiRequestError).code ?? "unknown") });
    }
  };
  const toggle = async (b: Business) => {
    try {
      await api.patch(`/admin/known/businesses/${b.id}`, { active: !b.active });
      load();
    } catch (e) {
      setMsg({ kind: "error", text: errorText((e as ApiRequestError).code ?? "unknown") });
    }
  };
  const field = (k: keyof typeof emptyForm, label: string, wide = false) => (
    <label className={`flex flex-col gap-1 text-xs font-semibold text-slate-600 ${wide ? "sm:col-span-2" : ""}`}>{label}
      <input className="input py-1.5 text-sm font-normal" value={edit!.form[k]} onChange={(e) => setEdit({ ...edit!, form: { ...edit!.form, [k]: e.target.value } })} />
    </label>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
          <option value="hotel">Hôtels</option><option value="pressing">Pressings</option>
        </select>
        <input className="input w-24 uppercase" maxLength={2} placeholder="Pays" aria-label="Code pays" value={country} onChange={(e) => setCountry(e.target.value.toUpperCase())} />
        <input className="input w-56" placeholder="Nom ou ville" aria-label="Nom ou ville" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input w-auto" value={show} onChange={(e) => setShow(e.target.value)} aria-label="Visibilité">
          <option value="all">Tous</option><option value="visible">Visibles</option><option value="hidden">Cachés (à confirmer)</option>
        </select>
        <button className="btn-primary" onClick={() => setEdit({ id: null, form: { ...emptyForm } })}>Ajouter</button>
      </div>
      {kind === "hotel" && <HotelPrices />}
      {data && (
        <p className="text-sm text-slate-600">{data.counts.map((c) => `${flag(c.countryCode)} ${c.total} (${c.visible} visibles, ${c.photos} photos)`).join(" · ")}</p>
      )}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {edit && (
        <div className="card grid gap-3 p-4 sm:grid-cols-4">
          {field("name", "Nom", true)}{field("countryCode", "Pays (code)")}{field("city", "Ville")}
          {field("address", "Adresse", true)}{field("districts", "Quartier")}
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Catégorie
            <select className="input py-1.5 text-sm font-normal" value={edit.form.category} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, category: e.target.value } })}>
              <option value="">—</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          {field("stars", "Étoiles")}{field("sourceUrl", "Sources (liens)", true)}
          {field("photoUrl", "Photo (lien, licence libre)", true)}{field("photoCredit", "Auteur de la photo")}{field("photoLicense", "Licence")}
          {field("photoPage", "Page de la photo", true)}
          {kind === "hotel" && field("price", `Prix normal / nuit${edit.currency ? ` (${edit.currency})` : ""}, vide = prix de la catégorie`, true)}
          <div className="flex items-end gap-2 sm:col-span-2">
            <button className="btn-primary" onClick={save}>Enregistrer</button>
            <button className="btn-outline" onClick={() => setEdit(null)}>Annuler</button>
          </div>
        </div>
      )}
      {!data ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2">Nom</th><th className="px-4 py-2">Ville</th><th className="px-4 py-2">Catégorie</th><th className="px-4 py-2">Photo</th><th className="px-4 py-2">Sources</th><th /></tr>
            </thead>
            <tbody>
              {data.items.map((b) => (
                <tr key={b.id} className={`border-t border-slate-100 align-top ${b.active ? "" : "bg-slate-50 text-slate-500"}`}>
                  <td className="px-4 py-2"><p className="font-semibold">{b.name}</p>{b.status === "claimed" && <p className="text-xs text-emerald-700">Réclamé</p>}{!b.active && <p className="text-xs">Caché</p>}</td>
                  <td className="px-4 py-2 text-xs">{flag(b.countryCode)} {b.city}<br />{b.address ?? b.districts}</td>
                  <td className="px-4 py-2 text-xs">{b.category ?? "—"}{b.stars ? ` · ${b.stars}★` : ""}{b.normalPriceMinor != null && b.currency ? <><br />{formatMoney(b.normalPriceMinor, b.currency, "fr")}</> : null}</td>
                  <td className="px-4 py-2 text-xs">{b.photoUrl ? (b.photoPage ? <a className="text-brand-700 underline" href={b.photoPage} target="_blank" rel="noreferrer">{b.photoLicense ?? "oui"}</a> : "oui") : "—"}</td>
                  <td className="px-4 py-2 text-xs">{b.sourceUrls.slice(0, 3).map((u, i) => <a key={u} className="mr-2 text-brand-700 underline" href={u} target="_blank" rel="noreferrer">{i + 1}</a>)}
                    {b.sourceNote && <p className="mt-1 max-w-xs text-slate-500">{b.sourceNote}</p>}</td>
                  <td className="px-4 py-2">
                    <div className="flex gap-2">
                      <button className="btn-outline px-2 py-1 text-xs" onClick={() => setEdit({ id: b.id, currency: b.currency, form: {
                        name: b.name, countryCode: b.countryCode, city: b.city, districts: b.districts ?? "", address: b.address ?? "", category: b.category ?? "",
                        stars: b.stars ? String(b.stars) : "", sourceUrl: "", photoUrl: b.photoUrl ?? "", photoCredit: b.photoCredit ?? "", photoLicense: b.photoLicense ?? "", photoPage: b.photoPage ?? "",
                        price: b.normalPriceMinor != null && b.currency ? String(b.normalPriceMinor / toMinor(1, b.currency)) : "",
                      } })}>Modifier</button>
                      <button className="btn-outline px-2 py-1 text-xs" onClick={() => toggle(b)}>{b.active ? "Cacher" : "Montrer"}</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
