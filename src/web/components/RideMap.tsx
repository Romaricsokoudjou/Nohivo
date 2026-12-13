import { useEffect, useRef, useState } from "react";
import Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Point } from "../lib/mobility";
import { loadGoogleMaps, type GoogleNs } from "../lib/googleMaps";
import { useI18n } from "../lib/i18n";

/** What a page can do with the map, whichever map is shown (Google Maps when a key is set, else OpenStreetMap). */
export interface MapHandle {
  getCenter(): Point;
  getZoom(): number;
  setView(p: Point, zoom: number): void;
  setZoom(zoom: number): void;
  /** Shows these points with this margin in pixels, at most at street level. */
  fitPoints(points: Point[], pad?: number): void;
  /** To call after the map's box changed size. */
  resize(): void;
}

interface Props {
  center: Point;
  pickup: Point | null;
  dropoff: Point | null;
  /** When set, a tap on the map places this point. */
  target?: "pickup" | "dropoff" | null;
  onPick?: (which: "pickup" | "dropoff", p: Point) => void;
  className?: string;
  /** Without rounded corners and border (full-screen maps). */
  bare?: boolean;
  zoomControl?: boolean;
  /** The phone's position, shown as a dot. */
  me?: Point | null;
  /** NOHIVO RIDE: live position of the driver or rider, shown with a vehicle marker. */
  driver?: Point | null;
  /** False: the parent moves the map itself (see onReady). */
  autoFit?: boolean;
  onReady?: (map: MapHandle) => void;
}

const GREEN = "#144535";
/** Driver marker: anthracite badge with a vehicle drawn in the NOHIVO RIDE green. */
const DRIVER_SVG = `<svg width="34" height="34" viewBox="0 0 34 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <circle cx="17" cy="17" r="16" fill="#15171a" stroke="#fff" stroke-width="2"/>
  <path d="M10 19.5l1.6-4.6A2 2 0 0 1 13.5 13.5h7a2 2 0 0 1 1.9 1.4l1.6 4.6v3.5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1h-8v1a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1z" fill="#4fbf8c"/>
  <circle cx="13" cy="20" r="1.2" fill="#15171a"/><circle cx="21" cy="20" r="1.2" fill="#15171a"/>
</svg>`;
const GOLD = "#bb9043";
const pinSvg = (color: string, letter: string) =>
  `<svg width="30" height="40" viewBox="0 0 30 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M15 0C6.7 0 0 6.6 0 14.8 0 26 15 40 15 40s15-14 15-25.2C30 6.6 23.3 0 15 0z" fill="${color}"/>
    <circle cx="15" cy="14.5" r="8" fill="#fff"/>
    <text x="15" y="19" text-anchor="middle" font-family="Figtree, sans-serif" font-size="11" font-weight="700" fill="${color}">${letter}</text>
  </svg>`;

