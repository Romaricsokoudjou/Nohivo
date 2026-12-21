import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ChevronLeft, Hotel } from "lucide-react";
import { api, formatMoney, qs } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { flag } from "../../lib/ref";
import { Spinner } from "../../components/ui";

/**
 * Well-known hotels (Romaric, 2026-12-21: "ajoute le nom de tous les grands hôtels réputés… n'invente rien"):
 * real hotels found with public sources, shown in NOHIVO as "Pas encore sur NOHIVO", with no booking, until their
 * director or owner claims them in NOHIVO PLACE and an administrator approves. Photos only under a free licence,
 * always with their author.
 */

export interface KnownHotel {
  id: string; name: string; countryCode: string; city: string; districts: string | null; address: string | null;
  category: "luxe" | "affaires" | "standard" | "resort" | null; stars: number | null;
  photoUrl: string | null; photoFallbackUrl: string | null; photoCredit: string | null; photoLicense: string | null; photoPage: string | null;
  onNohivo: boolean; bookable?: boolean; placeCode: string | null; countryFr?: string; countryEn?: string;
  normalPriceMinor: number | null; currency: string;
}

/** NOHIVO's normal price per night for the hotel (set in ADMIN), not a price announced by the hotel. */
export function normalPrice(h: KnownHotel, lang: string) {
  if (h.normalPriceMinor == null) return null;
  return lang === "en" ? `Normal price ${formatMoney(h.normalPriceMinor, h.currency, lang)} / night` : `Prix normal ${formatMoney(h.normalPriceMinor, h.currency, lang)} / nuit`;
}

export const HOTEL_CATEGORY: Record<string, { fr: string; en: string }> = {
  luxe: { fr: "Luxe", en: "Luxury" },
  affaires: { fr: "Affaires", en: "Business" },
  standard: { fr: "Standard", en: "Standard" },
  resort: { fr: "Resort", en: "Resort" },
};

function starsLabel(stars: number | null, lang: string) {
  if (!stars) return null;
  const n = Number.isInteger(stars) ? String(stars) : String(stars).replace(".", lang === "en" ? "." : ",");
  return lang === "en" ? `${n} stars` : `${n} étoiles`;
}

export function hotelLine(h: KnownHotel, lang: string) {
  const cat = h.category ? HOTEL_CATEGORY[h.category]?.[lang === "en" ? "en" : "fr"] : null;
  return [cat, starsLabel(h.stars, lang), h.districts && h.districts.length <= 40 ? h.districts : h.city].filter(Boolean).join(" · ");
}

/** The photo with its author on it, as the licence asks; the original file when the smaller copy fails. */
export function HotelPhoto({ hotel, className, big }: { hotel: KnownHotel; className: string; big?: boolean }) {
  const [src, setSrc] = useState(hotel.photoUrl);
  useEffect(() => setSrc(hotel.photoUrl), [hotel.photoUrl]);
  if (!src) {
    return (
      <div className={`${className} flex items-center justify-center bg-brand-950 px-4 text-center`}>
        <span className={`font-display font-extrabold uppercase tracking-wide text-gold-400 ${big ? "text-3xl" : "text-xl"}`}>{hotel.name}</span>
      </div>
    );
  }
  return (
    <div className={`${className} relative overflow-hidden bg-slate-200`}>
      <img src={src} alt={hotel.name} loading="lazy" className="h-full w-full object-cover"
        onError={() => setSrc(src !== hotel.photoFallbackUrl && hotel.photoFallbackUrl ? hotel.photoFallbackUrl : null)} />
      {hotel.photoCredit && (
        <span className="absolute bottom-1.5 left-1.5 max-w-[90%] truncate rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
          {hotel.photoPage
            ? <a href={hotel.photoPage} target="_blank" rel="noreferrer" className="text-white" onClick={(e) => e.stopPropagation()}>{`Photo : ${hotel.photoCredit} · ${hotel.photoLicense ?? ""}`}</a>
            : `Photo : ${hotel.photoCredit} · ${hotel.photoLicense ?? ""}`}
        </span>
      )}
    </div>
  );
}

export function KnownHotelCard({ hotel }: { hotel: KnownHotel }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  return (
    <Link to={hotel.onNohivo && hotel.placeCode ? `/hebergement/${hotel.placeCode}` : `/hebergement/connu/${hotel.id}`}
      className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:border-gold-300">
      <HotelPhoto hotel={hotel} className="aspect-[16/8] w-full" />
      <div className="space-y-1 p-3">
        <div className="flex items-start justify-between gap-2">
          <span className="font-semibold text-ink">{hotel.name}</span>
          {!hotel.onNohivo && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{l("Pas encore sur NOHIVO", "Not on NOHIVO yet")}</span>}
        </div>
        <p className="text-sm text-slate-600">{hotelLine(hotel, lang)}</p>
        {!hotel.bookable && normalPrice(hotel, lang) && <p className="text-sm font-semibold text-brand-700">{normalPrice(hotel, lang)}</p>}
      </div>
    </Link>
  );
}

