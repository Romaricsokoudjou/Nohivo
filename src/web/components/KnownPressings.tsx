import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import { api, qs } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useCities, useSearchCountry } from "../lib/ref";
import { PressingCard, type KnownBusiness } from "../pages/Pressings";

/** Under a search for a pressing: the well-known pressings of the searched city (or country), and a link to all of them. */
export function KnownPressings({ cityId }: { cityId: string | null }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [country] = useSearchCountry();
  const cities = useCities(country);
  const city = cityId ? cities.find((c) => c.id === cityId)?.name : undefined;
  const [items, setItems] = useState<KnownBusiness[]>([]);

  useEffect(() => {
    if (cityId && !cities.length) return;
    api.get<{ items: KnownBusiness[] }>(`/known/pressing${qs({ country, city })}`).then((r) => setItems(r.items)).catch(() => setItems([]));
  }, [country, city, cityId, cities.length]);

  if (!items.length) return null;
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold text-ink">{l("Pressings connus", "Well-known dry cleaners")}{city ? ` · ${city}` : ""}</h2>
        <Link to={`/pressings${qs({ pays: country, ville: city })}`} className="flex shrink-0 items-center gap-1 text-sm font-semibold text-brand-700">
          {l("Tout voir", "See all")}<ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.slice(0, 6).map((p) => <PressingCard key={p.id} pressing={p} />)}
      </div>
    </section>
  );
}
