import { useCallback, useEffect, useMemo, useState } from "react";
import { businessSpace, isBusinessKind } from "../../lib/business";
import { isMobileApp, PRO_SIGNUP_PATH } from "../../lib/platform";
import { ITEM_STEP, itemLabel, type ProFileChecklist } from "../../lib/proFile";
import { ProSignupOnWeb } from "../../components/ProSignupOnWeb";
import { Link, Navigate } from "react-router";
import { BadgeCheck, Eye, FileText, Plus, Trash2, Upload } from "lucide-react";
import { Alert, Field, PageTitle, Spinner, VerifiedBadge } from "../../components/ui";
import { api, ApiRequestError, fileUrl, formatMoney, toMinor } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { nameHint, useNameRules } from "../../lib/names";
import { useCatalog, useCities, useCountries, flag } from "../../lib/ref";
import { CallRingingCard } from "../../components/CallRingingCard";

interface ProfileData {
  profile: null | {
    id: string; slug: string; displayName: string; kind: string; headline: string | null; bio: string | null;
    yearsExperience: number | null; cityId: string; countryCode: string; workshopAddress: string | null;
    lat: number | null; lng: number | null; travelRadiusKm: number; offersHomeService: boolean; offersWorkshopService: boolean;
    publicPhone: string | null; verificationStatus: "draft" | "pending" | "approved" | "rejected"; rejectionReason: string | null;
    published: boolean;
  };
  trades?: { tradeId: string; isPrimary: boolean }[];
  serviceAreas?: { cityId: string }[];
  availability?: { weekday: number; start: string; end: string }[];
  prices?: { id: string; label: string; unit: string; amountMinor: number | null; currency: string }[];
  photos?: { id: string; objectKey: string; caption: string | null }[];
  documents?: { id: string; kind: string; fileName: string; status: string; reviewNote: string | null }[];
}

type Msg = { kind: "error" | "success"; text: string } | null;

function useMsg() {
  const { errorText, t } = useI18n();
  const [msg, setMsg] = useState<Msg>(null);
  const run = useCallback(
    async (fn: () => Promise<unknown>, success?: string) => {
      setMsg(null);
      try {
        await fn();
        setMsg({ kind: "success", text: success ?? t("common.saved") });
        return true;
      } catch (e) {
        const err = e as ApiRequestError;
        setMsg({ kind: "error", text: err.issues?.length ? err.issues.map((i) => `${i.path}: ${i.message}`).join(" ") : errorText(err.code) });
        return false;
      }
    },
    [errorText, t],
  );
  return { msg, run };
}

function Section({ title, children, msg }: { title: string; children: React.ReactNode; msg?: Msg }) {
  return (
    <section className="card space-y-4 p-6">
      <h2 className="font-display font-bold text-xl text-ink">{title}</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {children}
    </section>
  );
}

/* ---------------- Profile ---------------- */

