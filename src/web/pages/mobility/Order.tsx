import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { Bike, Bus, Car, CarFront, Clock, LocateFixed, MapPin, Navigation, Package, ShieldCheck, Truck, Users, type LucideIcon } from "lucide-react";
import { Alert, Field } from "../../components/ui";
import { RideMap } from "../../components/RideMap";
import { AddressField } from "../../components/AddressField";
import { api, ApiRequestError, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { defaultLocalInput, L, localInputToIso } from "../../lib/jobs";
import { useCities, useSearchCountry } from "../../lib/ref";
import { formatKm, MAX_PASSENGERS, serviceName, vehicleLabel, type Point, type Service, type Tariff, type Vehicle } from "../../lib/mobility";

export const vehicleIcons: Record<Vehicle, LucideIcon> = {
  moto: Bike, moto_duo: Bike, tricycle: Truck, car: Car, sedan: Car, suv: CarFront, minibus: Bus, panel_van: Truck, van: Truck, truck: Truck,
};

export function OrderRidePage({ service }: { service: Service }) {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchCountry] = useSearchCountry();
  const country = user?.countryCode ?? searchCountry;
  const cities = useCities(country);
  const flash = service === "flash";

  const [tariffs, setTariffs] = useState<Tariff[] | null>(null);
  const [cityId, setCityId] = useState("");
  const [vehicle, setVehicle] = useState<Vehicle | "">("");
  const [pickup, setPickup] = useState<Point | null>(null);
  const [dropoff, setDropoff] = useState<Point | null>(null);
  const [target, setTarget] = useState<"pickup" | "dropoff">("pickup");
  const [form, setForm] = useState({ pickupAddress: "", dropoffAddress: "", packageDescription: "", recipientName: "", recipientPhone: "", note: "", passengers: 1 });
  const [later, setLater] = useState(false);
  const [when, setWhen] = useState(defaultLocalInput());
  const [estimate, setEstimate] = useState<{ distanceM: number; priceMinor: number; currencyCode: string } | null>(null);
  const [estimateError, setEstimateError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [pay, setPay] = useState<"wallet" | "cash">("cash");
  const [wallet, setWallet] = useState<{ currency: string; balanceMinor: number; bonusMinor: number } | null>(null);
  const [bonusBp, setBonusBp] = useState(350);

  // Wallet balance (top-ups and bonuses) to offer paying with it, which earns the 5 % bonus.
  useEffect(() => {
    if (!user) return;
    api.get<{ wallets: { currency: string; balanceMinor: number; bonusMinor: number }[]; referral: { bonusRateBp: number } }>("/me/wallet")
      .then((r) => { setWallet(r.wallets[0] ?? null); setBonusBp(r.referral.bonusRateBp); }).catch(() => setWallet(null));
  }, [user]);
  const spendable = wallet && estimate && wallet.currency === estimate.currencyCode ? wallet.balanceMinor + wallet.bonusMinor : null;
  const walletEnough = spendable != null && estimate != null && spendable >= estimate.priceMinor;
  useEffect(() => { setPay(walletEnough ? "wallet" : "cash"); }, [walletEnough]);

  useEffect(() => {
    api.get<{ tariffs: Tariff[] }>(`/mobility/tariffs?country=${country}`).then((r) => setTariffs(r.tariffs.filter((t) => t.service === service))).catch(() => setTariffs([]));
  }, [country, service]);

  useEffect(() => {
    if (!cities.length || cityId) return;
    const open = cities.filter((c) => c.launched !== false);
    setCityId(open.find((c) => c.id === user?.cityId)?.id ?? open.find((c) => c.slug === "douala")?.id ?? (open[0] ?? cities[0]).id);
  }, [cities]); // eslint-disable-line react-hooks/exhaustive-deps

  const city = cities.find((c) => c.id === cityId);
  // A city-specific price replaces the national one for the same vehicle.
  const vehicles = useMemo(() => {
    const out = new Map<Vehicle, Tariff>();
    for (const t of tariffs ?? []) {
      if (t.cityId && t.cityId !== cityId) continue;
      const cur = out.get(t.vehicleType);
      if (!cur || (t.cityId && !cur.cityId)) out.set(t.vehicleType, t);
    }
    return [...out.values()];
  }, [tariffs, cityId]);

  useEffect(() => {
    if (vehicles.length && !vehicles.some((v) => v.vehicleType === vehicle)) setVehicle(vehicles[0].vehicleType);
  }, [vehicles]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setEstimate(null);
    setEstimateError("");
    if (!pickup || !dropoff || !vehicle || !cityId) return;
    const t = setTimeout(() => {
      api.post<{ distanceM: number; priceMinor: number; currencyCode: string }>("/mobility/estimate", { service, cityId, vehicleType: vehicle, pickup, dropoff })
        .then(setEstimate)
        .catch((e: ApiRequestError) => setEstimateError(errorText(e.code)));
    }, 250);
    return () => clearTimeout(t);
  }, [pickup, dropoff, vehicle, cityId, service]); // eslint-disable-line react-hooks/exhaustive-deps

  const onPick = (which: "pickup" | "dropoff", p: Point) => {
    if (which === "pickup") {
      setPickup(p);
      if (!dropoff) setTarget("dropoff");
    } else setDropoff(p);
  };

  const locate = () => {
    if (!navigator.geolocation) return setError(l("La localisation n'est pas disponible sur cet appareil.", "Location is not available on this device."));
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onPick("pickup", { lat: pos.coords.latitude, lng: pos.coords.longitude });
        if (!form.pickupAddress) setForm((f) => ({ ...f, pickupAddress: l("Ma position actuelle", "My current location") }));
      },
      () => {
        setLocating(false);
        setError(l("Impossible d'obtenir votre position. Touchez la carte pour placer le point de départ.", "Could not get your location. Tap the map to place the pickup point."));
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!user) return navigate(`/connexion?next=${encodeURIComponent(flash ? "/flash" : "/go")}`);
    if (!pickup || !dropoff) return setError(l("Placez le point de départ (A) et la destination (B) sur la carte.", "Place the pickup (A) and destination (B) on the map."));
    setBusy(true);
    try {
      const r = await api.post<{ ride: { id: string } }>("/mobility/rides", {
        service, cityId, vehicleType: vehicle, pickup, dropoff,
        pickupAddress: form.pickupAddress, dropoffAddress: form.dropoffAddress,
        scheduledAt: later ? localInputToIso(when) : undefined,
        note: form.note || undefined,
        paymentMethod: pay,
        ...(flash
          ? { packageDescription: form.packageDescription, recipientName: form.recipientName, recipientPhone: form.recipientPhone }
          : { passengers: Number(form.passengers) }),
      });
      navigate(`/courses/${r.ride.id}`);
    } catch (err) {
      const e2 = err as ApiRequestError;
      setError(e2.issues?.length ? errorText("validation_failed") : errorText(e2.code));
    } finally {
      setBusy(false);
    }
  };

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const promises = flash
    ? [
        { icon: ShieldCheck, text: l("Livreurs vérifiés : identité et permis contrôlés", "Verified riders: ID and licence checked") },
        { icon: Package, text: l("Code de remise : le colis n'est livré qu'à votre destinataire", "Hand-over code: only your recipient gets the parcel") },
        { icon: Clock, text: l("Prix fixé avant la commande, payé au livreur", "Price fixed before you order, paid to the rider") },
      ]
    : [
        { icon: ShieldCheck, text: l("Chauffeurs vérifiés : identité et permis contrôlés", "Verified drivers: ID and licence checked") },
        { icon: Users, text: l("Nom, véhicule et plaque visibles avant le départ", "Name, vehicle and plate shown before you leave") },
        { icon: Clock, text: l("Prix fixé avant la commande, payé au chauffeur", "Price fixed before you order, paid to the driver") },
      ];

  return (
    <div>
      <section className="bg-brand-900 text-white">
        <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
          <p className="eyebrow text-gold-300">{flash ? l("Colis, repas, courses", "Parcels, meals, errands") : l("Transport", "Transport")}</p>
          <h1 className="mt-2 font-display text-4xl font-bold text-white md:text-5xl">
            NOHIVO <span className="text-gold-300">{flash ? "DELIVERY" : "GO"}</span>
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-brand-100">
            {flash
              ? l("Faites livrer vos colis, documents et achats en ville, par des livreurs vérifiés.", "Send parcels, documents and purchases across town with verified riders.")
              : l("Déplacez-vous en moto ou en voiture avec des chauffeurs vérifiés, au prix annoncé.", "Get around by motorbike or car with verified drivers, at the price shown.")}
          </p>
          <ul className="mt-6 grid gap-3 text-sm text-brand-50 md:grid-cols-3">
            {promises.map((p) => (
              <li key={p.text} className="flex items-start gap-2"><p.icon className="mt-0.5 h-4 w-4 shrink-0 text-gold-300" aria-hidden="true" />{p.text}</li>
            ))}
          </ul>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 py-8">
        {tariffs && vehicles.length === 0 ? (
          <div className="card p-8 text-center text-slate-600">
            {l(`${serviceName(service)} n'est pas encore disponible dans votre pays. Nous ouvrons progressivement, en commençant par le Cameroun.`,
              `${serviceName(service)} is not available in your country yet. We are opening step by step, starting with Cameroon.`)}
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setTarget("pickup")}
                  className={`btn ${target === "pickup" ? "bg-brand-700 text-white" : "border border-slate-300 bg-white text-ink"}`}>
                  <MapPin className="h-4 w-4" aria-hidden="true" />{l("Placer le départ (A)", "Set pickup (A)")}
                </button>
                <button type="button" onClick={() => setTarget("dropoff")}
                  className={`btn ${target === "dropoff" ? "bg-gold-500 text-brand-950" : "border border-slate-300 bg-white text-ink"}`}>
                  <Navigation className="h-4 w-4" aria-hidden="true" />{l("Placer l'arrivée (B)", "Set destination (B)")}
                </button>
                <button type="button" className="btn-outline" onClick={locate} disabled={locating}>
                  <LocateFixed className="h-4 w-4" aria-hidden="true" />{locating ? l("Localisation…", "Locating…") : l("Ma position", "My location")}
                </button>
              </div>
              <p className="text-sm text-slate-600">
                {target === "pickup"
                  ? l("Touchez la carte à l'endroit où le livreur ou le chauffeur doit venir.", "Tap the map where the rider or driver should come.")
                  : l("Touchez la carte à l'endroit de destination.", "Tap the map at the destination.")}
              </p>
              {city && <RideMap center={{ lat: city.lat, lng: city.lng }} pickup={pickup} dropoff={dropoff} target={target} onPick={onPick} className="h-[340px] md:h-[460px]" />}
            </div>

            <div className="card space-y-4 p-5">
              <Field label={l("Ville", "City")}>
                <select className="input" value={cityId} onChange={(e) => { setCityId(e.target.value); setPickup(null); setDropoff(null); setTarget("pickup"); }}>
                  {cities.map((c) => <option key={c.id} value={c.id}>{c.name}{c.launched === false ? ` (${l("bientôt", "coming soon")})` : ""}</option>)}
                </select>
              </Field>
              {city?.launched === false && <Alert kind="info">{l("NOHIVO n'est pas encore lancé dans cette ville. Nous y arrivons bientôt.", "NOHIVO has not launched in this city yet. We are coming soon.")}</Alert>}

              <div>
                <span className="label">{l("Véhicule", "Vehicle")}</span>
                <div className="grid grid-cols-2 gap-2">
                  {vehicles.map((t) => {
                    const Icon = vehicleIcons[t.vehicleType];
                    return (
                      <button type="button" key={t.vehicleType} onClick={() => setVehicle(t.vehicleType)}
                        className={`rounded-xl border p-3 text-left transition ${vehicle === t.vehicleType ? "border-brand-700 bg-brand-50 ring-2 ring-brand-200" : "border-slate-200 hover:border-brand-300"}`}>
                        <span className="flex items-center gap-2 font-semibold text-ink"><Icon className="h-5 w-5 text-brand-700" aria-hidden="true" />{vehicleLabel(t.vehicleType, lang)}</span>
                        <span className="mt-1 block text-xs text-slate-500">{l("à partir de", "from")} {formatMoney(t.minMinor, t.currencyCode, lang)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <Field label={l("Adresse de départ (A)", "Pickup address (A)")} hint={l("Quartier, rue, point de repère", "Area, street, landmark")}>
                {/* NOHIVO SMART SEARCH: places proposed under the address; one tap places the point on the map. */}
                <AddressField lang={lang} country={country} near={pickup ?? (city ? { lat: city.lat, lng: city.lng } : null)} required
                  value={form.pickupAddress} onChange={(t) => setForm((f) => ({ ...f, pickupAddress: t }))}
                  onPick={(pl, address) => { setForm((f) => ({ ...f, pickupAddress: address })); onPick("pickup", { lat: pl.lat, lng: pl.lng }); }}
                  placeholder={l("Ex. Akwa, face à la pharmacie du Centre", "e.g. Akwa, opposite the central pharmacy")} />
              </Field>
              <Field label={l("Adresse d'arrivée (B)", "Destination address (B)")}>
                <AddressField lang={lang} country={country} near={dropoff ?? pickup ?? (city ? { lat: city.lat, lng: city.lng } : null)} required
                  value={form.dropoffAddress} onChange={(t) => setForm((f) => ({ ...f, dropoffAddress: t }))}
                  onPick={(pl, address) => { setForm((f) => ({ ...f, dropoffAddress: address })); onPick("dropoff", { lat: pl.lat, lng: pl.lng }); }}
                  placeholder={l("Ex. Bonapriso, rue Tokoto, immeuble bleu", "e.g. Bonapriso, Tokoto street, blue building")} />
              </Field>

              {flash ? (
                <>
                  <Field label={l("Que faut-il livrer ?", "What should be delivered?")}>
                    <input className="input" required minLength={2} maxLength={255} value={form.packageDescription} onChange={set("packageDescription")} placeholder={l("Ex. enveloppe, sac de vêtements, repas", "e.g. envelope, bag of clothes, meal")} />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={l("Destinataire", "Recipient")}>
                      <input className="input" required minLength={2} maxLength={120} value={form.recipientName} onChange={set("recipientName")} />
                    </Field>
                    <Field label={l("Téléphone du destinataire", "Recipient's phone")}>
                      <input className="input" required type="tel" pattern="\+?[0-9 ]{6,20}" value={form.recipientPhone} onChange={set("recipientPhone")} placeholder="+237 6XX XX XX XX" />
                    </Field>
                  </div>
                </>
              ) : (
                <Field label={l("Passagers", "Passengers")}>
                  <select className="input" value={form.passengers} onChange={(e) => setForm({ ...form, passengers: Number(e.target.value) })}>
                    {Array.from({ length: (vehicle && MAX_PASSENGERS[vehicle]) || 4 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </Field>
              )}

              <div>
                <span className="label">{l("Quand ?", "When?")}</span>
                <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-sm">
                  <button type="button" className={`rounded-lg px-4 py-1.5 ${!later ? "bg-brand-700 text-white" : ""}`} onClick={() => setLater(false)}>{l("Maintenant", "Now")}</button>
                  <button type="button" className={`rounded-lg px-4 py-1.5 ${later ? "bg-brand-700 text-white" : ""}`} onClick={() => setLater(true)}>{l("Programmer", "Schedule")}</button>
                </div>
                {later && <input type="datetime-local" className="input mt-2" value={when} onChange={(e) => setWhen(e.target.value)} required />}
              </div>

              <Field label={l("Précisions (facultatif)", "Details (optional)")}>
                <textarea className="input" rows={2} maxLength={500} value={form.note} onChange={set("note")} placeholder={l("Ex. appeler en arrivant, portail vert", "e.g. call on arrival, green gate")} />
              </Field>

              <div className="rounded-xl bg-ivory p-4">
                {estimate ? (
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <p className="text-sm text-slate-600">{l("Prix", "Price")} · {formatKm(estimate.distanceM, lang)}</p>
                      <p className="font-display text-3xl font-bold text-brand-800">{formatMoney(estimate.priceMinor, estimate.currencyCode, lang)}</p>
                    </div>
                    <p className="max-w-[12rem] text-right text-xs text-slate-500">
                      {pay === "wallet" ? l("Payé avec votre portefeuille", "Paid from your wallet") : flash ? l("À payer au livreur", "Paid to the rider") : l("À payer au chauffeur", "Paid to the driver")}
                    </p>
                  </div>
                ) : estimateError ? (
                  <p className="text-sm text-red-700">{estimateError}</p>
                ) : (
                  <p className="text-sm text-slate-600">{l("Placez les points A et B sur la carte pour connaître le prix.", "Place points A and B on the map to see the price.")}</p>
                )}
              </div>

              {user && estimate && (
                <fieldset>
                  <legend className="mb-2 text-sm font-medium text-ink">{l("Paiement", "Payment")}</legend>
                  <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
                    <button type="button" role="radio" aria-checked={pay === "wallet"} disabled={!walletEnough} onClick={() => setPay("wallet")}
                      className={`rounded-xl border p-3 text-left text-sm disabled:opacity-50 ${pay === "wallet" ? "border-brand-700 ring-2 ring-brand-700/20" : "border-slate-200"}`}>
                      <span className="block font-semibold text-ink">{l("Portefeuille", "Wallet")}</span>
                      <span className="block text-xs text-brand-700">{`${(bonusBp / 100).toLocaleString(lang)} % ${l("de bonus", "bonus")}`}{estimate && ` · +${formatMoney(Math.floor((estimate.priceMinor * bonusBp) / 10000), estimate.currencyCode, lang)}`}</span>
                      <span className="block text-xs text-slate-500">{spendable != null ? l("Disponible : ", "Available: ") + formatMoney(spendable, estimate.currencyCode, lang) : l("Rechargez pour l'utiliser", "Top up to use it")}</span>
                    </button>
                    <button type="button" role="radio" aria-checked={pay === "cash"} onClick={() => setPay("cash")}
                      className={`rounded-xl border p-3 text-left text-sm ${pay === "cash" ? "border-brand-700 ring-2 ring-brand-700/20" : "border-slate-200"}`}>
                      <span className="block font-semibold text-ink">{l("Espèces", "Cash")}</span>
                      <span className="block text-xs text-slate-500">{flash ? l("Au livreur, sans bonus", "To the rider, no bonus") : l("Au chauffeur, sans bonus", "To the driver, no bonus")}</span>
                    </button>
                  </div>
                </fieldset>
              )}
              {error && <Alert>{error}</Alert>}
              <button className="btn-primary w-full py-3 text-base" disabled={busy || (!!user && !estimate)}>
                {!user ? l("Se connecter pour commander", "Log in to order") : busy ? l("Envoi…", "Sending…") : flash ? l("Commander la livraison", "Order delivery") : l("Commander la course", "Order ride")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