/** Map of a ride with its pickup (A) and drop-off (B): Google Maps when the site has a key, OpenStreetMap otherwise. */
export function RideMap(props: Props) {
  const { lang } = useI18n();
  const [engine, setEngine] = useState<"pending" | "leaflet" | GoogleNs>("pending");
  useEffect(() => {
    let live = true;
    loadGoogleMaps(lang).then((g) => { if (live) setEngine(g ?? "leaflet"); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const box = `z-0 w-full overflow-hidden ${props.bare ? "" : "rounded-xl border border-slate-200"} ${props.target ? "cursor-crosshair" : ""} ${props.className ?? "h-72"}`;
  if (engine === "pending") return <div className={`${box} bg-slate-100`} />;
  return engine === "leaflet" ? <LeafletMap {...props} box={box} /> : <GoogleMap {...props} box={box} g={engine} />;
}

/* ------------------------------------------------------------------ */
/* Google Maps                                                         */
/* ------------------------------------------------------------------ */

function GoogleMap({ g, box, center, pickup, dropoff, target = null, onPick, zoomControl = true, me = null, driver = null, autoFit = true, onReady }: Props & { box: string; g: GoogleNs }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<GoogleNs>(null);
  const marks = useRef<{ a?: GoogleNs; b?: GoogleNs; line?: GoogleNs; me?: GoogleNs; driver?: GoogleNs }>({});
  const pickRef = useRef({ target, onPick });
  pickRef.current = { target, onPick };

  const icon = (color: string, letter: string) => ({
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(pinSvg(color, letter))}`,
    scaledSize: new g.maps.Size(30, 40),
    anchor: new g.maps.Point(15, 40),
  });

  const fit = (points: Point[], pad = 40) => {
    const m = map.current;
    if (!m || !points.length) return;
    if (points.length === 1) {
      m.setCenter(points[0]);
      m.setZoom(Math.max(m.getZoom() ?? 13, 15));
      return;
    }
    const bounds = new g.maps.LatLngBounds();
    points.forEach((p) => bounds.extend(p));
    m.fitBounds(bounds, pad);
    g.maps.event.addListenerOnce(m, "idle", () => { if (m.getZoom() > 16) m.setZoom(16); });
  };

  useEffect(() => {
    if (!el.current) return;
    const m = new g.maps.Map(el.current, {
      center, zoom: 13, disableDefaultUI: true, zoomControl, clickableIcons: false, gestureHandling: "greedy",
      keyboardShortcuts: false, fullscreenControl: false, streetViewControl: false, mapTypeControl: false,
    });
    m.addListener("click", (e: GoogleNs) => {
      const { target, onPick } = pickRef.current;
      if (target && onPick && e.latLng) onPick(target, { lat: e.latLng.lat(), lng: e.latLng.lng() });
    });
    map.current = m;
    onReady?.({
      getCenter: () => { const c = m.getCenter(); return { lat: c.lat(), lng: c.lng() }; },
      getZoom: () => m.getZoom() ?? 13,
      setView: (p, zoom) => { m.setCenter(p); m.setZoom(zoom); },
      setZoom: (zoom) => m.setZoom(zoom),
      fitPoints: fit,
      resize: () => g.maps.event.trigger(m, "resize"),
    });
    return () => {
      Object.values(marks.current).forEach((x) => x?.setMap(null));
      marks.current = {};
      map.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pickup && !dropoff && autoFit) { map.current?.setCenter(center); map.current?.setZoom(13); }
  }, [center.lat, center.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    marks.current.me?.setMap(null);
    marks.current.me = me
      ? new g.maps.Marker({
          map: m, position: me, clickable: false, zIndex: 1,
          icon: { path: g.maps.SymbolPath.CIRCLE, scale: 7, fillColor: "#2a6c53", fillOpacity: 1, strokeColor: "#fff", strokeWeight: 2 },
        })
      : undefined;
  }, [me?.lat, me?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!driver) { marks.current.driver?.setMap(null); marks.current.driver = undefined; return; }
    if (marks.current.driver) marks.current.driver.setPosition(driver);
    else marks.current.driver = new g.maps.Marker({
      map: m, position: driver, clickable: false, zIndex: 4,
      icon: { url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(DRIVER_SVG)}`, scaledSize: new g.maps.Size(34, 34), anchor: new g.maps.Point(17, 17) },
    });
  }, [driver?.lat, driver?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const mk = marks.current;
    mk.a?.setMap(null);
    mk.b?.setMap(null);
    mk.line?.setMap(null);
    mk.a = pickup ? new g.maps.Marker({ map: m, position: pickup, icon: icon(GREEN, "A"), zIndex: 3 }) : undefined;
    mk.b = dropoff ? new g.maps.Marker({ map: m, position: dropoff, icon: icon(GOLD, "B"), zIndex: 2 }) : undefined;
    if (pickup && dropoff) {
      mk.line = new g.maps.Polyline({
        map: m, path: [pickup, dropoff], strokeOpacity: 0,
        icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 1, strokeColor: GREEN, scale: 3 }, offset: "0", repeat: "14px" }],
      });
      if (autoFit) fit([pickup, dropoff]);
    } else if ((pickup || dropoff) && autoFit) {
      fit([(pickup ?? dropoff)!]);
    }
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className={box} />;
}

/* ------------------------------------------------------------------ */
/* OpenStreetMap (Leaflet), when no Google key is set                  */
/* ------------------------------------------------------------------ */

const leafletPin = (color: string, letter: string) =>
  Leaflet.divIcon({ className: "", iconSize: [30, 40], iconAnchor: [15, 40], html: pinSvg(color, letter) });
