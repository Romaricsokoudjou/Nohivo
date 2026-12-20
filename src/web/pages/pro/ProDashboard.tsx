import { DeviceFields, deviceComplete } from "../../components/DeviceFields";
import { RefereeForm } from "../../components/RefereeForm";
import { useCallback, useEffect, useMemo, useState } from "react";
import { isBusinessKind } from "../../lib/business";
import { PRO_SIGNUP_PATH } from "../../lib/platform";
import { isClientApp } from "../../lib/space";
import { ProSignupOnWeb } from "../../components/ProSignupOnWeb";
import { Link, Navigate } from "react-router";
import { BadgeCheck, Eye, FileText, Trash2, Upload } from "lucide-react";
import { Alert, Field, PageTitle, Spinner, VerifiedBadge } from "../../components/ui";
import { api, ApiRequestError, fileUrl } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { useNameRules } from "../../lib/names";
import { useCatalog, useCities, useCountries, flag } from "../../lib/ref";
import { SpokenLanguagesPicker } from "../../components/ProFields";
import { ServiceRows, useServiceRows, type ServicePrice } from "../../components/ProServices";
import { MAX_TRADES } from "../../lib/proFile";

interface ProfileData {
  profile: null | {
    id: string; slug: string; displayName: string; kind: string; headline: string | null; bio: string | null;
    yearsExperience: number | null; cityId: string; countryCode: string; workshopAddress: string | null;
    lat: number | null; lng: number | null; travelRadiusKm: number; offersHomeService: boolean; offersWorkshopService: boolean;
    publicPhone: string | null; verificationStatus: "draft" | "pending" | "in_review" | "approved" | "rejected"; rejectionReason: string | null;
    published: boolean; neighborhood: string | null; spokenLanguages: string[];
    refereeName?: string | null; refereePhone?: string | null; refereeEmail?: string | null;
    deviceImei?: string | null; deviceSerial?: string | null;
  };
  account?: { birthDate: string | null; phone: string | null; phoneVerifiedAt: string | null };
  trades?: { tradeId: string; isPrimary: boolean }[];
  serviceAreas?: { cityId: string }[];
  availability?: { weekday: number; start: string; end: string }[];
  prices?: ServicePrice[];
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
    neighborhood: p?.neighborhood ?? "",
    spokenLanguages: p?.spokenLanguages ?? [],
    birthDate: data.account?.birthDate ?? "",
    deviceImei: p?.deviceImei ?? "",
    deviceSerial: p?.deviceSerial ?? "",
  });
  const { msg, run } = useMsg();
  const { reload: reloadNameRules } = useNameRules();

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
        neighborhood: form.neighborhood.trim() || null,
        birthDate: form.birthDate || undefined,
        deviceImei: deviceComplete(form.deviceImei, form.deviceSerial) ? form.deviceImei : undefined,
        deviceSerial: deviceComplete(form.deviceImei, form.deviceSerial) ? form.deviceSerial : undefined,
      }).finally(reloadNameRules);
      onSaved();
    });
  };

  const kinds = ["independent", "artisan", "technician", "company", "car_rental", "real_estate", "restaurant"] as const;

  return (
    <Section title={lang === "en" ? "My professional profile" : "Mon profil professionnel"} msg={msg}>
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        {/* Name and photo are changed in Paramètres › Profil only (Romaric, 2026-12-20). */}
        <Field label={lang === "en" ? "Public name" : "Nom affiché"}>
          <div className="flex items-center gap-2">
            <input className="input" readOnly value={form.displayName} />
            <Link to="/parametres#profil" className="shrink-0 text-sm font-semibold text-brand-700 underline">{lang === "en" ? "Change" : "Changer"}</Link>
          </div>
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
        <Field label={lang === "en" ? "District" : "Quartier"}>
          <input className="input" maxLength={120} value={form.neighborhood} onChange={(e) => setForm({ ...form, neighborhood: e.target.value })} />
        </Field>
        <Field label={lang === "en" ? "Date of birth" : "Date de naissance"} hint={lang === "en" ? "Only seen by the NOHIVO verification team." : "Visible uniquement par l'équipe de vérification NOHIVO."}>
          <input className="input" type="date" max={new Date().toISOString().slice(0, 10)} value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <DeviceFields imei={form.deviceImei} serial={form.deviceSerial} onChange={(v) => setForm({ ...form, deviceImei: v.imei, deviceSerial: v.serial })} />
        </div>
        <div className="sm:col-span-2">
          <Field label={lang === "en" ? "Languages spoken with clients" : "Langues parlées avec vos clients"}>
            <SpokenLanguagesPicker value={form.spokenLanguages} onChange={(v) => setForm({ ...form, spokenLanguages: v })} />
          </Field>
        </div>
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

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= MAX_TRADES ? s : [...s, id]));
  const save = () => run(async () => { await api.put("/me/pro/trades", { trades: selected.map((id) => ({ tradeId: id, isPrimary: id === (primary ?? selected[0]) })) }); onSaved(); });

  return (
    <Section title={lang === "en" ? "My trades (2 at most)" : "Mes métiers (2 maximum)"} msg={msg}>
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
  const { lang } = useI18n();
  const catalog = useCatalog();
  const services = useServiceRows(data.prices ?? [], currency);
  const { msg, run } = useMsg();
  const [problem, setProblem] = useState<string | null>(null);
  const trades = (catalog ?? []).flatMap((c) => c.trades).filter((tr) => data.trades?.some((x) => x.tradeId === tr.id)).map((tr) => ({ id: tr.id, name: tr.name }));
  const save = () => {
    const issue = services.check();
    setProblem(issue);
    if (issue) return;
    run(async () => {
      await api.put("/me/pro/prices", { prices: services.payload() });
      onSaved();
    });
  };
  return (
    <Section title={`${lang === "en" ? "Services and prices" : "Prestations et tarifs"} (${currency})`} msg={msg}>
      <p className="text-sm text-slate-600">
        {lang === "en"
          ? "Each service has its own price, description and conditions. Prices on quote are agreed with the client before the work starts."
          : "Chaque prestation a son prix, sa description et ses conditions. Les prestations sur devis sont chiffrées et acceptées par le client avant le début des travaux."}
      </p>
      <ServiceRows state={services} currency={currency} trades={trades} />
      {problem && <Alert>{problem}</Alert>}
      <div><button className="btn-primary" onClick={save}>{lang === "en" ? "Save my services" : "Enregistrer mes prestations"}</button></div>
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
    identity: ["CNI recto (avec la date du jour et NOHIVO)", "ID card front (with today's date and NOHIVO)"],
    identity_back: ["CNI verso (avec la date du jour et NOHIVO)", "ID card back (with today's date and NOHIVO)"],
    identity_selfie: ["Photo en tenant sa CNI", "Photo holding your ID card"],
    recommendation: ["Preuve ou lettre de recommandation", "Proof or letter of recommendation"],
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
        {data.profile && !["company", "car_rental", "real_estate", "restaurant"].includes(data.profile.kind) && <RefereeForm initial={data.profile} onSaved={onSaved} />}
      </Section>
    </div>
  );
}

