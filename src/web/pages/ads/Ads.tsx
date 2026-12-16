import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, ImagePlus, Plus } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { api, ApiRequestError, fileUrl, formatMoney, toMinor } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useCities } from "../../lib/ref";
import { shrinkImage } from "../../lib/images";
import { PLACEMENT_LABEL, STATUS_LABEL, type Campaign, type Placement } from "../../lib/ads";

type Rate = { country: string; name: string; currency: string; click: number; views: number; homeDay: number };
type Options = {
  rates: Rate[];
  interests: { code: string; label: string }[];
  wallets: { currency: string; balance: number }[];
  defaultLink: string;
  canAdvertise: boolean;
  minAudience: number;
};

const ERRORS: Record<string, [string, string]> = {
  insufficient_funds: ["Le solde du portefeuille ne suffit pas. Rechargez-le d'abord.", "Your wallet balance is too low. Top it up first."],
  audience_too_small: ["Pas assez de personnes avec ces centres d'intérêt. Retirez des intérêts ou des villes.", "Not enough people with these interests. Remove interests or cities."],
  budget_too_small: ["Le budget par jour est trop petit.", "The budget per day is too small."],
  city_required: ["Choisissez au moins une ville.", "Choose at least one city."],
  invalid_link: ["Le lien doit être une page NOHIVO ou un site en https://.", "The link must be a NOHIVO page or an https:// website."],
  email_not_verified: ["Vérifiez d'abord votre e-mail dans Paramètres.", "Verify your e-mail in Settings first."],
  ads_country_closed: ["La publicité n'est pas encore ouverte dans ce pays.", "Advertising is not open in this country yet."],
  file_too_large: ["La photo est trop lourde.", "The photo is too large."],
  image_type_not_allowed: ["Ce type de photo n'est pas accepté.", "This photo type is not accepted."],
};

function useL() {
  const { lang } = useI18n();
  return { lang, l: (fr: string, en: string) => (lang === "en" ? en : fr) };
}

/** The dark NOHIVO ADS frame of the advertiser space. */
function AdsShell({ back, right, children }: { back?: string; right?: ReactNode; children: ReactNode }) {
  const { l } = useL();
  return (
    <div className="min-h-[calc(100vh-4rem)] bg-ivory">
      <div className="bg-anthracite text-white">
        <div className="mx-auto flex h-16 max-w-xl items-center gap-2 px-4">
          {back && (
            <Link to={back} aria-label={l("Retour", "Back")} className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10">
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </Link>
          )}
          <span className="flex-1 font-display text-xl font-extrabold">NOHIVO <span className="text-gold-400">ADS</span></span>
          {right}
        </div>
      </div>
      <div className="mx-auto max-w-xl px-4 py-5">{children}</div>
    </div>
  );
}

const statusTone: Record<Campaign["status"], string> = {
  pending: "bg-gold-100 text-gold-700",
  active: "bg-ride-500 text-white",
  paused: "bg-slate-200 text-slate-700",
  rejected: "bg-red-100 text-red-700",
  ended: "bg-slate-100 text-slate-600",
};

