import { useEffect, useState } from "react";
import { api } from "./api";
import type { Category, City, Country } from "./types";
import { useI18n } from "./i18n";

export function useCountries() {
  const { lang } = useI18n();
  const [countries, setCountries] = useState<Country[]>([]);
  useEffect(() => {
    api.get<{ countries: Country[] }>(`/ref/countries?lang=${lang}`).then((r) => setCountries(r.countries)).catch(() => setCountries([]));
  }, [lang]);
  return countries;
}

export function useCities(countryCode: string | null | undefined) {
  const [cities, setCities] = useState<City[]>([]);
  useEffect(() => {
    if (!countryCode) return setCities([]);
    api.get<{ cities: City[] }>(`/ref/countries/${countryCode}/cities`).then((r) => setCities(r.cities)).catch(() => setCities([]));
  }, [countryCode]);
  return cities;
}

/** The trades, by category. `module` keeps WORKERS or HOME SERVICES only (one list feeds both, Romaric 2026-12-22). */
export function useCatalog(module?: "workers" | "home") {
  const { lang } = useI18n();
  const [categories, setCategories] = useState<Category[] | null>(null);
  useEffect(() => {
    api.get<{ categories: Category[] }>(`/ref/catalog?lang=${lang}${module ? `&module=${module}` : ""}`).then((r) => setCategories(r.categories)).catch(() => setCategories([]));
  }, [lang, module]);
  return categories;
}

/** Country remembered for search; Cameroon is the launch market. */
export function useSearchCountry(): [string, (c: string) => void] {
  const [code, setCode] = useState(() => localStorage.getItem("nohivo.country") ?? "CM");
  return [
    code,
    (c: string) => {
      localStorage.setItem("nohivo.country", c);
      setCode(c);
    },
  ];
}

/** The country's flag as an emoji, built from its two-letter code (CM gives the Cameroon flag). */
export function flag(code: string): string {
  return /^[A-Za-z]{2}$/.test(code) ? code.toUpperCase().replace(/./g, (ch) => String.fromCodePoint(127397 + ch.charCodeAt(0))) : "";
}
