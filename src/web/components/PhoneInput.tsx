import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { countryOfNumber, dialCodeOf, dialOptions, toInternational } from "../lib/dialCodes";
import { pick } from "../lib/lang";

/** Flag emoji of a two-letter country code (CM -> 🇨🇲). */
const flag = (iso: string) => String.fromCodePoint(...[...iso.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

/**
 * Phone number with the country's dialling code chosen in a list of every country.
 * `value` and `onChange` use the international form (+237690000000, or "" when empty).
 * `country` is the code shown first (the country chosen in the form), until the person picks another one.
 */
export function PhoneInput({ value, onChange, country, required, id }: {
  value: string; onChange: (international: string) => void; country?: string; required?: boolean; id?: string;
}) {
  const { lang } = useI18n();
  const options = useMemo(() => dialOptions(lang), [lang]);
  const [iso, setIso] = useState(() => countryOfNumber(value, country) ?? country ?? "CM");
  const [national, setNational] = useState(() => {
    const from = countryOfNumber(value, country);
    return from ? value.replace(/\D/g, "").slice(dialCodeOf(from).length) : "";
  });
  const picked = useRef(!!countryOfNumber(value, country));

  // The form's country leads until the person picks a dialling code.
  useEffect(() => {
    if (!picked.current && country && dialCodeOf(country)) setIso(country);
  }, [country]);

  const emit = (nextIso: string, nextNational: string) => onChange(toInternational(dialCodeOf(nextIso), nextNational));

  return (
    <div className="flex gap-2">
      {/* Only the flag and the code show in the field; the list keeps the country names to choose from. */}
      <div className="relative w-32 shrink-0 rounded-lg focus-within:ring-4 focus-within:ring-brand-100">
        <div className="input pointer-events-none flex items-center gap-1.5 px-2.5" aria-hidden="true">
          <span className="text-lg leading-none">{flag(iso)}</span>
          <span>+{dialCodeOf(iso)}</span>
          <ChevronDown className="ml-auto h-4 w-4 shrink-0 text-slate-400" />
        </div>
        <select className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label={pick(lang, "Indicatif", "Country code")} value={iso}
          onChange={(e) => { picked.current = true; setIso(e.target.value); emit(e.target.value, national); }}>
          {options.map((o) => <option key={o.iso} value={o.iso}>{`${flag(o.iso)} ${o.name} +${o.dial}`}</option>)}
        </select>
      </div>
      <input id={id} className="input min-w-0" type="tel" inputMode="tel" autoComplete="tel-national" required={required}
        value={national} placeholder="690000000"
        onChange={(e) => { setNational(e.target.value); emit(iso, e.target.value); }} />
    </div>
  );
}