function ProfileForm({ data, onSaved }: { data: ProfileData; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const countries = useCountries();
  const p = data.profile;
  const [country, setCountry] = useState(p?.countryCode ?? "CM");
  const cities = useCities(country);
  const [form, setForm] = useState({
    displayName: p?.displayName ?? "",
    kind: p?.kind ?? "independent",
    headline: p?.headline ?? "",
    bio: p?.bio ?? "",
    yearsExperience: p?.yearsExperience?.toString() ?? "",
    cityId: p?.cityId ?? "",
    workshopAddress: p?.workshopAddress ?? "",
    lat: p?.lat ?? null as number | null,
    lng: p?.lng ?? null as number | null,
    travelRadiusKm: p?.travelRadiusKm ?? 10,
    offersHomeService: p?.offersHomeService ?? true,
    offersWorkshopService: p?.offersWorkshopService ?? false,
    publicPhone: p?.publicPhone ?? "",
  });
  const { msg, run } = useMsg();
  const { rules: nameRules, reload: reloadNameRules } = useNameRules();

  useEffect(() => {
    if (cities.length && !cities.some((c) => c.id === form.cityId)) {
      setForm((f) => ({ ...f, cityId: (cities.find((c) => c.slug === "douala") ?? cities[0]).id }));
    }
  }, [cities]); // eslint-disable-line react-hooks/exhaustive-deps

  const usePosition = () =>
    navigator.geolocation?.getCurrentPosition((pos) => setForm((f) => ({ ...f, lat: pos.coords.latitude, lng: pos.coords.longitude })));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api.put("/me/pro", {
        ...form,
        headline: form.headline || null,
        bio: form.bio || null,
        yearsExperience: form.yearsExperience ? Number(form.yearsExperience) : null,
        workshopAddress: form.workshopAddress || null,
        publicPhone: form.publicPhone.replace(/\s+/g, "") || null,
        travelRadiusKm: Number(form.travelRadiusKm),
      }).finally(reloadNameRules);
      onSaved();
    });
  };

  const kinds = ["independent", "artisan", "technician", "company", "car_rental", "real_estate", "restaurant"] as const;

  return (
    <Section title={lang === "en" ? "My professional profile" : "Mon profil professionnel"} msg={msg}>
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Field label={lang === "en" ? "Public name" : "Nom affiché"} hint={nameHint(nameRules?.pro, lang)}>
          <input className="input" required minLength={2} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
        </Field>
        <Field label={lang === "en" ? "Type" : "Type de professionnel"}>
          <select className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            {kinds.map((k) => <option key={k} value={k}>{t(`pro.kind.${k}`)}</option>)}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field label={lang === "en" ? "Headline" : "Accroche"}>
            <input className="input" maxLength={200} value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} placeholder={lang === "en" ? "E.g. Building electrician, fast repairs" : "Ex. Électricien bâtiment, dépannage rapide 7j/7"} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label={lang === "en" ? "Skills and experience" : "Compétences et expérience"}>
            <textarea className="input min-h-28" maxLength={4000} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
          </Field>
        </div>
        <Field label={lang === "en" ? "Years of experience" : "Années d'expérience"}>
          <input className="input" type="number" min={0} max={70} value={form.yearsExperience} onChange={(e) => setForm({ ...form, yearsExperience: e.target.value })} />
        </Field>
        <Field label={lang === "en" ? "Public phone" : "Téléphone affiché"} hint="+237690000000">
          <input className="input" type="tel" value={form.publicPhone} onChange={(e) => setForm({ ...form, publicPhone: e.target.value })} />
        </Field>
        <Field label={t("auth.country")}>
          <select className="input" value={country} onChange={(e) => { setCountry(e.target.value); setForm({ ...form, cityId: "" }); }}>
            {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
          </select>
        </Field>
        <Field label={t("auth.city")}>
          <select className="input" required value={form.cityId} onChange={(e) => setForm({ ...form, cityId: e.target.value })}>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <fieldset className="sm:col-span-2">
          <legend className="label">{t("search.mode")}</legend>
          <div className="flex flex-wrap gap-6 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand-700" checked={form.offersHomeService} onChange={(e) => setForm({ ...form, offersHomeService: e.target.checked })} />{t("search.mode.at_home")}</label>
            <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand-700" checked={form.offersWorkshopService} onChange={(e) => setForm({ ...form, offersWorkshopService: e.target.checked })} />{t("search.mode.at_workshop")}</label>
          </div>
        </fieldset>
        {form.offersHomeService && (
          <Field label={t("pro.travel", { n: form.travelRadiusKm })}>
            <input type="range" min={1} max={100} className="w-full accent-brand-700" value={form.travelRadiusKm} onChange={(e) => setForm({ ...form, travelRadiusKm: Number(e.target.value) })} />
          </Field>
        )}
        {form.offersWorkshopService && (
          <Field label={t("pro.workshopAddress")}>
            <input className="input" required value={form.workshopAddress} onChange={(e) => setForm({ ...form, workshopAddress: e.target.value })} placeholder="Akwa, rue Joss, face pharmacie" />
          </Field>
        )}
        <div className="flex flex-wrap items-center gap-3 text-sm sm:col-span-2">
          <button type="button" className="btn-outline" onClick={usePosition}>{lang === "en" ? "Use my current position" : "Utiliser ma position actuelle"}</button>
          <span className="text-slate-500">
            {form.lat != null && form.lng != null ? `${form.lat.toFixed(5)}, ${form.lng.toFixed(5)}` : lang === "en" ? "Without a position, the city centre is used." : "Sans position, le centre de la ville est utilisé."}
          </span>
        </div>
        <div className="sm:col-span-2"><button className="btn-primary">{t("common.save")}</button></div>
      </form>
    </Section>
  );
}

/* ---------------- Trades ---------------- */