function StatusPill({ status }: { status: Campaign["status"] }) {
  const { lang } = useL();
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${statusTone[status]}`}>{STATUS_LABEL[status][lang === "en" ? 1 : 0]}</span>;
}

/** /ads: my ads. */
export function AdsHomePage() {
  const { lang, l } = useL();
  const [rows, setRows] = useState<Campaign[] | null>(null);
  useEffect(() => { api.get<{ campaigns: Campaign[] }>("/me/ads/campaigns").then((r) => setRows(r.campaigns)).catch(() => setRows([])); }, []);
  return (
    <AdsShell back="/compte" right={<Link to="/ads/nouvelle" className="btn-gold h-10 rounded-xl px-3"><Plus className="h-4 w-4" aria-hidden="true" />{l("Nouvelle pub", "New ad")}</Link>}>
      <h1 className="mb-4 font-display text-2xl font-bold text-ink">{l("Mes pubs", "My ads")}</h1>
      {!rows && <Spinner />}
      {rows?.length === 0 && (
        <div className="card p-6 text-center">
          <p className="text-slate-600">{l("Aucune pub pour l'instant.", "No ads yet.")}</p>
          <Link to="/ads/nouvelle" className="btn-primary mt-4 h-11 rounded-xl px-5">{l("Créer ma première pub", "Create my first ad")}</Link>
        </div>
      )}
      <div className="space-y-3">
        {rows?.map((c) => (
          <Link key={c.id} to={`/ads/${c.id}`} className="card flex items-center gap-3 p-4 hover:border-brand-700">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-bold text-ink">{c.title}</span>
              <span className="text-sm text-slate-500">
                {PLACEMENT_LABEL[c.placement][lang === "en" ? 1 : 0]} · {c.impressions} {l("affichages", "views")} · {c.clicks} {l("clics", "clicks")}
              </span>
            </span>
            <StatusPill status={c.status} />
          </Link>
        ))}
      </div>
    </AdsShell>
  );
}

/** /ads/nouvelle: where, who, budget, then pay from the wallet. NOHIVO checks the ad before it runs. */
export function NewAdPage() {
  const { lang, l } = useL();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [o, setO] = useState<Options | null>(null);
  const [placement, setPlacement] = useState<Placement>("search");
  const [country, setCountry] = useState("");
  const [cityIds, setCityIds] = useState<string[]>([]);
  const [interests, setInterests] = useState<string[]>([]);
  const [keywords, setKeywords] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [daily, setDaily] = useState("");
  const [days, setDays] = useState("7");
  const [reach, setReach] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cities = useCities(country || null);

  useEffect(() => {
    api.get<Options>("/me/ads/options").then((r) => {
      setO(r);
      setCountry(r.rates[0]?.country ?? "");
      setLink(r.defaultLink);
    }).catch(() => setO(null));
  }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => { setCityIds((ids) => (user?.cityId && !ids.length && country === user.countryCode ? [user.cityId] : ids.filter((id) => cities.some((c) => c.id === id)))); }, [cities, country, user]);
  useEffect(() => {
    if (!country) return;
    const t = window.setTimeout(() => {
      api.post<{ audience: number }>("/me/ads/estimate", { country, cityIds, interests }).then((r) => setReach(r.audience)).catch(() => setReach(null));
    }, 400);
    return () => window.clearTimeout(t);
  }, [country, cityIds, interests]);

  const rate = o?.rates.find((r) => r.country === country);
  const currency = rate?.currency ?? "XAF";
  const unit = !rate ? 0 : placement === "search" ? rate.click : placement === "feed" ? rate.views : rate.homeDay;
  const minDaily = placement === "search" ? unit * 20 : placement === "feed" ? unit * 2 : unit;
  const dailyMinor = placement === "home" ? unit * cityIds.length : toMinor(Number(daily.replace(/\s/g, "").replace(",", ".")) || 0, currency);
  const nDays = Math.min(90, Math.max(1, Math.round(Number(days) || 0)));
  const total = dailyMinor * nDays;
  const balance = o?.wallets.find((w) => w.currency === currency)?.balance ?? 0;
  const money = (m: number) => formatMoney(m, currency, lang);
  const expected = useMemo(() => {
    if (!unit || !dailyMinor) return null;
    if (placement === "search") return l(`jusqu'à ${Math.floor(total / unit)} clics`, `up to ${Math.floor(total / unit)} clicks`);
    if (placement === "feed") return l(`environ ${new Intl.NumberFormat("fr-FR").format(Math.floor((total / unit) * 1000))} affichages`, `about ${new Intl.NumberFormat("en-US").format(Math.floor((total / unit) * 1000))} views`);
    return null;
  }, [unit, dailyMinor, total, placement, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!o) return <AdsShell back="/ads"><Spinner /></AdsShell>;
  if (!o.canAdvertise) {
    return (
      <AdsShell back="/ads">
        <Alert kind="info">{l("Vérifiez d'abord votre e-mail pour créer une pub.", "Verify your e-mail first to create an ad.")}</Alert>
        <Link to="/parametres#email" className="btn-primary mt-4 h-11 rounded-xl px-5">{l("Vérifier mon e-mail", "Verify my e-mail")}</Link>
      </AdsShell>
    );
  }
  if (!o.rates.length) return <AdsShell back="/ads"><Alert kind="info">{ERRORS.ads_country_closed[lang === "en" ? 1 : 0]}</Alert></AdsShell>;

  const toggle = (list: string[], set: (v: string[]) => void, v: string, max: number) =>
    set(list.includes(v) ? list.filter((x) => x !== v) : list.length >= max ? list : [...list, v]);
  const tooSmall = interests.length > 0 && reach !== null && reach < o.minAudience;
  const canPay = title.trim().length >= 3 && !!rate && dailyMinor >= minDaily && (placement !== "home" || cityIds.length > 0) && total <= balance && !tooSmall;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canPay) return;
    setBusy(true);
    setError("");
    const form = new FormData();
    form.set("data", JSON.stringify({
      placement, title: title.trim(), body: body.trim() || null, link: link.trim() || null, country, cityIds, interests,
      keywords: placement === "search" ? keywords.split(",").map((k) => k.trim()).filter(Boolean) : [],
      dailyBudget: placement === "home" ? undefined : dailyMinor, days: nDays,
    }));
    if (file && placement !== "search") form.set("file", await shrinkImage(file, 1600, 1600));
    try {
      const r = await api.post<{ id: string }>("/me/ads/campaigns", form);
      navigate(`/ads/${r.id}`, { replace: true });
    } catch (err) {
      const code = err instanceof ApiRequestError ? err.code : "";
      setError(ERRORS[code]?.[lang === "en" ? 1 : 0] ?? l("Une erreur est survenue.", "An error occurred."));
      setBusy(false);
    }
  };

  const section = "text-xs font-bold uppercase tracking-wider text-slate-500";
  const chip = (on: boolean) => `min-h-10 rounded-full px-3.5 text-sm ${on ? "bg-brand-700 font-bold text-white" : "border border-slate-300 bg-white font-semibold text-ink"}`;
  const places: { id: Placement; label: string; sub: string }[] = [
    { id: "home", label: l("Accueil", "Home"), sub: l("au jour", "per day") },
    { id: "feed", label: l("Fil", "Feed"), sub: l("1 000 vues", "1,000 views") },
    { id: "search", label: l("Recherche", "Search"), sub: l("au clic", "per click") },
  ];

  return (
    <AdsShell back="/ads">
      <form onSubmit={submit} className="space-y-6">
        <section className="space-y-2">
          <h2 className={section}>1. {l("Où", "Where")}</h2>
          <div className="grid grid-cols-3 gap-2">
            {places.map((p) => (
              <button key={p.id} type="button" onClick={() => setPlacement(p.id)} aria-pressed={placement === p.id}
                className={`flex min-h-16 flex-col items-center justify-center rounded-2xl border px-2 ${placement === p.id ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white text-ink"}`}>
                <span className="text-sm font-bold">{p.label}</span>
                <span className={`text-xs ${placement === p.id ? "text-gold-200" : "text-slate-500"}`}>{p.sub}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="card space-y-3 p-4">
          <h2 className={section}>2. {l("Message", "Message")}</h2>
          <Field label={l("Titre", "Title")}><input className="input" maxLength={70} value={title} onChange={(e) => setTitle(e.target.value)} required /></Field>
          <Field label={l("Texte", "Text")}><textarea className="input" rows={2} maxLength={160} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          {placement !== "search" && (
            <div>
              <label className="btn-outline h-11 cursor-pointer rounded-xl">
                <ImagePlus className="h-4 w-4" aria-hidden="true" />{file ? l("Changer la photo", "Change the photo") : l("Ajouter une photo", "Add a photo")}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setPreview(URL.createObjectURL(f)); } }} />
              </label>
              {preview && <img src={preview} alt="" className="mt-3 max-h-48 w-full rounded-2xl object-cover" />}
            </div>
          )}
          <Field label={l("Lien", "Link")}><input className="input" maxLength={300} value={link} onChange={(e) => setLink(e.target.value)} /></Field>
        </section>

        <section className="card space-y-3 p-4">
          <h2 className={section}>3. {l("Qui", "Who")}</h2>
          <Field label={l("Pays", "Country")}>
            <select className="input" value={country} onChange={(e) => { setCountry(e.target.value); setCityIds([]); }}>
              {o.rates.map((r) => <option key={r.country} value={r.country}>{r.name}</option>)}
            </select>
          </Field>
          <div>
            <p className="mb-1.5 text-sm font-medium text-ink">{placement === "home" ? l("Villes", "Cities") : l("Villes (toutes si aucune)", "Cities (all if none)")}</p>
            <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
              {cities.map((c) => <button key={c.id} type="button" className={chip(cityIds.includes(c.id))} onClick={() => toggle(cityIds, setCityIds, c.id, 10)}>{c.name}</button>)}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium text-ink">{l("Centres d'intérêt (5 au plus)", "Interests (5 at most)")}</p>
            <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">
              {o.interests.map((i) => <button key={i.code} type="button" className={chip(interests.includes(i.code))} onClick={() => toggle(interests, setInterests, i.code, 5)}>{i.label}</button>)}
            </div>
          </div>
          {placement === "search" && (
            <Field label={l("Mots cherchés, séparés par des virgules", "Searched words, separated by commas")}>
              <input className="input" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder={l("plombier, fuite d'eau", "plumber, water leak")} />
            </Field>
          )}
          {reach !== null && (
            <div className={`flex items-center justify-between rounded-xl px-4 py-3 text-sm ${tooSmall ? "bg-red-50 text-red-800" : "bg-brand-100 text-brand-900"}`}>
              <span>{l("Audience estimée", "Estimated audience")}</span>
              <span className="font-extrabold">{new Intl.NumberFormat(lang === "en" ? "en-US" : "fr-FR").format(reach)} {l("personnes", "people")}</span>
            </div>
          )}
          {tooSmall && <p className="text-sm text-red-700">{ERRORS.audience_too_small[lang === "en" ? 1 : 0]}</p>}
        </section>

        <section className="card space-y-3 p-4">
          <h2 className={section}>4. {l("Budget", "Budget")}</h2>
          <div className="grid grid-cols-2 gap-3">
            {placement === "home"
              ? <Field label={l("Par jour", "Per day")}><input className="input" readOnly value={money(dailyMinor)} /></Field>
              : <Field label={l("Par jour", "Per day")}><input className="input" inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value)} placeholder={money(minDaily)} /></Field>}
            <Field label={l("Durée en jours", "Days")}><input className="input" type="number" min={1} max={90} value={days} onChange={(e) => setDays(e.target.value)} /></Field>
          </div>
          <div className="space-y-1 text-sm">
            <div className="flex justify-between"><span className="text-slate-500">
              {placement === "search" ? l("Prix du clic", "Price per click") : placement === "feed" ? l("Prix des 1 000 affichages", "Price per 1,000 views") : l("Prix du jour par ville", "Price per day per city")}
            </span><span className="font-bold">{money(unit)}</span></div>
            {placement !== "home" && <div className="flex justify-between"><span className="text-slate-500">{l("Minimum par jour", "Minimum per day")}</span><span className="font-bold">{money(minDaily)}</span></div>}
            {expected && <div className="flex justify-between"><span className="text-slate-500">{l("Résultat attendu", "Expected")}</span><span className="font-bold">{expected}</span></div>}
          </div>
        </section>

        {error && <Alert>{error}</Alert>}
        <button type="submit" disabled={!canPay || busy} className="btn-primary h-14 w-full rounded-2xl text-base font-extrabold">
          {l(`Payer ${money(total)}`, `Pay ${money(total)}`)}
        </button>
        <p className="text-center text-sm text-slate-500">
          {l("Portefeuille NOHIVO · solde", "NOHIVO wallet · balance")} {money(balance)}
          {total > balance && <> · <Link to="/portefeuille" className="font-semibold text-brand-700 underline">{l("Recharger", "Top up")}</Link></>}
        </p>
      </form>
    </AdsShell>
  );
}

