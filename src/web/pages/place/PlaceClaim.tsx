import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { BadgeCheck, Building2, Clock, FileText } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { DocumentSheet } from "../../components/DocumentSheet";
import { api, ApiRequestError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { flag, useCountries } from "../../lib/ref";
import { AccountStep, Choice, StepFrame } from "../pro/ProOnboarding";

/**
 * NOHIVO PLACE sign-up (Romaric, 2026-12-21): "Quand un directeur ou un propriétaire d'hôtel doit vouloir créer son
 * compte, il doit déjà choisir son hôtel existant, accepter les conditions, fournit les informations, raison sociale,
 * RCCM, NIF ou NIU". Done entirely in the PLACE app; an administrator approves the claim in ADMIN, which opens the
 * hotel's PLACE listing with the claimant as its owner.
 */

interface HotelClaim {
  id: string; status: "pending" | "approved" | "rejected"; reviewNote: string | null; role: string | null;
  name: string; city: string; districts: string | null; countryCode: string; establishmentId: string | null;
}
interface HotelChoice { id: string; name: string; city: string; districts: string | null; claimed: boolean }

// OHADA countries keep a RCCM; the tax number has its own name in several countries (same labels as WORKERS).
const OHADA = ["BJ", "BF", "CM", "CF", "KM", "CG", "CD", "CI", "GA", "GN", "GW", "GQ", "ML", "NE", "SN", "TD", "TG"];
const TAX_LABEL: Record<string, string> = { CM: "NIU", CG: "NIU", CI: "NCC", SN: "NINEA", MA: "ICE" };

export function PlaceClaimPage() {
  const { user, loading } = useAuth();
  const { lang, errorText } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const navigate = useNavigate();
  const countries = useCountries();
  const [claims, setClaims] = useState<HotelClaim[] | null>(null);
  const [phase, setPhase] = useState<"hotel" | "papers">("hotel");
  const [country, setCountry] = useState("CM");
  const [city, setCity] = useState("");
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<{ items: HotelChoice[]; cities: string[] } | null>(null);
  const [picked, setPicked] = useState<HotelChoice | null>(null);
  const [manual, setManual] = useState<{ name: string; city: string } | null>(null);
  const [role, setRole] = useState<"director" | "owner">("director");
  const [accepted, setAccepted] = useState(false);
  const [readTerms, setReadTerms] = useState(false);
  const [legalName, setLegalName] = useState("");
  const [rccm, setRccm] = useState("");
  const [taxId, setTaxId] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const describe = (e: unknown) => errorText((e as ApiRequestError)?.code ?? "unknown");

  useEffect(() => {
    if (!user) return;
    if (user.countryCode) setCountry(user.countryCode);
    api.get<{ claims: HotelClaim[] }>("/me/place/claims").then((r) => setClaims(r.claims)).catch(() => setClaims([]));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const t = setTimeout(() => {
      api.get<{ items: HotelChoice[]; cities: string[] }>(`/me/place/claims/choices?country=${country}${city ? `&city=${encodeURIComponent(city)}` : ""}${query.trim() ? `&q=${encodeURIComponent(query.trim())}` : ""}`)
        .then(setChoices).catch((e) => setError(describe(e)));
    }, 250);
    return () => clearTimeout(t);
  }, [user, country, city, query]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <Spinner />;
  if (!user) {
    return (
      <div className="mx-auto max-w-2xl py-4">
        <AccountStep accountType="client" onBack={() => navigate("/place")} onDone={() => undefined} />
      </div>
    );
  }
  if (!claims) return <Spinner />;

  const current = claims.find((c) => c.status !== "rejected");
  const rejected = claims.find((c) => c.status === "rejected");
  if (current) {
    return (
      <div className="mx-auto max-w-2xl py-4">
        <StepFrame icon={Building2} title={current.name}>
          <div className="flex flex-col items-center gap-3 text-center">
            <span className={`flex h-16 w-16 items-center justify-center rounded-full ${current.status === "approved" ? "bg-emerald-50 text-emerald-600" : "bg-gold-100 text-gold-700"}`}>
              {current.status === "approved" ? <BadgeCheck className="h-8 w-8" aria-hidden="true" /> : <Clock className="h-8 w-8" aria-hidden="true" />}
            </span>
            <p className="text-lg font-bold text-ink">{current.status === "approved" ? l("Hôtel validé", "Hotel approved") : l("Vérification en cours", "Being checked")}</p>
            <p className="text-sm text-slate-600">{flag(current.countryCode)} {[current.city, current.districts].filter(Boolean).join(" · ")}</p>
          </div>
          {current.status === "pending" && current.reviewNote && <Alert kind="info">{current.reviewNote}</Alert>}
          {current.status === "approved" && (
            <Link to={current.establishmentId ? `/place/etablissement/${current.establishmentId}` : "/place"} className="btn-primary flex w-full justify-center">
              {l("Ajouter mes chambres et mes prix", "Add my rooms and prices")}
            </Link>
          )}
        </StepFrame>
      </div>
    );
  }

  const taxLabel = TAX_LABEL[country] ?? "NIF";
  const regLabel = OHADA.includes(country) ? "RCCM" : country === "MA" ? "RC" : l("immatriculation", "registration");

  if (phase === "hotel") {
    const next = () => {
      setError("");
      if (manual) {
        if (manual.name.trim().length < 2 || manual.city.trim().length < 2) return setError(l("Indiquez le nom et la ville de l'hôtel.", "Enter the hotel's name and city."));
      } else if (!picked) return setError(l("Choisissez votre hôtel.", "Choose your hotel."));
      setPhase("papers");
    };
    return (
      <div className="mx-auto max-w-2xl py-4">
        <StepFrame icon={Building2} title={l("Votre hôtel", "Your hotel")} onBack={() => navigate("/place")} onNext={next} error={error}>
          {rejected && <Alert>{`${rejected.name} : ${rejected.reviewNote ?? l("demande refusée", "claim declined")}`}</Alert>}
          <div className="grid grid-cols-2 gap-3">
            <Field label={l("Pays", "Country")}>
              <select className="input" value={country} onChange={(e) => { setCountry(e.target.value); setCity(""); setPicked(null); }}>
                {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              </select>
            </Field>
            <Field label={l("Ville", "City")}>
              <select className="input" value={city} onChange={(e) => { setCity(e.target.value); setPicked(null); }}>
                <option value="">{l("Toutes les villes", "All cities")}</option>
                {(choices?.cities ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
          </div>
          {manual ? (
            <>
              <Field label={l("Nom de l'hôtel", "Hotel's name")}>
                <input className="input" maxLength={160} value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} />
              </Field>
              <Field label={l("Ville", "City")}>
                <input className="input" maxLength={120} value={manual.city} onChange={(e) => setManual({ ...manual, city: e.target.value })} />
              </Field>
              <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => setManual(null)}>{l("Choisir dans la liste", "Choose from the list")}</button>
            </>
          ) : (
            <>
              <Field label={l("Nom de l'hôtel", "Hotel's name")}>
                <input className="input" maxLength={80} value={query} onChange={(e) => setQuery(e.target.value)} />
              </Field>
              {!choices ? <Spinner /> : (
                <div className="space-y-2">
                  {choices.items.map((h) => (
                    <Choice key={h.id} checked={picked?.id === h.id} onClick={() => !h.claimed && setPicked(h)}>
                      <span className={`block ${h.claimed ? "opacity-50" : ""}`}>{h.name}</span>
                      <span className="block truncate text-sm font-normal text-slate-600">{h.claimed ? l("Déjà réclamé", "Already claimed") : [h.city, h.districts].filter(Boolean).join(" · ")}</span>
                    </Choice>
                  ))}
                </div>
              )}
              <button type="button" className="w-full rounded-xl border border-dashed border-slate-400 p-4 text-sm font-semibold text-slate-600"
                onClick={() => { setPicked(null); setManual({ name: query, city }); }}>
                {l("Mon hôtel n'est pas dans la liste", "My hotel is not in the list")}
              </button>
            </>
          )}
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold text-ink">{l("Votre rôle", "Your role")}</legend>
            <Choice checked={role === "director"} onClick={() => setRole("director")}>{l("Directeur", "Director")}</Choice>
            <Choice checked={role === "owner"} onClick={() => setRole("owner")}>{l("Propriétaire", "Owner")}</Choice>
          </fieldset>
        </StepFrame>
      </div>
    );
  }

  const name = manual?.name || picked?.name || "";
  const send = async () => {
    setError("");
    if (!accepted) return setError(l("Acceptez les conditions pour continuer.", "Accept the conditions to continue."));
    if (legalName.trim().length < 2) return setError(l("Indiquez la raison sociale.", "Enter the company name."));
    if (rccm.trim().length < 3) return setError(l(`Indiquez le n° ${regLabel}.`, `Enter the ${regLabel} number.`));
    if (taxId.trim().length < 3) return setError(l(`Indiquez le n° ${taxLabel}.`, `Enter the ${taxLabel} number.`));
    if (phone.trim().length < 6) return setError(l("Indiquez le téléphone de la réception.", "Enter the front desk's phone."));
    setBusy(true);
    try {
      await api.post("/me/place/claims", {
        knownBusinessId: picked?.id, proposedName: manual?.name.trim(), proposedCity: manual?.city.trim(), countryCode: country, role,
        legalName: legalName.trim(), rccm: rccm.trim(), taxId: taxId.trim(), phone: phone.trim(), acceptTerms: true,
      });
      const r = await api.get<{ claims: HotelClaim[] }>("/me/place/claims");
      setClaims(r.claims);
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl py-4">
      <StepFrame icon={FileText} title={name} onBack={() => setPhase("hotel")} onNext={send} nextLabel={l("Envoyer ma demande", "Send my request")} busy={busy} error={error}>
        <div className="space-y-2 rounded-xl border border-slate-200 p-4">
          <p className="font-semibold text-ink">{l("Conditions NOHIVO PLACE", "NOHIVO PLACE conditions")}</p>
          <p className="text-sm text-slate-600">{l("Commission 15 %. 85 % versés 24 h après l'arrivée du client.", "15 % commission. 85 % paid 24 h after the guest's arrival.")}</p>
          <button type="button" onClick={() => setReadTerms(true)} className="min-h-[44px] text-sm font-semibold text-brand-700 underline">{l("Lire les conditions", "Read the conditions")}</button>
          <label className="flex min-h-[44px] items-center gap-3 text-sm">
            <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
            <span>{l("J'accepte les conditions", "I accept the conditions")}</span>
          </label>
        </div>
        <Field label={l("Raison sociale", "Company name")}>
          <input className="input" maxLength={200} value={legalName} onChange={(e) => setLegalName(e.target.value)} />
        </Field>
        <Field label={`N° ${regLabel}`}>
          <input className="input" maxLength={80} value={rccm} onChange={(e) => setRccm(e.target.value)} />
        </Field>
        <Field label={`N° ${taxLabel}`}>
          <input className="input" maxLength={80} value={taxId} onChange={(e) => setTaxId(e.target.value)} />
        </Field>
        <Field label={l("Téléphone de la réception", "Front desk phone")}>
          <input className="input" type="tel" inputMode="tel" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
      </StepFrame>
      <DocumentSheet doc={readTerms ? "conditions" : null} onClose={() => setReadTerms(false)} />
    </div>
  );
}