/* ---------------- Visibility ---------------- */

/** Publication switch. Clients only see the profile once NOHIVO has approved the account (status on the NOHIVO PRO home). */
function VisibilityBar({ data, onSaved }: { data: ProfileData; onSaved: () => void }) {
  const { lang } = useI18n();
  const p = data.profile!;
  const { msg, run } = useMsg();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const approved = p.verificationStatus === "approved";
  return (
    <section className="card flex flex-col gap-4 p-5 md:flex-row md:items-center md:justify-between">
      <div className="space-y-1 text-sm text-slate-600">
        <p className="flex items-center gap-2 font-semibold text-ink">
          {approved ? <VerifiedBadge /> : <BadgeCheck className="h-5 w-5 text-slate-300" aria-hidden="true" />}
          {!p.published
            ? l("Profil masqué", "Profile hidden")
            : approved ? l("Profil visible des clients", "Profile visible to clients") : l("Profil prêt, visible après approbation de votre compte", "Profile ready, visible once your account is approved")}
        </p>
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Link to={`/p/${p.slug}`} className="btn-outline"><Eye className="h-4 w-4" />{l("Voir ma page", "View my page")}</Link>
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
  const load = useCallback(() => api.get<ProfileData>("/me/pro").then(setData), []);
  useEffect(() => { load(); }, [load]);

  if (!data) return <Spinner />;
  // New professional profiles are not created in the clients' app; NOHIVO WORKERS and the website guide them step by step.
  if (!data.profile && isClientApp()) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10">
        <ProSignupOnWeb />
      </div>
    );
  }
  if (!data.profile) return <Navigate to={PRO_SIGNUP_PATH} replace />;
  const currency = countries.find((c) => c.code === data.profile?.countryCode)?.currencyCode ?? "XAF";

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-10">
      <PageTitle sub={lang === "en" ? "Profile, services, prices, areas, hours and documents." : "Profil, prestations, tarifs, zones, horaires et documents."}>
        {lang === "en" ? "My profile" : "Mon profil"}
      </PageTitle>
      {data.profile && <VisibilityBar data={data} onSaved={load} />}
      <ProfileForm key={data.profile?.id ?? "new"} data={data} onSaved={load} />
      {data.profile ? (
        <>
          {!isBusinessKind(data.profile.kind) && <TradesForm data={data} onSaved={load} />}
          <ZonesAndHours data={data} onSaved={load} />
          {!isBusinessKind(data.profile.kind) && <PricesForm key={(data.prices ?? []).map((p) => p.id).join()} data={data} currency={currency} onSaved={load} />}
          <Uploads data={data} onSaved={load} />
        </>
      ) : (
        <Alert kind="info">{lang === "en" ? "Save your profile to unlock the other sections." : "Enregistrez votre profil pour accéder aux autres rubriques."}</Alert>
      )}
    </div>
  );
}