/** Under the PLACE search: the well-known hotels of the chosen country and city, or matching the words typed. */
export function KnownHotels({ country, city, q }: { country?: string; city?: string; q?: string }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [category, setCategory] = useState("");
  const [items, setItems] = useState<KnownHotel[] | null>(null);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      api.get<{ items: KnownHotel[] }>(`/known/hotel${qs({ country, city, q: q && q.length >= 3 ? q : undefined, category: category || undefined, limit: 60 })}`)
        .then((r) => live && setItems(r.items)).catch(() => live && setItems([]));
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [country, city, q, category]);

  if (items && !items.length && !category) return null;
  const chips: [string, string][] = [["", l("Tous", "All")], ...Object.entries(HOTEL_CATEGORY).map(([k, v]) => [k, lang === "en" ? v.en : v.fr] as [string, string])];
  return (
    <section className="mt-8 space-y-3">
      <h2 className="font-display text-xl font-extrabold text-ink">{l("Grands hôtels", "Well-known hotels")}{city ? ` · ${city}` : ""}</h2>
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
        {chips.map(([k, label]) => (
          <button key={k || "all"} type="button" onClick={() => setCategory(k)} aria-pressed={category === k}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold ${category === k ? "border-brand-950 bg-brand-950 text-white" : "border-slate-300 bg-white"}`}>
            {label}
          </button>
        ))}
      </div>
      {!items ? <Spinner /> : (
        <div className="grid gap-4 sm:grid-cols-2">
          {items.map((h) => <KnownHotelCard key={h.id} hotel={h} />)}
        </div>
      )}
    </section>
  );
}

/** One well-known hotel that is not on NOHIVO yet: what is known about it, and no booking. */
export function KnownHotelPage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [hotel, setHotel] = useState<KnownHotel | null | false>(null);

  useEffect(() => {
    setHotel(null);
    api.get<{ item: KnownHotel }>(`/known/hotel/item/${id}`).then((r) => setHotel(r.item)).catch(() => setHotel(false));
  }, [id]);

  if (hotel === null) return <Spinner />;
  if (hotel === false) {
    return (
      <div className="mx-auto max-w-lg space-y-4 px-4 py-10 text-center">
        <Hotel className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
        <p className="text-slate-600">{l("Cet hôtel n'est plus dans la liste.", "This hotel is no longer listed.")}</p>
        <Link to="/hebergement" className="btn-primary inline-flex">{l("Hébergements", "Stays")}</Link>
      </div>
    );
  }
  const country = lang === "en" ? hotel.countryEn : hotel.countryFr;
  return (
    <div className="mx-auto max-w-3xl pb-10">
      <div className="relative">
        <HotelPhoto hotel={hotel} className="h-72 w-full sm:h-96" big />
        <Link to={`/hebergement${qs({ country: hotel.countryCode })}`} aria-label={l("Retour", "Back")}
          className="absolute left-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-white shadow">
          <ChevronLeft className="h-5 w-5 text-ink" aria-hidden="true" />
        </Link>
      </div>
      <div className="space-y-4 px-4 pt-5">
        {!hotel.onNohivo && <span className="inline-block rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">{l("Pas encore sur NOHIVO", "Not on NOHIVO yet")}</span>}
        <h1 className="font-display text-3xl font-extrabold leading-tight text-ink">{hotel.name}</h1>
        <p className="text-slate-600">{hotelLine({ ...hotel, districts: null }, lang).split(" · ").slice(0, 2).join(" · ")}</p>
        <p className="text-ink">{[hotel.address ?? hotel.districts, `${flag(hotel.countryCode)} ${hotel.city}${country ? `, ${country}` : ""}`].filter(Boolean).join(" — ")}</p>
        {normalPrice(hotel, lang) && <p className="text-lg font-extrabold text-brand-700">{normalPrice(hotel, lang)}</p>}
        <hr className="border-slate-200" />
        <p className="text-ink">{l("Cet hôtel ne prend pas encore de réservations sur NOHIVO.", "This hotel does not take bookings on NOHIVO yet.")}</p>
        <Link to={`/hebergement${qs({ country: hotel.countryCode })}`} className="btn-primary flex w-full justify-center">
          {l(`Hôtels réservables · ${hotel.city}`, `Bookable stays · ${hotel.city}`)}
        </Link>
      </div>
    </div>
  );
}
