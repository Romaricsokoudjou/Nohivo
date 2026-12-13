import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { CalendarPlus, Clock, Flag, House, MapPin, MessageCircle, Mic, Phone, Video, Wrench } from "lucide-react";
import { Avatar } from "../components/ProCard";
import { ProfileBanner } from "../components/ProfileBanner";
import { Alert, Rating, Spinner, Stars, VerifiedBadge, BlueCheck } from "../components/ui";
import { api, fileUrl, formatMoney } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { L, useAction } from "../lib/jobs";
import { ProLessons } from "./lessons/Languages";
import { ProShop } from "./shop/Shop";
import { spokenLanguageName } from "../components/ProFields";
import { useCountries } from "../lib/ref";

interface ProDetail {
  id: string; slug: string; displayName: string; headline: string | null; bio: string | null; kind: string;
  yearsExperience: number | null; workshopAddress: string | null; neighborhood?: string | null; spokenLanguages?: string[]; travelRadiusKm: number; offersHome: boolean; offersWorkshop: boolean;
  publicPhone: string | null; verified: boolean; blueBadge: boolean; ratingAvg: number; ratingCount: number; completedJobs: number;
  avatarKey: string | null; bannerKey: string | null; memberSince: string; city: string; country: string; lat: number | null; lng: number | null;
  companyName: string | null; published: boolean; isOwner: boolean;
  trades: { id: string; name: string; isPrimary: boolean }[];
  serviceAreas: { id: string; name: string }[];
  availability: { weekday: number; start: string; end: string }[];
  prices: { id: string; label: string; unit: string; amountMinor: number | null; currency: string; description?: string | null; conditions?: string | null; approx?: { amountMinor: number; currency: string } }[];
  photos: { id: string; objectKey: string; caption: string | null }[];
  branches: { id: string; name: string; city: string; address: string; phone: string | null; isWorkshop: boolean }[];
  reviews: { id: string; rating: number; comment: string | null; proReply: string | null; createdAt: string; author: string; authorBlueBadge: boolean }[];
}

