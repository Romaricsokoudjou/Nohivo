import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, ChevronDown, Clock3, CornerDownRight, LocateFixed, Minus, PencilLine, Plus, UserRound, UsersRound } from "lucide-react";
import { Alert } from "../../components/ui";
import { Avatar } from "../../components/ProCard";
import { PhoneInput } from "../../components/PhoneInput";
import { RideMap, type MapHandle } from "../../components/RideMap";
import { PlaceSearch, placeWithRelation, type FoundPlace } from "../../components/PlaceSearch";
import { api, ApiRequestError, fileUrl, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { defaultLocalInput, L, localInputToIso } from "../../lib/jobs";
import { useCities, useSearchCountry } from "../../lib/ref";
import { haversineKm, MAX_PASSENGERS, vehicleHint, vehicleLabel, type Point, type Ride, type Tariff, type Vehicle } from "../../lib/mobility";
import { vehicleIcons } from "./Order";

type Billing = "distance" | "duration";
type Quote = { priceMinor: number; distanceM: number; currencyCode: string } | { error: string };
type Recent = { address: string; point: Point };

const MAX_HOURS = 12;
const isPhone = () => typeof window !== "undefined" && window.innerWidth < 768;

/**
 * NOHIVO GO ordering screen: the map fills the screen and the order is built in a sheet over it
 * (on a computer, a panel on the left). Points are chosen by moving the map under a pin.
 */
export function GoOrderPage() {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchCountry] = useSearchCountry();
  const country = user?.countryCode ?? searchCountry;
  const cities = useCities(country);

  const [tariffs, setTariffs] = useState<Tariff[] | null>(null);
  const [billing, setBilling] = useState<Billing>("distance");
  const [hours, setHours] = useState(2);
  const [cityId, setCityId] = useState("");
  const [me, setMe] = useState<Point | null>(null);
  const [pickup, setPickup] = useState<Point | null>(null);
  const [dropoff, setDropoff] = useState<Point | null>(null);
  const [pickupAddress, setPickupAddress] = useState("");
  const [dropoffAddress, setDropoffAddress] = useState("");
  const [picking, setPicking] = useState<"pickup" | "dropoff" | null>(null);
  /** The pin is being adjusted around a place found by the search: its name stays. */
  const [adjusting, setAdjusting] = useState(false);
  const [searching, setSearching] = useState<"pickup" | "dropoff" | null>(null);
  /** Place found by the search for each point ("nohivo:<uuid>" or the provider's id). */
  const [pickupPlace, setPickupPlace] = useState<string | undefined>();
  const [dropoffPlace, setDropoffPlace] = useState<string | undefined>();
  const [forOther, setForOther] = useState(false);
  const [whoOpen, setWhoOpen] = useState(false);
  const [other, setOther] = useState({ name: "", phone: "" });
  const [vehicle, setVehicle] = useState<Vehicle | "">("");
  const [quotes, setQuotes] = useState<Partial<Record<Vehicle, Quote>>>({});
  const [passengers, setPassengers] = useState(1);
  const [later, setLater] = useState(false);
  const [when, setWhen] = useState(defaultLocalInput());
  const [note, setNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  const [recents, setRecents] = useState<Recent[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [pay, setPay] = useState<"wallet" | "cash">("cash");
  const [wallet, setWallet] = useState<{ currency: string; balanceMinor: number; bonusMinor: number } | null>(null);
  const [bonusBp, setBonusBp] = useState(350);

  const map = useRef<MapHandle | null>(null);
  const sheet = useRef<HTMLDivElement>(null);
  /** Height of the panel at the bottom of the phone screen: the map stops above it, so its credits stay visible. */
  const [sheetH, setSheetH] = useState(0);
  const nameInput = useRef<HTMLInputElement>(null);
  const byHours = billing === "duration";

  // The screen covers the whole phone: the page behind must not scroll.
  useEffect(() => {
    if (!isPhone()) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    api.get<{ tariffs: Tariff[] }>(`/mobility/tariffs?country=${country}`).then((r) => setTariffs(r.tariffs.filter((t) => t.service === "go"))).catch(() => setTariffs([]));
  }, [country]);

  useEffect(() => {
    if (!user) return;
    api.get<{ wallets: { currency: string; balanceMinor: number; bonusMinor: number }[]; referral: { bonusRateBp: number } }>("/me/wallet")
      .then((r) => { setWallet(r.wallets[0] ?? null); setBonusBp(r.referral.bonusRateBp); }).catch(() => setWallet(null));
    // Recent destinations, newest first, each place once.
    api.get<{ rides: Ride[] }>("/mobility/rides").then((r) => {
      const seen = new Set<string>();
      const out: Recent[] = [];
      for (const ride of r.rides) {
        const key = ride.dropoffAddress.trim().toLowerCase();
        if (ride.service !== "go" || !key || seen.has(key)) continue;
        seen.add(key);
        out.push({ address: ride.dropoffAddress, point: { lat: ride.dropoffLat, lng: ride.dropoffLng } });
        if (out.length >= 6) break;
      }
      setRecents(out);
    }).catch(() => setRecents([]));
  }, [user]);

  // City: the one nearest the pickup point, otherwise the account's city or Douala.
  useEffect(() => {
    if (!cities.length) return;
    const open = cities.filter((c) => c.launched !== false);
    const pool = open.length ? open : cities;
    const ref = pickup ?? me;
    const nearest = ref ? [...pool].sort((a, b) => haversineKm(ref, a) - haversineKm(ref, b))[0] : null;
    const id = nearest?.id ?? pool.find((c) => c.id === user?.cityId)?.id ?? pool.find((c) => c.slug === "douala")?.id ?? pool[0].id;
    if (id !== cityId) setCityId(id);
  }, [cities, pickup?.lat, pickup?.lng, me?.lat, me?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const city = cities.find((c) => c.id === cityId);
  // Without a position yet, show the city.
  useEffect(() => {
    if (city && !pickup && !me) map.current?.setView({ lat: city.lat, lng: city.lng }, 13);
  }, [city?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A city-specific price replaces the national one for the same vehicle.
  const allVehicles = useMemo(() => {
    const out = new Map<Vehicle, Tariff>();
    for (const t of tariffs ?? []) {
      if (t.cityId && t.cityId !== cityId) continue;
      const cur = out.get(t.vehicleType);
      if (!cur || (t.cityId && !cur.cityId)) out.set(t.vehicleType, t);
    }
    return [...out.values()];
  }, [tariffs, cityId]);
  const hourly = allVehicles.filter((t) => Number(t.perHourMinor) > 0);
  const vehicles = byHours ? hourly : allVehicles;

  useEffect(() => {
    if (vehicles.length && !vehicles.some((v) => v.vehicleType === vehicle)) setVehicle(vehicles[0].vehicleType);
  }, [vehicles.map((v) => v.vehicleType).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  // No more passengers than the vehicle carries (a 1-seat motorbike takes one, a 2-seat motorbike two).
  useEffect(() => { if (vehicle) setPassengers((n) => Math.min(n, MAX_PASSENGERS[vehicle] ?? 4)); }, [vehicle]);

  // Price of the trip for each vehicle, as soon as the trip is known.
  const ready = !!pickup && !!cityId && (byHours || !!dropoff);
  useEffect(() => {
    setQuotes({});
    if (!ready) return;
    const t = setTimeout(() => {
      for (const v of vehicles) {
        api.post<{ distanceM: number; priceMinor: number; currencyCode: string }>("/mobility/estimate", {
          service: "go", cityId, vehicleType: v.vehicleType, pickup, ...(dropoff ? { dropoff } : {}),
          billing, ...(byHours ? { hours } : {}),
        })
          .then((q) => setQuotes((all) => ({ ...all, [v.vehicleType]: q })))
          .catch((e: ApiRequestError) => setQuotes((all) => ({
            ...all,
            [v.vehicleType]: {
              error: e.code === "trip_below_min_distance" && v.minDistanceM
                ? `${(v.minDistanceM / 1000).toLocaleString(lang, { maximumFractionDigits: 1 })} km minimum`
                : errorText(e.code),
            },
          })));
      }
    }, 250);
    return () => clearTimeout(t);
  }, [ready, pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng, cityId, billing, hours, vehicles.map((v) => v.vehicleType).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const quote = vehicle ? quotes[vehicle] : undefined;
  const price = quote && "priceMinor" in quote ? quote : null;
  const spendable = wallet && price && wallet.currency === price.currencyCode ? wallet.balanceMinor + wallet.bonusMinor : null;
  const walletEnough = spendable != null && price != null && spendable >= price.priceMinor;
  useEffect(() => { setPay(walletEnough ? "wallet" : "cash"); }, [walletEnough]);

  /** Shows these points on the map (which stops above the sheet, or beside the side panel). */
  const focus = useCallback((points: Point[]) => {
    if (points.length) map.current?.fitPoints(points, 60);
  }, []);

  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSheetH(el.offsetHeight));
    ro.observe(el);
    setSheetH(el.offsetHeight);
    return () => ro.disconnect();
  }, [picking]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { map.current?.resize(); }, [sheetH]);

  const here = l("Ma position actuelle", "My current location");
  /** Finds the phone's position; with `target`, also makes it that point. */
  const locate = useCallback((silent = false, target?: "pickup" | "dropoff") => {
    if (!navigator.geolocation) {
      if (!silent) setError(l("La localisation n'est pas disponible sur cet appareil.", "Location is not available on this device."));
      return;
    }
    if (!silent) setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setMe(p);
        if (target === "dropoff") {
          setDropoff(p); setDropoffAddress(here); setDropoffPlace(undefined);
        } else if (target === "pickup") {
          setPickup(p); setPickupAddress(here); setPickupPlace(undefined);
        } else {
          setPickup((cur) => cur ?? p);
          setPickupAddress((cur) => cur || here);
        }
        focus([p]);
      },
      () => {
        setLocating(false);
        if (!silent) setError(l("Position introuvable. Choisissez le départ sur la carte.", "Location unavailable. Choose the pickup on the map."));
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  // The pickup starts at the phone's position.
  useEffect(() => { locate(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (picking) return;
    const pts = [pickup, byHours && !dropoff ? null : dropoff].filter(Boolean) as Point[];
    if (pts.length) focus(pts);
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng, picking, collapsed]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Pin mode: the point is where the map stops. `at` centres the map on a place found by the search. */
  const startPicking = (which: "pickup" | "dropoff", at?: Point) => {
    setError("");
    setSearching(null);
    setAdjusting(!!at);
    setPicking(which);
    const start = at ?? (which === "pickup" ? pickup : dropoff) ?? pickup ?? me;
    const m = map.current;
    if (!m) return;
    if (start) m.setView(start, Math.max(m.getZoom(), 17));
    else m.setZoom(Math.max(m.getZoom(), 15));
  };

  const confirmPoint = () => {
    const c = map.current?.getCenter();
    if (!c || !picking) return;
    const p = { lat: c.lat, lng: c.lng };
    const onMap = l("Point choisi sur la carte", "Point chosen on the map");
    if (picking === "pickup") {
      setPickup(p);
      if (!adjusting) { setPickupAddress(onMap); setPickupPlace(undefined); }
    } else {
      setDropoff(p);
      if (!adjusting) { setDropoffAddress(onMap); setDropoffPlace(undefined); }
    }
    if (!adjusting) setTimeout(() => nameInput.current?.select(), 80);
    setPicking(null);
    setAdjusting(false);
  };

  /** A place from the search: its name is kept, and the pin can still be moved a little. */
  const chooseFound = (which: "pickup" | "dropoff", f: FoundPlace) => {
    const name = placeWithRelation(f.district && !f.name.includes(f.district) ? `${f.name}, ${f.district}` : f.name, f.relation);
    const p = { lat: f.lat, lng: f.lng };
    if (which === "pickup") { setPickup(p); setPickupAddress(name); setPickupPlace(f.id); }
    else { setDropoff(p); setDropoffAddress(name); setDropoffPlace(f.id); }
    startPicking(which, p);
  };
  const chooseShared = (which: "pickup" | "dropoff", p: Point) => {
    const label = l("Position partagée", "Shared location");
    if (which === "pickup") { setPickup(p); setPickupAddress(label); setPickupPlace(undefined); }
    else { setDropoff(p); setDropoffAddress(label); setDropoffPlace(undefined); }
    startPicking(which, p);
  };

  const chooseRecent = (r: Recent) => { setDropoff(r.point); setDropoffAddress(r.address); setDropoffPlace("recent"); };
  const noDestination = () => { setBilling("duration"); setDropoff(null); setDropoffAddress(""); setDropoffPlace(undefined); };
  const onMapLabel = l("Point choisi sur la carte", "Point chosen on the map");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!user) return navigate(`/connexion?next=${encodeURIComponent("/go")}`);
    if (!pickup) return setError(l("Choisissez le départ.", "Choose the pickup."));
    if (!byHours && !dropoff) return setError(l("Choisissez la destination.", "Choose the destination."));
    setBusy(true);
    try {
      const r = await api.post<{ ride: { id: string } }>("/mobility/rides", {
        service: "go", cityId, vehicleType: vehicle, pickup, pickupAddress, pickupPlace,
        ...(dropoff ? { dropoff, dropoffAddress, dropoffPlace } : {}),
        billing, ...(byHours ? { hours } : {}),
        passengers,
        ...(forOther ? { recipientName: other.name, recipientPhone: other.phone } : {}),
        scheduledAt: later ? localInputToIso(when) : undefined,
        note: note || undefined,
        paymentMethod: pay,
      });
      navigate(`/courses/${r.ride.id}`);
    } catch (err) {
      const e2 = err as ApiRequestError;
      setError(e2.issues?.length ? errorText("validation_failed") : errorText(e2.code));
    } finally {
      setBusy(false);
    }
  };

  const name = user ? `${user.firstName} ${user.lastName}` : "";
  const unavailable = tariffs !== null && allVehicles.length === 0;

  return (
    <div className="fixed inset-0 z-50 bg-ivory md:relative md:inset-auto md:z-0 md:h-[min(820px,calc(100dvh-80px))] md:min-h-[600px]">
      <div className="absolute inset-x-0 top-0 md:left-[432px]" style={{ bottom: isPhone() ? sheetH : 0 }}>
        <RideMap
          center={city ? { lat: city.lat, lng: city.lng } : { lat: 4.0511, lng: 9.7679 }}
          pickup={picking === "pickup" ? null : pickup}
          dropoff={picking === "dropoff" || (byHours && !dropoffAddress) ? null : dropoff}
          me={me}
          bare
          zoomControl={false}
          autoFit={false}
          onReady={(m) => { map.current = m; }}
          className="h-full"
        />
        {picking && (
          // Pin in the middle of the map: the point is where the map stops.
          <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-full">
            <svg width="38" height="50" viewBox="0 0 30 40" aria-hidden="true" className="drop-shadow-lg">
              <path d="M15 0C6.7 0 0 6.6 0 14.8 0 26 15 40 15 40s15-14 15-25.2C30 6.6 23.3 0 15 0z" fill={picking === "pickup" ? "#144535" : "#bb9043"} />
              <circle cx="15" cy="14.5" r="8" fill="#fff" />
              <text x="15" y="19" textAnchor="middle" fontSize="11" fontWeight="700" fill={picking === "pickup" ? "#144535" : "#bb9043"}>{picking === "pickup" ? "A" : "B"}</text>
            </svg>
          </div>
        )}
      </div>

      {/* Buttons over the map */}
      <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/"))}
        aria-label={l("Retour", "Back")}
        className="absolute left-4 z-10 flex h-12 w-12 items-center justify-center rounded-full bg-white text-ink shadow-lg md:hidden"
        style={{ top: "calc(env(safe-area-inset-top) + 12px)" }}>
        <ArrowLeft className="h-5 w-5" aria-hidden="true" />
      </button>
      <button type="button" onClick={() => locate(false)} disabled={locating}
        aria-label={l("Ma position", "My location")}
        className="absolute right-4 z-10 flex h-12 w-12 items-center justify-center rounded-full bg-white text-brand-700 shadow-lg disabled:opacity-60"
        style={{ top: "calc(env(safe-area-inset-top) + 12px)" }}>
        <LocateFixed className={`h-5 w-5 ${locating ? "animate-pulse" : ""}`} aria-hidden="true" />
      </button>

      {searching && (
        <PlaceSearch
          lang={lang}
          which={searching}
          initial={(() => {
            const v = searching === "pickup" ? pickupAddress : dropoffAddress;
            return v === here || v === onMapLabel || v === l("Position partagée", "Shared location") ? "" : v;
          })()}
          country={country}
          near={pickup ?? me ?? (city ? { lat: city.lat, lng: city.lng } : null)}
          onPick={(f) => chooseFound(searching, f)}
          onShared={(p) => chooseShared(searching, p)}
          onMap={() => startPicking(searching)}
          onMyPosition={() => { const w = searching; setSearching(null); locate(false, w); }}
          onClose={() => setSearching(null)}
        />
      )}

      {picking ? (
        <>
          <div ref={sheet} className="absolute inset-x-0 bottom-0 z-10 space-y-3 rounded-t-3xl bg-white p-5 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] md:inset-x-auto md:bottom-4 md:left-4 md:w-[400px] md:rounded-2xl"
            style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 20px)" }}>
            <p className="font-display text-lg font-bold text-ink">
              {adjusting
                ? l("Ajustez l'épingle si besoin", "Adjust the pin if needed")
                : picking === "pickup" ? l("Placez le départ sous l'épingle", "Put the pickup under the pin") : l("Placez la destination sous l'épingle", "Put the destination under the pin")}
            </p>
            <div className="grid grid-cols-[1fr_2fr] gap-2">
              <button type="button" className="btn-outline py-3" onClick={() => { setPicking(null); setAdjusting(false); }}>{l("Annuler", "Cancel")}</button>
              <button type="button" className="btn-primary py-3" onClick={confirmPoint}>{adjusting ? l("Confirmer", "Confirm") : l("Valider ce point", "Use this point")}</button>
            </div>
          </div>
        </>
      ) : (
        <div ref={sheet}
          className="absolute inset-x-0 bottom-0 z-10 flex max-h-[78dvh] flex-col rounded-t-3xl bg-white shadow-[0_-8px_30px_rgba(0,0,0,0.12)] md:inset-x-auto md:bottom-4 md:left-4 md:top-4 md:max-h-none md:w-[400px] md:rounded-2xl">
          <button type="button" onClick={() => setCollapsed((c) => !c)} className="flex w-full justify-center pb-2 pt-3 md:hidden"
            aria-label={collapsed ? l("Agrandir", "Expand") : l("Réduire", "Collapse")} aria-expanded={!collapsed}>
            <span className="h-1.5 w-12 rounded-full bg-slate-300" />
          </button>

          <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 pb-4 md:pt-5">
              <p className="hidden font-display text-2xl font-bold text-ink md:block">NOHIVO <span className="text-gold-500">GO</span></p>

              <div className="grid grid-cols-2 rounded-full bg-slate-100 p-1 text-sm font-semibold" role="tablist">
                <button type="button" role="tab" aria-selected={!byHours} onClick={() => setBilling("distance")}
                  className={`rounded-full py-2.5 transition ${!byHours ? "bg-brand-800 text-white shadow" : "text-slate-600"}`}>
                  {l("À la distance", "By distance")}
                </button>
                <button type="button" role="tab" aria-selected={byHours} disabled={tariffs !== null && hourly.length === 0}
                  onClick={() => setBilling("duration")}
                  className={`rounded-full py-2.5 transition disabled:text-slate-400 ${byHours ? "bg-brand-800 text-white shadow" : "text-slate-600"}`}>
                  {l("À la durée", "By the hour")}
                  {tariffs !== null && hourly.length === 0 && <span className="ml-1 text-xs font-normal">· {l("bientôt", "soon")}</span>}
                </button>
              </div>

              {unavailable ? (
                <p className="py-6 text-center text-slate-600">
                  {l("NOHIVO GO n'est pas encore disponible dans votre pays.", "NOHIVO GO is not available in your country yet.")}
                </p>
              ) : collapsed ? null : (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <h1 className="font-display text-2xl font-bold leading-tight text-ink">
                      {byHours ? l("Un chauffeur à l'heure", "A driver by the hour") : l("Où allez-vous ?", "Where to?")}
                    </h1>
                    {user && (
                      <div className="relative shrink-0">
                        <button type="button" onClick={() => setWhoOpen((o) => !o)} aria-expanded={whoOpen}
                          className="flex items-center gap-2 rounded-full border border-slate-200 py-1 pl-3 pr-1 text-sm">
                          <span className="text-left leading-tight">
                            <span className="block text-[11px] text-slate-500">{l("Pour", "For")}</span>
                            <span className="block font-semibold text-ink">{forOther ? l("Un proche", "Someone else") : l("Moi", "Me")}</span>
                          </span>
                          {forOther
                            ? <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gold-100 text-gold-700"><UsersRound className="h-4 w-4" aria-hidden="true" /></span>
                            : <Avatar name={name} src={fileUrl(user.avatarKey)} size="h-9 w-9 text-xs" />}
                          <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
                        </button>
                        {whoOpen && (
                          <div className="absolute right-0 top-full z-20 mt-1 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                            {[false, true].map((o) => (
                              <button key={String(o)} type="button" onClick={() => { setForOther(o); setWhoOpen(false); }}
                                className={`flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-brand-50 ${forOther === o ? "font-semibold text-brand-700" : "text-ink"}`}>
                                {o ? <UsersRound className="h-4 w-4" aria-hidden="true" /> : <UserRound className="h-4 w-4" aria-hidden="true" />}
                                {o ? l("Un proche", "Someone else") : l("Moi", "Me")}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Pickup and destination, joined by a dotted line */}
                  <div className="relative space-y-2">
                    <span className="absolute left-[15px] top-9 h-[calc(100%-4.5rem)] border-l-2 border-dotted border-slate-300" aria-hidden="true" />
                    {([
                      { which: "pickup" as const, letter: "A", tone: "bg-brand-50 text-brand-700", label: l("Départ", "Pickup"), value: pickupAddress, point: pickup },
                      { which: "dropoff" as const, letter: "B", tone: "bg-gold-100 text-gold-700", label: byHours ? l("Destination (facultatif)", "Destination (optional)") : l("Destination", "Destination"), value: dropoffAddress, point: dropoff },
                    ]).map((f) => (
                      <div key={f.which} className="flex items-center gap-3">
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${f.tone}`}>{f.letter}</span>
                        <div className="flex min-w-0 flex-1 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 py-1 pl-3 pr-1">
                          <button type="button" onClick={() => setSearching(f.which)} className="min-w-0 flex-1 py-1 text-left">
                            <span className="block text-[11px] text-slate-500">{f.label}</span>
                            <span className={`block truncate text-sm ${f.point && f.value ? "font-semibold text-ink" : "text-slate-400"}`}>
                              {f.point && f.value ? f.value : f.which === "pickup" ? l("D'où partez-vous ?", "Where are you?") : l("Où allez-vous ?", "Where to?")}
                            </span>
                          </button>
                          <button type="button" onClick={() => startPicking(f.which, f.point ?? undefined)}
                            aria-label={f.which === "pickup" ? l("Ajuster le départ sur la carte", "Adjust the pickup on the map") : l("Ajuster la destination sur la carte", "Adjust the destination on the map")}
                            className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-brand-700">
                            {f.point ? <PencilLine className="h-5 w-5" aria-hidden="true" /> : <Plus className="h-5 w-5" aria-hidden="true" />}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* A point chosen on the map can be given a name for the driver. */}
                  {[
                    { show: !!pickup && pickupAddress === onMapLabel, value: pickupAddress, set: setPickupAddress, label: l("Nom du lieu de départ", "Name of the pickup place") },
                    { show: !!dropoff && dropoffAddress === onMapLabel, value: dropoffAddress, set: setDropoffAddress, label: l("Nom du lieu d'arrivée", "Name of the destination") },
                  ].filter((n) => n.show).map((n) => (
                    <input key={n.label} ref={nameInput} className="input" maxLength={255} aria-label={n.label}
                      value={n.value === onMapLabel ? "" : n.value} onChange={(e) => n.set(e.target.value || onMapLabel)}
                      placeholder={`${n.label} : ${l("ex. portail vert après la pharmacie", "e.g. green gate after the pharmacy")}`} />
                  ))}

                  {byHours && (
                    <div className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-2">
                      <span className="text-sm font-medium text-ink">{l("Durée", "Duration")}</span>
                      <span className="flex items-center gap-3">
                        <button type="button" aria-label={l("Moins", "Less")} onClick={() => setHours((h) => Math.max(1, h - 1))} disabled={hours <= 1}
                          className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 disabled:opacity-40"><Minus className="h-4 w-4" aria-hidden="true" /></button>
                        <span className="w-12 text-center font-display text-xl font-bold text-ink">{hours} h</span>
                        <button type="button" aria-label={l("Plus", "More")} onClick={() => setHours((h) => Math.min(MAX_HOURS, h + 1))} disabled={hours >= MAX_HOURS}
                          className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 disabled:opacity-40"><Plus className="h-4 w-4" aria-hidden="true" /></button>
                      </span>
                    </div>
                  )}

                  {forOther && (
                    <div className="grid gap-2 rounded-xl bg-gold-50 p-3">
                      <input className="input" required minLength={2} maxLength={120} value={other.name} onChange={(e) => setOther({ ...other, name: e.target.value })}
                        placeholder={l("Nom du passager", "Passenger's name")} />
                      <PhoneInput value={other.phone} onChange={(phone) => setOther({ ...other, phone })} country={country} required />
                    </div>
                  )}

                  {!ready && (
                    <div>
                      <p className="mb-2 text-xs font-medium text-slate-500">{l("Récents", "Recent")}</p>
                      <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
                        {!byHours && hourly.length > 0 && (
                          <button type="button" onClick={noDestination}
                            className="flex w-36 shrink-0 flex-col justify-between gap-2 rounded-2xl border border-brand-200 bg-brand-50 p-3 text-left text-sm font-semibold text-brand-800">
                            <CornerDownRight className="h-4 w-4" aria-hidden="true" />{l("Sans destination", "No destination")}
                          </button>
                        )}
                        {recents.map((r) => (
                          <button key={r.address} type="button" onClick={() => chooseRecent(r)}
                            className="flex w-36 shrink-0 flex-col justify-between gap-2 rounded-2xl border border-slate-200 p-3 text-left text-sm font-medium text-ink">
                            <Clock3 className="h-4 w-4 text-slate-400" aria-hidden="true" /><span className="line-clamp-2">{r.address}</span>
                          </button>
                        ))}
                        {recents.length === 0 && (byHours || hourly.length === 0) && <p className="text-sm text-slate-400">{l("Vos trajets apparaîtront ici.", "Your trips will show here.")}</p>}
                      </div>
                    </div>
                  )}

                  {city?.launched === false && <Alert kind="info">{l(`NOHIVO n'est pas encore lancé à ${city.name}.`, `NOHIVO has not launched in ${city.name} yet.`)}</Alert>}

                  {ready && (
                    <>
                      <div role="radiogroup" aria-label={l("Véhicule", "Vehicle")} className="grid gap-2">
                        {vehicles.map((t) => {
                          const Icon = vehicleIcons[t.vehicleType];
                          const q = quotes[t.vehicleType];
                          const on = vehicle === t.vehicleType;
                          return (
                            <button type="button" role="radio" aria-checked={on} key={t.vehicleType} onClick={() => setVehicle(t.vehicleType)}
                              className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition ${on ? "border-brand-700 bg-brand-50 ring-2 ring-brand-200" : "border-slate-200"}`}>
                              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${on ? "bg-brand-700 text-gold-300" : "bg-slate-100 text-brand-700"}`}>
                                <Icon className="h-6 w-6" aria-hidden="true" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block font-semibold text-ink">{vehicleLabel(t.vehicleType, lang)}</span>
                                <span className="block text-xs text-slate-500">
                                  {[
                                    byHours
                                      ? `${formatMoney(t.perHourMinor, t.currencyCode, lang)} / h`
                                      : q && "distanceM" in q ? `${(q.distanceM / 1000).toLocaleString(lang, { maximumFractionDigits: 1 })} km` : "",
                                    vehicleHint(t.vehicleType, lang),
                                    MAX_PASSENGERS[t.vehicleType] ? l(`${MAX_PASSENGERS[t.vehicleType]} place${MAX_PASSENGERS[t.vehicleType]! > 1 ? "s" : ""}`, `${MAX_PASSENGERS[t.vehicleType]} seat${MAX_PASSENGERS[t.vehicleType]! > 1 ? "s" : ""}`) : "",
                                  ].filter(Boolean).join(" · ")}
                                </span>
                              </span>
                              <span className="text-right font-display text-lg font-bold text-ink">
                                {!q ? <span className="text-sm font-normal text-slate-400">…</span> : "error" in q ? <span className="text-xs font-normal text-red-700">{q.error}</span> : formatMoney(q.priceMinor, q.currencyCode, lang)}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap gap-2 text-sm">
                        <button type="button" onClick={() => setLater((v) => !v)}
                          className={`rounded-full border px-3 py-1.5 ${later ? "border-brand-700 bg-brand-50 font-semibold text-brand-800" : "border-slate-200 text-ink"}`}>
                          {later ? l("Programmée", "Scheduled") : l("Maintenant", "Now")}
                        </button>
                        {vehicle && (MAX_PASSENGERS[vehicle] ?? 4) > 1 && (
                          <span className="flex items-center gap-2 rounded-full border border-slate-200 px-2 py-0.5">
                            <button type="button" aria-label={l("Moins de passagers", "Fewer passengers")} onClick={() => setPassengers((n) => Math.max(1, n - 1))} className="p-1"><Minus className="h-3.5 w-3.5" aria-hidden="true" /></button>
                            <span>{passengers} {l(passengers > 1 ? "passagers" : "passager", passengers > 1 ? "passengers" : "passenger")}</span>
                            <button type="button" aria-label={l("Plus de passagers", "More passengers")} onClick={() => setPassengers((n) => Math.min(vehicle ? MAX_PASSENGERS[vehicle] ?? 4 : 4, n + 1))} className="p-1"><Plus className="h-3.5 w-3.5" aria-hidden="true" /></button>
                          </span>
                        )}
                        <button type="button" onClick={() => setShowNote((v) => !v)}
                          className={`rounded-full border px-3 py-1.5 ${showNote || note ? "border-brand-700 bg-brand-50 font-semibold text-brand-800" : "border-slate-200 text-ink"}`}>
                          {l("Précision", "Note")}
                        </button>
                      </div>
                      {later && <input type="datetime-local" className="input" value={when} onChange={(e) => setWhen(e.target.value)} required />}
                      {showNote && (
                        <textarea className="input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)}
                          placeholder={l("Ex. portail vert, appeler en arrivant", "e.g. green gate, call on arrival")} />
                      )}

                      {user && price && (
                        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={l("Paiement", "Payment")}>
                          <button type="button" role="radio" aria-checked={pay === "wallet"} disabled={!walletEnough} onClick={() => setPay("wallet")}
                            className={`rounded-xl border p-3 text-left text-sm disabled:opacity-50 ${pay === "wallet" ? "border-brand-700 ring-2 ring-brand-700/20" : "border-slate-200"}`}>
                            <span className="block font-semibold text-ink">{l("Portefeuille", "Wallet")}</span>
                            <span className="block text-xs text-brand-700">+{formatMoney(Math.floor((price.priceMinor * bonusBp) / 10000), price.currencyCode, lang)} {l("de bonus", "bonus")}</span>
                            <span className="block text-xs text-slate-500">{spendable != null ? formatMoney(spendable, price.currencyCode, lang) : l("Rechargez pour l'utiliser", "Top up to use it")}</span>
                          </button>
                          <button type="button" role="radio" aria-checked={pay === "cash"} onClick={() => setPay("cash")}
                            className={`rounded-xl border p-3 text-left text-sm ${pay === "cash" ? "border-brand-700 ring-2 ring-brand-700/20" : "border-slate-200"}`}>
                            <span className="block font-semibold text-ink">{l("Espèces", "Cash")}</span>
                            <span className="block text-xs text-slate-500">{l("Au chauffeur", "To the driver")}</span>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                  {error && <Alert>{error}</Alert>}
                </>
              )}
            </div>

            {!unavailable && !collapsed && ready && (
              <div className="border-t border-slate-100 px-5 pt-3" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 16px)" }}>
                <button className="btn-gold w-full py-3.5 text-base" disabled={busy || (!!user && !price) || city?.launched === false}>
                  {!user ? l("Se connecter pour commander", "Log in to order")
                    : busy ? l("Envoi…", "Sending…")
                    : `${l("Commander", "Order")}${price ? ` · ${formatMoney(price.priceMinor, price.currencyCode, lang)}` : ""}`}
                </button>
              </div>
            )}
            {(collapsed || !ready) && <div style={{ height: "calc(env(safe-area-inset-bottom) + 8px)" }} />}
          </form>
        </div>
      )}
    </div>
  );
}