function TradesForm({ data, onSaved }: { data: ProfileData; onSaved: () => void }) {
  const { lang } = useI18n();
  const catalog = useCatalog();
  const [selected, setSelected] = useState<string[]>(data.trades?.map((t) => t.tradeId) ?? []);
  const [primary, setPrimary] = useState<string | undefined>(data.trades?.find((t) => t.isPrimary)?.tradeId);
  const [category, setCategory] = useState("");
  const { msg, run } = useMsg();
  const names = useMemo(() => new Map((catalog ?? []).flatMap((c) => c.trades.map((t) => [t.id, t.name] as const))), [catalog]);

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 10 ? s : [...s, id]));
  const save = () => run(async () => { await api.put("/me/pro/trades", { trades: selected.map((id) => ({ tradeId: id, isPrimary: id === (primary ?? selected[0]) })) }); onSaved(); });

  return (
    <Section title={lang === "en" ? "My trades (up to 10)" : "Mes métiers (10 maximum)"} msg={msg}>
      <div className="flex flex-wrap gap-2">
        {selected.map((id) => (
          <span key={id} className={`badge gap-2 py-1 ${id === (primary ?? selected[0]) ? "bg-brand-700 text-white" : "bg-brand-50 text-brand-800"}`}>
            <button type="button" onClick={() => setPrimary(id)} title={lang === "en" ? "Set as main trade" : "Définir comme métier principal"}>{names.get(id) ?? "..."}</button>
            <button type="button" onClick={() => toggle(id)} aria-label="Retirer"><Trash2 className="h-3.5 w-3.5" /></button>
          </span>
        ))}
      </div>
      <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="">{lang === "en" ? "Choose a category..." : "Choisir une catégorie..."}</option>
        {(catalog ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      {category && (
        <div className="grid gap-2 sm:grid-cols-2">
          {catalog?.find((c) => c.id === category)?.trades.map((tr) => (
            <label key={tr.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="accent-brand-700" checked={selected.includes(tr.id)} onChange={() => toggle(tr.id)} />
              {tr.name}
            </label>
          ))}
        </div>
      )}
      <button className="btn-primary" onClick={save} disabled={!selected.length}>{lang === "en" ? "Save my trades" : "Enregistrer mes métiers"}</button>
    </Section>
  );
}

/* ---------------- Zones and hours ---------------- */

function ZonesAndHours({ data, onSaved }: { data: ProfileData; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const cities = useCities(data.profile!.countryCode);
  const [areas, setAreas] = useState<string[]>(data.serviceAreas?.map((a) => a.cityId) ?? []);
  const [slots, setSlots] = useState(data.availability ?? []);
  const zones = useMsg();
  const hours = useMsg();
  const days = t("days").split(",");

  const toggleDay = (weekday: number) =>
    setSlots((s) => (s.some((x) => x.weekday === weekday) ? s.filter((x) => x.weekday !== weekday) : [...s, { weekday, start: "08:00", end: "18:00" }].sort((a, b) => a.weekday - b.weekday)));
  const setSlot = (weekday: number, k: "start" | "end", v: string) => setSlots((s) => s.map((x) => (x.weekday === weekday ? { ...x, [k]: v } : x)));

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Section title={t("pro.zones")} msg={zones.msg}>
        <p className="text-sm text-slate-600">{lang === "en" ? "Other cities where you accept jobs." : "Autres villes où vous acceptez des interventions."}</p>
        <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto">
          {cities.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="accent-brand-700" checked={areas.includes(c.id)} onChange={() => setAreas((a) => (a.includes(c.id) ? a.filter((x) => x !== c.id) : [...a, c.id]))} />
              {c.name}
            </label>
          ))}
        </div>
        <button className="btn-primary" onClick={() => zones.run(async () => { await api.put("/me/pro/service-areas", { cityIds: areas }); onSaved(); })}>{t("common.save")}</button>
      </Section>
      <Section title={t("pro.hours")} msg={hours.msg}>
        <ul className="space-y-2">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const slot = slots.find((s) => s.weekday === d);
            return (
              <li key={d} className="flex items-center gap-3 text-sm">
                <label className="flex w-28 items-center gap-2"><input type="checkbox" className="accent-brand-700" checked={!!slot} onChange={() => toggleDay(d)} />{days[d]}</label>
                {slot && (
                  <>
                    <input type="time" className="input w-28 py-1.5" value={slot.start} onChange={(e) => setSlot(d, "start", e.target.value)} />
                    <span>-</span>
                    <input type="time" className="input w-28 py-1.5" value={slot.end} onChange={(e) => setSlot(d, "end", e.target.value)} />
                  </>
                )}
              </li>
            );
          })}
        </ul>
        <button className="btn-primary" onClick={() => hours.run(async () => { await api.put("/me/pro/availability", { slots }); onSaved(); })}>{t("common.save")}</button>
      </Section>
    </div>
  );
}