/** /ads/:id: views, clicks, money spent and left, day by day; pause, add days, stop. */
export function AdDetailPage() {
  const { id = "" } = useParams();
  const { lang, l } = useL();
  const [data, setData] = useState<{ campaign: Campaign; days: { day: string; impressions: number; clicks: number; spent: number }[] } | null | false>(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState("7");
  const [error, setError] = useState("");
  const load = () => api.get<NonNullable<typeof data>>(`/me/ads/campaigns/${id}`).then(setData).catch(() => setData(false));
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (data === null) return <AdsShell back="/ads"><Spinner /></AdsShell>;
  if (data === false) return <AdsShell back="/ads"><Alert>{l("Pub introuvable.", "Ad not found.")}</Alert></AdsShell>;
  const c = data.campaign;
  const money = (m: number) => formatMoney(m, c.currency, lang);
  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    setError("");
    try { await api.post(`/me/ads/campaigns/${id}/${path}`, body); await load(); } catch (err) {
      const code = err instanceof ApiRequestError ? err.code : "";
      setError(ERRORS[code]?.[lang === "en" ? 1 : 0] ?? l("Une erreur est survenue.", "An error occurred."));
    } finally { setBusy(false); }
  };
  const used = c.reserved ? Math.min(100, Math.round((c.spent / c.reserved) * 100)) : 0;
  const dayText = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR", { weekday: "short", day: "numeric" });
  const img = fileUrl(c.imageKey);
  const open = ["active", "paused"].includes(c.status);

  return (
    <AdsShell back="/ads">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold text-ink">{c.title}</h1>
          <p className="text-sm text-slate-500">
            {PLACEMENT_LABEL[c.placement][lang === "en" ? 1 : 0]}{c.cities.length ? ` · ${c.cities.join(", ")}` : ""}
            {c.endsAt && open ? ` · ${l("jusqu'au", "until")} ${new Date(c.endsAt).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "long" })}` : ""}
          </p>
        </div>
        <StatusPill status={c.status} />
      </div>
      {c.status === "pending" && <Alert kind="info">{l("NOHIVO vérifie votre pub avant de la diffuser.", "NOHIVO checks your ad before it runs.")}</Alert>}
      {c.status === "rejected" && c.rejectReason && <Alert>{c.rejectReason}</Alert>}
      {img && <img src={img} alt="" className="my-3 max-h-48 w-full rounded-2xl object-cover" />}

      <div className="mt-3 grid grid-cols-3 gap-2">
        {[[c.impressions, l("affichages", "views")], [c.clicks, l("clics", "clicks")], [c.impressions ? `${((c.clicks / c.impressions) * 100).toFixed(1)} %` : "–", l("de clics", "click rate")]].map(([v, k]) => (
          <div key={String(k)} className="card p-3"><div className="text-xl font-extrabold text-ink">{v}</div><div className="text-xs text-slate-500">{k}</div></div>
        ))}
      </div>

      <div className="card mt-3 space-y-2 p-4 text-sm">
        <div className="flex justify-between"><span className="text-slate-500">{l("Dépensé", "Spent")}</span><span className="font-extrabold">{money(c.spent)}</span></div>
        <div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-700" style={{ width: `${used}%` }} /></div>
        <div className="flex justify-between"><span className="text-slate-500">{open || c.status === "pending" ? l("Reste réservé", "Still reserved") : l("Rendu au portefeuille", "Returned to the wallet")}</span>
          <span className="font-bold">{money(open || c.status === "pending" ? Math.max(0, c.reserved - c.spent) : c.refunded)}</span></div>
      </div>

      {data.days.length > 0 && (
        <section className="mt-5">
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">{l("Par jour", "Per day")}</h2>
          <div className="card divide-y divide-slate-100 px-4">
            {data.days.map((d) => (
              <div key={d.day} className="grid grid-cols-3 py-2.5 text-sm">
                <span>{dayText(d.day)}</span>
                <span className="text-center">{c.pricing === "click" ? `${d.clicks} ${l("clics", "clicks")}` : `${d.impressions} ${l("vues", "views")}`}</span>
                <span className="text-right font-bold">{money(d.spent)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
      {open && (
        <div className="mt-5 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {c.status === "active"
              ? <button type="button" disabled={busy} onClick={() => act("pause")} className="btn-outline h-12 rounded-xl">{l("Mettre en pause", "Pause")}</button>
              : <button type="button" disabled={busy} onClick={() => act("resume")} className="btn-primary h-12 rounded-xl">{l("Reprendre", "Resume")}</button>}
            <button type="button" disabled={busy} onClick={() => { if (window.confirm(l("Arrêter cette pub pour de bon ? Le budget non utilisé revient dans votre portefeuille.", "Stop this ad for good? The unused budget goes back to your wallet."))) void act("stop"); }} className="btn-outline h-12 rounded-xl text-red-700">{l("Arrêter", "Stop")}</button>
          </div>
          <div className="card flex items-end gap-2 p-3">
            <Field label={l("Ajouter des jours", "Add days")}><input className="input" type="number" min={1} max={90} value={more} onChange={(e) => setMore(e.target.value)} /></Field>
            <button type="button" disabled={busy || !(Number(more) > 0)} onClick={() => act("extend", { days: Math.round(Number(more)) })} className="btn-primary h-11 shrink-0 rounded-xl px-4">
              {l(`Prolonger · ${money(c.daily * Math.max(0, Math.round(Number(more) || 0)))}`, `Extend · ${money(c.daily * Math.max(0, Math.round(Number(more) || 0)))}`)}
            </button>
          </div>
        </div>
      )}
      {c.status === "pending" && (
        <button type="button" disabled={busy} onClick={() => act("stop")} className="btn-outline mt-5 h-12 w-full rounded-xl text-red-700">{l("Annuler et être remboursé", "Cancel and get refunded")}</button>
      )}
    </AdsShell>
  );
}