export function ProProfilePage() {
  const { slug } = useParams();
  const { t, lang, errorText } = useI18n();
  const [pro, setPro] = useState<ProDetail | null>(null);
  const [error, setError] = useState("");
  const { user } = useAuth();
  const navigate = useNavigate();
  const action = useAction();
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState("fake_profile");
  const [reportDetails, setReportDetails] = useState("");
  const l = L(lang);

  // A visitor from another country also sees prices converted into their own currency (approximate).
  const countries = useCountries();
  const myCurrency = user ? countries.find((c) => c.code === user.countryCode)?.currencyCode : undefined;
  useEffect(() => {
    if (user && !countries.length) return;
    api.get<{ pro: ProDetail }>(`/pros/${slug}?lang=${lang}${myCurrency ? `&currency=${myCurrency}` : ""}`).then((r) => setPro(r.pro)).catch((e) => setError(e.status === 404 ? t("notFound") : errorText(e.code)));
  }, [slug, lang, myCurrency, user, countries.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (!pro) return <Spinner />;

  const banner = fileUrl(pro.bannerKey);
  const days = t("days").split(",");
  const dateFmt = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "fr-FR", { month: "long", year: "numeric" });

  /** Opens the conversation with this professional, then calls, records or writes there. */
  const openChat = (suffix: string) => {
    if (!user) return navigate(`/connexion?next=${encodeURIComponent(`/p/${pro.slug}`)}`);
    action.run(async () => {
      const r = await api.post<{ conversation: { id: string } }>("/conversations", { proSlug: pro.slug });
      navigate(`/messages/${r.conversation.id}${suffix}`);
    });
  };

  return (
    <div className="bg-ivory pb-16">
      <div className="bg-brand-900 bg-[radial-gradient(ellipse_at_top_right,rgba(207,170,92,0.18),transparent_55%)]">
        {banner && <ProfileBanner src={banner} blend="from-brand-900" />}
        <div className={banner
          ? "relative mx-auto -mt-14 flex max-w-5xl flex-col items-center gap-4 px-4 pb-10 text-center sm:-mt-16 sm:flex-row sm:items-end sm:gap-6 sm:text-left"
          : "mx-auto flex max-w-5xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-center"}>
          <Avatar name={pro.displayName} src={fileUrl(pro.avatarKey)} size={banner ? "h-28 w-28 text-3xl sm:h-32 sm:w-32" : "h-24 w-24 text-2xl"} />
          <div className="text-white">
            <div className={`flex flex-wrap items-center gap-2 ${banner ? "justify-center sm:justify-start" : ""}`}>
              <h1 className="font-display font-bold text-3xl text-white sm:text-4xl">{pro.displayName}</h1>
              {pro.blueBadge && <BlueCheck className="h-7 w-7" />}
              {pro.verified && <VerifiedBadge />}
            </div>
            {pro.headline && <p className="mt-1 text-brand-100">{pro.headline}</p>}
            <div className={`mt-3 flex flex-wrap items-center gap-4 text-sm text-brand-100 ${banner ? "justify-center sm:justify-start" : ""}`}>
              <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4 text-gold-400" aria-hidden="true" />{pro.city}, {pro.country}</span>
              <span>{t(`pro.kind.${pro.kind}` as "pro.kind.artisan")}{pro.companyName ? ` · ${pro.companyName}` : ""}</span>
              <span className="rounded-lg bg-white/10 px-2 py-0.5"><Rating value={pro.ratingAvg} count={pro.ratingCount} /></span>
            </div>
          </div>
        </div>
      </div>

      {!pro.published && (
        <div className="mx-auto mt-6 max-w-5xl px-4">
          <Alert kind="info">{lang === "en" ? "This profile is not published yet. Only you can see it." : "Ce profil n'est pas encore publié. Vous seul pouvez le voir."}</Alert>
        </div>
      )}

      <div className="mx-auto mt-8 grid max-w-5xl gap-6 px-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <section className="card p-6">
            <h2 className="font-display font-bold text-lg text-ink">{t("pro.about")}</h2>
            <p className="mt-3 whitespace-pre-line text-sm text-slate-700">{pro.bio || "-"}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {pro.trades.map((tr) => (
                <span key={tr.id} className={`badge ${tr.isPrimary ? "bg-brand-700 text-white" : "bg-brand-50 text-brand-700"}`}>{tr.name}</span>
              ))}
            </div>
          </section>

          <ProLessons slug={pro.slug} isOwner={pro.isOwner} />

          <ProShop slug={pro.slug} />

          {pro.prices.length > 0 && (
            <section className="card p-6">
              <h2 className="font-display font-bold text-lg text-ink">{t("pro.prices")}</h2>
              <ul className="mt-3 divide-y divide-slate-100">
                {pro.prices.map((p) => (
                  <li key={p.id} className="py-3 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <span className="font-medium text-ink">{p.label}</span>
                      <span className="shrink-0 text-right font-semibold text-brand-700">
                        {p.unit === "on_quote"
                          ? t("unit.on_quote")
                          : `${p.unit === "from" ? t("unit.from") + " " : ""}${formatMoney(p.amountMinor, p.currency, lang)}${p.unit === "hourly" ? " / h" : p.unit === "daily" ? (lang === "en" ? " / day" : " / jour") : p.unit === "per_job" ? (lang === "en" ? " / job" : " / intervention") : ""}`}
                        {p.approx && <span className="block text-xs font-normal text-slate-500">{lang === "en" ? "about" : "environ"} {formatMoney(p.approx.amountMinor, p.approx.currency, lang)}</span>}
                      </span>
                    </div>
                    {p.description && <p className="mt-1 whitespace-pre-line text-slate-600">{p.description}</p>}
                    {p.conditions && <p className="mt-1 whitespace-pre-line text-xs text-slate-500">{lang === "en" ? "Conditions" : "Conditions"} : {p.conditions}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {pro.photos.length > 0 && (
            <section className="card p-6">
              <h2 className="font-display font-bold text-lg text-ink">{t("pro.photos")}</h2>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {pro.photos.map((ph) => (
                  <figure key={ph.id}>
                    <img src={fileUrl(ph.objectKey)!} alt={ph.caption ?? ""} className="aspect-square w-full rounded-xl object-cover" loading="lazy" />
                    {ph.caption && <figcaption className="mt-1 text-xs text-slate-500">{ph.caption}</figcaption>}
                  </figure>
                ))}
              </div>
            </section>
          )}

          <section className="card p-6">
            <h2 className="font-display font-bold text-lg text-ink">{lang === "en" ? "Reviews" : "Avis clients"}</h2>
            {pro.reviews.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">{t("pro.noReviews")}</p>
            ) : (
              <ul className="mt-3 space-y-4">
                {pro.reviews.map((r) => (
                  <li key={r.id} className="border-b border-slate-100 pb-4 last:border-0">
                    <div className="flex items-center justify-between text-sm">
                      <span className="inline-flex items-center gap-1 font-semibold">{r.author}{r.authorBlueBadge && <BlueCheck className="h-4 w-4" />}</span>
                      <Stars value={r.rating} />
                    </div>
                    {r.comment && <p className="mt-1 text-sm text-slate-700">{r.comment}</p>}
                    {r.proReply && <p className="mt-2 rounded-lg bg-brand-50 p-2 text-xs text-brand-800">{r.proReply}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          {!pro.isOwner && pro.published && (
            <section className="card space-y-3 p-6 text-sm">
              {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
              <Link to={user ? `/p/${pro.slug}/demande` : `/connexion?next=${encodeURIComponent(`/p/${pro.slug}/demande`)}`} className="btn-gold w-full">
                <CalendarPlus className="h-4 w-4" aria-hidden="true" />{l("Demander une intervention", "Request a service")}
              </Link>
              <div className="grid grid-cols-2 gap-2">
                <button className="btn-primary w-full" disabled={action.busy} onClick={() => openChat("?appel=audio")}>
                  <Phone className="h-4 w-4" aria-hidden="true" />{l("Appeler", "Call")}
                </button>
                <button className="btn-outline w-full" disabled={action.busy} onClick={() => openChat("?appel=video")}>
                  <Video className="h-4 w-4" aria-hidden="true" />{l("Vidéo", "Video")}
                </button>
              </div>
              <button className="btn-outline w-full" disabled={action.busy} onClick={() => openChat("")}>
                <MessageCircle className="h-4 w-4" aria-hidden="true" />{l("Envoyer un message", "Send a message")}
              </button>
              <button className="btn-outline w-full" disabled={action.busy} onClick={() => openChat("?vocal=1")}>
                <Mic className="h-4 w-4" aria-hidden="true" />{l("Laisser un message vocal", "Leave a voice message")}
              </button>
              <p className="text-center text-xs text-slate-500">
                {l("Appels et messages gratuits via NOHIVO, sans partager votre numéro.", "Free calls and messages through NOHIVO, without sharing your number.")}
              </p>
            </section>
          )}

          <section className="card space-y-3 p-6 text-sm">
            <h2 className="font-display font-bold text-lg text-ink">{t("pro.contact")}</h2>
            {pro.publicPhone && (
              <a href={`tel:${pro.publicPhone}`} className="btn-primary w-full"><Phone className="h-4 w-4" aria-hidden="true" />{t("pro.call")} {pro.publicPhone}</a>
            )}
            {pro.offersHome && <p className="flex items-center gap-2"><House className="h-4 w-4 text-gold-600" aria-hidden="true" />{t("pro.travel", { n: pro.travelRadiusKm })}</p>}
            {pro.offersWorkshop && pro.workshopAddress && (
              <p className="flex items-start gap-2"><Wrench className="mt-0.5 h-4 w-4 text-gold-600" aria-hidden="true" /><span>{t("pro.workshopAddress")} : {pro.workshopAddress}</span></p>
            )}
            {pro.lat != null && pro.lng != null && (
              <a className="text-brand-700 underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${pro.lat}&mlon=${pro.lng}#map=16/${pro.lat}/${pro.lng}`}>
                {lang === "en" ? "View on the map" : "Voir sur la carte"}
              </a>
            )}
            {pro.yearsExperience != null && <p>{t("pro.experience", { n: pro.yearsExperience })}</p>}
            {pro.neighborhood && <p>{lang === "en" ? "District" : "Quartier"} : {pro.neighborhood}</p>}
            {!!pro.spokenLanguages?.length && (
              <p>{lang === "en" ? "Speaks" : "Parle"} : {pro.spokenLanguages.map((c) => spokenLanguageName(c, lang)).join(", ")}</p>
            )}
            <p>{t("pro.jobs", { n: pro.completedJobs })}</p>
            <p className="text-slate-500">{t("pro.memberSince", { d: dateFmt.format(new Date(pro.memberSince)) })}</p>
          </section>

          {pro.availability.length > 0 && (
            <section className="card p-6 text-sm">
              <h2 className="flex items-center gap-2 font-display font-bold text-lg text-ink"><Clock className="h-4 w-4" aria-hidden="true" />{t("pro.hours")}</h2>
              <ul className="mt-3 space-y-1">
                {pro.availability.map((a, i) => (
                  <li key={i} className="flex justify-between"><span>{days[a.weekday]}</span><span>{a.start} - {a.end}</span></li>
                ))}
              </ul>
            </section>
          )}

          {user && !pro.isOwner && (
            <div className="px-2 text-xs">
              {!reporting ? (
                <button className="inline-flex items-center gap-1 text-slate-500 hover:text-red-700" onClick={() => setReporting(true)}>
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" />{l("Signaler ce profil", "Report this profile")}
                </button>
              ) : (
                <form className="card space-y-2 p-4" onSubmit={(e) => {
                  e.preventDefault();
                  action.run(() => api.post("/reports", { entityType: "pro", entityId: pro.id, reason: reportReason, details: reportDetails || undefined }),
                    l("Merci, l'équipe NOHIVO va examiner ce signalement.", "Thank you, the NOHIVO team will review this report.")).then((ok) => ok && setReporting(false));
                }}>
                  <select className="input" value={reportReason} onChange={(e) => setReportReason(e.target.value)} aria-label={l("Motif", "Reason")}>
                    <option value="fake_profile">{l("Faux profil", "Fake profile")}</option>
                    <option value="fraud">{l("Fraude ou arnaque", "Fraud or scam")}</option>
                    <option value="inappropriate">{l("Contenu inapproprié", "Inappropriate content")}</option>
                    <option value="dangerous">{l("Comportement dangereux", "Dangerous behaviour")}</option>
                    <option value="spam">Spam</option>
                    <option value="other">{l("Autre", "Other")}</option>
                  </select>
                  <textarea className="input min-h-16" maxLength={2000} value={reportDetails} onChange={(e) => setReportDetails(e.target.value)} placeholder={l("Précisions (facultatif)", "Details (optional)")} />
                  <div className="flex gap-2">
                    <button className="btn-danger px-3 py-1.5" disabled={action.busy}>{l("Envoyer", "Send")}</button>
                    <button type="button" className="btn-outline px-3 py-1.5" onClick={() => setReporting(false)}>{l("Annuler", "Cancel")}</button>
                  </div>
                </form>
              )}
            </div>
          )}

          {pro.branches.length > 0 && (
            <section className="card p-6 text-sm">
              <h2 className="font-display font-bold text-lg text-ink">{l("Agences", "Branches")}</h2>
              <ul className="mt-2 space-y-2">
                {pro.branches.map((b) => (
                  <li key={b.id}>
                    <p className="font-medium">{b.name}</p>
                    <p className="text-slate-600">{b.city} · {b.address}</p>
                    {b.phone && <a className="text-brand-700" href={`tel:${b.phone}`}>{b.phone}</a>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {pro.serviceAreas.length > 0 && (
            <section className="card p-6 text-sm">
              <h2 className="font-display font-bold text-lg text-ink">{t("pro.zones")}</h2>
              <p className="mt-2">{pro.serviceAreas.map((a) => a.name).join(", ")}</p>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