/* ---------------- Prices ---------------- */

function PricesForm({ data, currency, onSaved }: { data: ProfileData; currency: string; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const [rows, setRows] = useState(
    (data.prices ?? []).map((p) => ({ label: p.label, unit: p.unit, amount: p.amountMinor == null ? "" : String(["XAF", "XOF"].includes(p.currency) ? p.amountMinor : p.amountMinor / 100) })),
  );
  const { msg, run } = useMsg();
  const units = ["fixed", "from", "hourly", "on_quote"] as const;
  const save = () =>
    run(async () => {
      await api.put("/me/pro/prices", {
        prices: rows.map((r) => ({ label: r.label, unit: r.unit, amountMinor: r.unit === "on_quote" || r.amount === "" ? null : toMinor(Number(r.amount), currency) })),
      });
      onSaved();
    });
  return (
    <Section title={`${t("pro.prices")} (${currency})`} msg={msg}>
      {rows.map((r, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_150px_140px_auto]">
          <input className="input" placeholder={lang === "en" ? "Service" : "Prestation"} value={r.label} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
          <select className="input" value={r.unit} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)))}>
            {units.map((u) => <option key={u} value={u}>{t(`unit.${u}`)}</option>)}
          </select>
          <input className="input" type="number" min={0} disabled={r.unit === "on_quote"} value={r.amount} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
          <button className="btn-outline" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={t("common.remove")}><Trash2 className="h-4 w-4" /></button>
        </div>
      ))}
      <div className="flex gap-2">
        <button className="btn-outline" onClick={() => setRows([...rows, { label: "", unit: "fixed", amount: "" }])}><Plus className="h-4 w-4" />{t("common.add")}</button>
        <button className="btn-primary" onClick={save}>{t("common.save")}</button>
      </div>
      {rows.some((r) => r.amount) && (
        <p className="text-xs text-slate-500">{lang === "en" ? "Preview: " : "Aperçu : "}{formatMoney(toMinor(Number(rows.find((r) => r.amount)!.amount), currency), currency, lang)}</p>
      )}
    </Section>
  );
}

/* ---------------- Photos and documents ---------------- */