const pickupIcon = leafletPin(GREEN, "A");
const dropoffIcon = leafletPin(GOLD, "B");
const driverIcon = Leaflet.divIcon({ className: "", iconSize: [34, 34], iconAnchor: [17, 17], html: DRIVER_SVG });
const meIcon = Leaflet.divIcon({
  className: "",
  iconSize: [22, 22],
  iconAnchor: [11, 11],
  html: `<span style="display:block;width:22px;height:22px;border-radius:9999px;background:rgb(42 108 83 / .25)"><span style="position:absolute;left:5px;top:5px;width:12px;height:12px;border-radius:9999px;background:#2a6c53;border:2px solid #fff;box-shadow:0 1px 3px rgb(0 0 0 / .3)"></span></span>`,
});

function LeafletMap({ box, center, pickup, dropoff, target = null, onPick, zoomControl = true, me = null, driver = null, autoFit = true, onReady }: Props & { box: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const markers = useRef<{ a?: Leaflet.Marker; b?: Leaflet.Marker; line?: Leaflet.Polyline; me?: Leaflet.Marker; driver?: Leaflet.Marker }>({});
  const pickRef = useRef({ target, onPick });
  pickRef.current = { target, onPick };

  useEffect(() => {
    if (!el.current) return;
    const m = Leaflet.map(el.current, { zoomControl, attributionControl: true }).setView([center.lat, center.lng], 13);
    Leaflet.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    m.on("click", (e: Leaflet.LeafletMouseEvent) => {
      const { target, onPick } = pickRef.current;
      if (target && onPick) onPick(target, { lat: e.latlng.lat, lng: e.latlng.lng });
    });
    map.current = m;
    onReady?.({
      getCenter: () => { const c = m.getCenter(); return { lat: c.lat, lng: c.lng }; },
      getZoom: () => m.getZoom(),
      setView: (p, zoom) => m.setView([p.lat, p.lng], zoom),
      setZoom: (zoom) => m.setZoom(zoom),
      fitPoints: (points, pad = 40) => {
        if (points.length) m.fitBounds(points.map((p) => [p.lat, p.lng] as [number, number]), { padding: [pad, pad], maxZoom: 16 });
      },
      resize: () => m.invalidateSize(),
    });
    return () => {
      m.remove();
      map.current = null;
      markers.current = {};
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pickup && !dropoff && autoFit) map.current?.setView([center.lat, center.lng], 13);
  }, [center.lat, center.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    markers.current.me?.remove();
    markers.current.me = me ? Leaflet.marker([me.lat, me.lng], { icon: meIcon, interactive: false, zIndexOffset: -100 }).addTo(m) : undefined;
  }, [me?.lat, me?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!driver) { markers.current.driver?.remove(); markers.current.driver = undefined; return; }
    if (markers.current.driver) markers.current.driver.setLatLng([driver.lat, driver.lng]);
    else markers.current.driver = Leaflet.marker([driver.lat, driver.lng], { icon: driverIcon, interactive: false, zIndexOffset: 500 }).addTo(m);
  }, [driver?.lat, driver?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const mk = markers.current;
    mk.a?.remove();
    mk.b?.remove();
    mk.line?.remove();
    mk.a = pickup ? Leaflet.marker([pickup.lat, pickup.lng], { icon: pickupIcon }).addTo(m) : undefined;
    mk.b = dropoff ? Leaflet.marker([dropoff.lat, dropoff.lng], { icon: dropoffIcon }).addTo(m) : undefined;
    if (pickup && dropoff) {
      mk.line = Leaflet.polyline([[pickup.lat, pickup.lng], [dropoff.lat, dropoff.lng]], { color: GREEN, weight: 3, dashArray: "6 8" }).addTo(m);
      if (autoFit) m.fitBounds(Leaflet.latLngBounds([pickup.lat, pickup.lng], [dropoff.lat, dropoff.lng]), { padding: [40, 40], maxZoom: 16 });
    } else if ((pickup || dropoff) && autoFit) {
      const p = (pickup ?? dropoff)!;
      m.setView([p.lat, p.lng], Math.max(m.getZoom(), 14));
    }
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className={box} />;
}
