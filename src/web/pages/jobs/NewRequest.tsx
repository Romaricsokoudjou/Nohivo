import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, ImagePlus, MapPin, X } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useCities } from "../../lib/ref";
import { L, useAction } from "../../lib/jobs";

interface ProSummary {
  slug: string; displayName: string; cityId: string; countryCode: string;
  offersHome: boolean; offersWorkshop: boolean; workshopAddress: string | null;
  trades: { id: string; name: string; isPrimary: boolean }[];
}

export function NewRequestPage() {
  const { slug } = useParams();
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [pro, setPro] = useState<ProSummary | null>(null);
  const [loadError, setLoadError] = useState("");
  const cities = useCities(pro?.countryCode);
  const { msg, busy, run } = useAction();
  const [photos, setPhotos] = useState<File[]>([]);
  const [form, setForm] = useState({
    tradeId: "",
    location: "at_home" as "at_home" | "at_workshop",
    cityId: "",
    address: "",
    title: "",
    description: "",
    wantsQuote: false,
    preferredDate: "",
    preferredTime: "",
  });
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const sharePosition = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setPoint({ lat: p.coords.latitude, lng: p.coords.longitude }); setLocating(false); },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  useEffect(() => {
    api.get<{ pro: ProSummary }>(`/pros/${slug}?lang=${lang}`)
      .then(({ pro }) => {
        setPro(pro);
        setForm((f) => ({
          ...f,
          tradeId: f.tradeId || (pro.trades.find((t) => t.isPrimary) ?? pro.trades[0])?.id || "",
          location: pro.offersHome ? "at_home" : "at_workshop",
          cityId: f.cityId || pro.cityId,
        }));
      })
      .catch((e) => setLoadError(errorText(e.code)));
  }, [slug, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (user?.cityId && cities.some((c) => c.id === user.cityId)) setForm((f) => ({ ...f, cityId: user.cityId! }));
  }, [cities, user?.cityId]);

  if (loadError) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{loadError}</Alert></div>;
  if (!pro) return <Spinner />;

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const today = new Date().toISOString().slice(0, 10);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const r = await api.post<{ request: { id: string } }>("/requests", {
        proSlug: pro.slug,
        tradeId: form.tradeId,
        location: form.location,
        cityId: form.cityId,
        address: form.address || undefined,
        title: form.title,
        description: form.description,
        wantsQuote: form.wantsQuote,
        preferredDate: form.preferredDate || undefined,
        preferredTime: form.preferredTime || undefined,
        ...(form.location === "at_home" && point ? point : {}),
      });
      for (const file of photos) {
        const fd = new FormData();
        fd.append("file", file);
        await api.post(`/requests/${r.request.id}/photos`, fd).catch(() => null);
      }
      navigate(`/demandes/${r.request.id}`);
    });
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <Link to={`/p/${pro.slug}`} className="mb-4 inline-flex items-center gap-1 text-sm text-brand-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />{pro.displayName}
      </Link>
      <PageTitle sub={l("Décrivez votre besoin : le professionnel vous répond avec un rendez-vous ou un devis.", "Describe what you need: the professional replies with an appointment or a quote.")}>
        {l("Demander une intervention", "Request a service")}
      </PageTitle>
      <form onSubmit={submit} className="card space-y-5 p-6">
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <Field label={l("Service", "Service")}>
          <select className="input" value={form.tradeId} onChange={(e) => set("tradeId", e.target.value)} required>
            {pro.trades.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>

        <fieldset>
          <legend className="label">{l("Où ?", "Where?")}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {pro.offersHome && (
              <label className={`card flex cursor-pointer items-center gap-3 p-3 ${form.location === "at_home" ? "ring-2 ring-brand-600" : ""}`}>
                <input type="radio" name="loc" checked={form.location === "at_home"} onChange={() => set("location", "at_home")} />
                <span className="text-sm">{l("Chez moi (à domicile)", "At my place")}</span>
              </label>
            )}
            {pro.offersWorkshop && (
              <label className={`card flex cursor-pointer items-center gap-3 p-3 ${form.location === "at_workshop" ? "ring-2 ring-brand-600" : ""}`}>
                <input type="radio" name="loc" checked={form.location === "at_workshop"} onChange={() => set("location", "at_workshop")} />
                <span className="text-sm">{l("Je me rends à l'atelier", "I go to the workshop")}</span>
              </label>
            )}
          </div>
          {form.location === "at_workshop" && pro.workshopAddress && <p className="mt-2 text-xs text-slate-500">{pro.workshopAddress}</p>}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={l("Ville", "City")}>
            <select className="input" value={form.cityId} onChange={(e) => set("cityId", e.target.value)} required>
              {cities.map((c) => <option key={c.id} value={c.id}>{c.name}{c.launched === false ? (lang === "en" ? " (coming soon)" : " (bientôt)") : ""}</option>)}
            </select>
          </Field>
          {form.location === "at_home" && (
            <Field label={l("Adresse ou quartier", "Address or area")}>
              <input className="input" value={form.address} onChange={(e) => set("address", e.target.value)} maxLength={255} required
                placeholder={l("Ex. Bonapriso, près de la pharmacie", "e.g. Bonapriso, near the pharmacy")} />
              {"geolocation" in navigator && (
                <button type="button" className="mt-2 inline-flex items-center gap-1 text-sm text-brand-700 underline" onClick={sharePosition} disabled={locating}>
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                  {point ? l("Position partagée : le professionnel verra l'itinéraire", "Position shared: the professional will see the route")
                    : locating ? l("Localisation...", "Locating...") : l("Partager ma position exacte (facultatif)", "Share my exact position (optional)")}
                </button>
              )}
            </Field>
          )}
        </div>

        <Field label={l("Objet", "Subject")}>
          <input className="input" value={form.title} onChange={(e) => set("title", e.target.value)} minLength={3} maxLength={160} required
            placeholder={l("Ex. Panne de courant dans la cuisine", "e.g. Power cut in the kitchen")} />
        </Field>
        <Field label={l("Description", "Description")} hint={l("Plus vous êtes précis, plus la réponse sera juste.", "The more precise you are, the better the answer.")}>
          <textarea className="input min-h-32" value={form.description} onChange={(e) => set("description", e.target.value)} minLength={10} maxLength={4000} required />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={l("Date souhaitée (facultatif)", "Preferred date (optional)")}>
            <input type="date" className="input" min={today} value={form.preferredDate} onChange={(e) => set("preferredDate", e.target.value)} />
          </Field>
          <Field label={l("Moment souhaité (facultatif)", "Preferred time (optional)")}>
            <input className="input" maxLength={40} value={form.preferredTime} onChange={(e) => set("preferredTime", e.target.value)}
              placeholder={l("Ex. matin, après 17 h", "e.g. morning, after 5 pm")} />
          </Field>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.wantsQuote} onChange={(e) => set("wantsQuote", e.target.checked)} />
          {l("Je souhaite recevoir un devis avant toute intervention", "I want a quote before any work")}
        </label>

        <div>
          <span className="label">{l("Photos (facultatif, 5 maximum)", "Photos (optional, up to 5)")}</span>
          <div className="flex flex-wrap gap-3">
            {photos.map((f, i) => (
              <div key={i} className="relative">
                <img src={URL.createObjectURL(f)} alt="" className="h-20 w-20 rounded-lg object-cover" />
                <button type="button" className="absolute -right-2 -top-2 rounded-full bg-white p-1 shadow" aria-label={l("Retirer", "Remove")}
                  onClick={() => setPhotos(photos.filter((_, j) => j !== i))}>
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            ))}
            {photos.length < 5 && (
              <label className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-lg border-2 border-dashed border-slate-300 text-slate-500 hover:border-brand-500">
                <ImagePlus className="h-6 w-6" aria-hidden="true" />
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) setPhotos([...photos, f]); e.target.value = ""; }} />
              </label>
            )}
          </div>
        </div>

        <button className="btn-primary w-full" disabled={busy}>{busy ? l("Envoi...", "Sending...") : l("Envoyer la demande", "Send the request")}</button>
        <p className="text-center text-xs text-slate-500">{l("Gratuit pour les clients. Vous ne payez que le professionnel.", "Free for clients. You only pay the professional.")}</p>
      </form>
    </div>
  );
}