function Uploads({ data, onSaved }: { data: ProfileData; onSaved: () => void }) {
  const { lang } = useI18n();
  const photos = useMsg();
  const docs = useMsg();
  const [kind, setKind] = useState("identity");
  const docKinds: Record<string, [string, string]> = {
    identity: ["Pièce d'identité", "Identity document"],
    business_registration: ["Registre de commerce / patente", "Business registration"],
    certificate: ["Diplôme ou certificat", "Diploma or certificate"],
    insurance: ["Assurance", "Insurance"],
    other: ["Autre", "Other"],
  };
  const statusLabel: Record<string, [string, string]> = { pending: ["En attente", "Pending"], approved: ["Validé", "Approved"], rejected: ["Refusé", "Rejected"] };
  const L = (pair: [string, string]) => (lang === "en" ? pair[1] : pair[0]);

  const upload = (path: string, extra: Record<string, string>, handler: ReturnType<typeof useMsg>) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const fd = new FormData();
    fd.set("file", file);
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    handler.run(async () => { await api.post(path, fd); onSaved(); });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Section title={lang === "en" ? "Photos of my work" : "Photos de mes réalisations"} msg={photos.msg}>
        <div className="grid grid-cols-3 gap-2">
          {(data.photos ?? []).map((p) => (
            <div key={p.id} className="relative">
              <img src={fileUrl(p.objectKey)!} alt={p.caption ?? ""} className="aspect-square w-full rounded-lg object-cover" />
              <button className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-red-600" aria-label="Supprimer"
                onClick={() => photos.run(async () => { await api.del(`/me/pro/photos/${p.id}`); onSaved(); })}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
        <label className="btn-outline cursor-pointer">
          <Upload className="h-4 w-4" />{lang === "en" ? "Add a photo (JPG, PNG, WebP)" : "Ajouter une photo (JPG, PNG, WebP)"}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={upload("/me/pro/photos", {}, photos)} />
        </label>
      </Section>
      <Section title={lang === "en" ? "Verification documents" : "Documents de vérification"} msg={docs.msg}>
        <p className="text-sm text-slate-600">{lang === "en" ? "Only NOHIVO administrators can see these files." : "Seuls les administrateurs NOHIVO peuvent consulter ces fichiers."}</p>
        <ul className="divide-y divide-slate-100 text-sm">
          {(data.documents ?? []).map((d) => (
            <li key={d.id} className="flex items-center justify-between py-2">
              <span className="flex items-center gap-2"><FileText className="h-4 w-4 text-slate-400" />{L(docKinds[d.kind])} - {d.fileName}</span>
              <span className={`badge ${d.status === "approved" ? "bg-brand-50 text-brand-700" : d.status === "rejected" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>{L(statusLabel[d.status])}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <select className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(docKinds).map(([k, v]) => <option key={k} value={k}>{L(v)}</option>)}
          </select>
          <label className="btn-outline cursor-pointer">
            <Upload className="h-4 w-4" />{lang === "en" ? "Upload (PDF or image)" : "Envoyer (PDF ou image)"}
            <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={upload("/me/pro/documents", { kind }, docs)} />
          </label>
        </div>
      </Section>
    </div>
  );
}

/* ---------------- Status bar ---------------- */

function StatusBar({ data, checklist, onSaved }: { data: ProfileData; checklist: ProFileChecklist | null; onSaved: () => void }) {
  const { lang } = useI18n();
  const p = data.profile!;
  const { msg, run } = useMsg();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const verified = p.verificationStatus === "approved";
  const missing = checklist?.missing ?? [];
  const labels = {
    draft: [missing.length ? "Profil non vérifié : dossier incomplet" : "Profil non vérifié : dossier prêt à envoyer", missing.length ? "Not verified: file incomplete" : "Not verified: file ready to send"],
    pending: ["Dossier complet, vérification en cours", "File complete, verification in progress"],
    approved: ["Profil vérifié", "Verified profile"],
    rejected: ["Vérification refusée", "Verification rejected"],
  }[p.verificationStatus];
  return (
    <section className={`card flex flex-col gap-4 p-6 md:flex-row md:items-start md:justify-between ${verified ? "border-emerald-300" : ""}`}>
      <div className="space-y-2">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {verified ? <VerifiedBadge large /> : <BadgeCheck className="h-5 w-5 text-slate-300" aria-hidden="true" />}
          {!verified && (lang === "en" ? labels[1] : labels[0])}
        </p>
        {verified && <p className="text-sm text-slate-600">{l("Le badge vert est visible sur votre profil et vous apparaissez dans la liste des professionnels vérifiés.", "The green badge shows on your profile and you appear in the verified professionals list.")}</p>}
        {p.rejectionReason && <p className="text-sm text-red-700">{p.rejectionReason}</p>}
        {!verified && missing.length > 0 && (
          <div className="text-sm text-slate-700">
            <p>{l("Pour obtenir le badge vert, il manque :", "To get the green badge, you still need:")}</p>
            <ul className="mt-1 list-inside list-disc text-slate-600">
              {missing.map((k) => <li key={k}><Link className="font-medium text-brand-700 hover:underline" to={`${PRO_SIGNUP_PATH}?etape=${ITEM_STEP[k]}`}>{itemLabel(k, lang)}</Link></li>)}
            </ul>
          </div>
        )}
        <p className="text-sm text-slate-600">
          {p.published ? l("Votre profil est visible dans les résultats de recherche.", "Your profile is visible in search results.") : l("Votre profil est masqué.", "Your profile is hidden.")}
        </p>
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      </div>
      <div className="flex flex-wrap gap-2">
        {!verified && p.verificationStatus !== "pending" && missing.length > 0 && (
          <Link to={`${PRO_SIGNUP_PATH}?etape=${ITEM_STEP[missing[0]]}`} className="btn-gold">{l("Compléter mon dossier", "Complete my file")}</Link>
        )}
        <Link to={`/p/${p.slug}`} className="btn-outline"><Eye className="h-4 w-4" />{l("Voir ma page", "View my page")}</Link>
        {(p.verificationStatus === "draft" || p.verificationStatus === "rejected") && missing.length === 0 && (
          <button className="btn-gold" onClick={() => run(async () => { await api.post("/me/pro/submit-verification"); onSaved(); }, l("Demande envoyée.", "Request sent."))}>
            {l("Demander la vérification", "Request verification")}
          </button>
        )}
        <button className={p.published ? "btn-outline" : "btn-primary"} onClick={() => run(async () => { await api.post("/me/pro/publish", { published: !p.published }); onSaved(); })}>
          {p.published ? l("Masquer mon profil", "Hide my profile") : l("Publier mon profil", "Publish my profile")}
        </button>
      </div>
    </section>
  );
}

export function ProDashboard() {
  const { lang } = useI18n();
  const countries = useCountries();
  const [data, setData] = useState<ProfileData | null>(null);
  const [checklist, setChecklist] = useState<ProFileChecklist | null>(null);
  const load = useCallback(
    () => Promise.all([api.get<ProfileData>("/me/pro"), api.get<ProFileChecklist>("/me/pro/checklist")]).then(([d, c]) => { setData(d); setChecklist(c); }),
    [],
  );
  useEffect(() => { load(); }, [load]);

  if (!data) return <Spinner />;
  // New professional profiles are created on the website, not in the mobile apps.
  if (!data.profile && isMobileApp()) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10">
        <ProSignupOnWeb />
      </div>
    );
  }
  // On the website, new professionals are guided step by step.
  if (!data.profile) return <Navigate to={PRO_SIGNUP_PATH} replace />;
  const currency = countries.find((c) => c.code === data.profile?.countryCode)?.currencyCode ?? "XAF";

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-10">
      <PageTitle sub={lang === "en" ? "Complete each section, then publish your profile." : "Complétez chaque rubrique, puis publiez votre profil."}>
        {lang === "en" ? "Professional space" : "Espace professionnel"}
      </PageTitle>
      <CallRingingCard compact />
      {data.profile && <StatusBar data={data} checklist={checklist} onSaved={load} />}
      {data.profile && (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {isBusinessKind(data.profile.kind) && (
            <Link to={businessSpace(data.profile.kind)} className="card border-gold-400 bg-gold-50 p-4 font-semibold text-brand-900 hover:border-gold-500">
              {data.profile.kind === "restaurant" ? (lang === "en" ? "Orders and menu" : "Commandes et menu") : lang === "en" ? "Listings and requests" : "Annonces et demandes"}
            </Link>
          )}
          <Link to="/demandes?vue=pro" className="card p-4 font-semibold text-brand-800 hover:border-gold-400">{lang === "en" ? "Incoming requests" : "Demandes reçues"}</Link>
          <Link to="/messages" className="card p-4 font-semibold text-brand-800 hover:border-gold-400">{lang === "en" ? "Messages" : "Messages"}</Link>
          <Link to="/pro/revenus" className="card p-4 font-semibold text-brand-800 hover:border-gold-400">{lang === "en" ? "Earnings and commissions" : "Revenus et commissions"}</Link>
          <Link to="/portefeuille" className="card p-4 font-semibold text-brand-800 hover:border-gold-400">{lang === "en" ? "Wallet and withdrawals" : "Portefeuille et retraits"}</Link>
          <Link to="/pro/langues" className="card p-4 font-semibold text-brand-800 hover:border-gold-400">{lang === "en" ? "Language lessons" : "Cours de langue"}</Link>
          <Link to="/entreprise" className="card p-4 font-semibold text-brand-800 hover:border-gold-400">{lang === "en" ? "Company space" : "Espace entreprise"}</Link>
        </div>
      )}
      <ProfileForm key={data.profile?.id ?? "new"} data={data} onSaved={load} />
      {data.profile ? (
        <>
          {!isBusinessKind(data.profile.kind) && <TradesForm data={data} onSaved={load} />}
          <ZonesAndHours data={data} onSaved={load} />
          {!isBusinessKind(data.profile.kind) && <PricesForm data={data} currency={currency} onSaved={load} />}
          <Uploads data={data} onSaved={load} />
        </>
      ) : (
        <Alert kind="info">{lang === "en" ? "Save your profile to unlock the other sections." : "Enregistrez votre profil pour accéder aux autres rubriques."}</Alert>
      )}
    </div>
  );
}
