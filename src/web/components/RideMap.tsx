import { useEffect, useRef } from "react";
import Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Point } from "../lib/mobility";

const pin = (color: string, letter: string) =>
  Leaflet.divIcon({
    className: "",
    iconSize: [30, 40],
    iconAnchor: [15, 40],
    html: `<svg width="30" height="40" viewBox="0 0 30 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M15 0C6.7 0 0 6.6 0 14.8 0 26 15 40 15 40s15-14 15-25.2C30 6.6 23.3 0 15 0z" fill="${color}"/>
      <circle cx="15" cy="14.5" r="8" fill="#fff"/>
      <text x="15" y="19" text-anchor="middle" font-family="Figtree, sans-serif" font-size="11" font-weight="700" fill="${color}">${letter}</text>
    </svg>`,
  });

const pickupIcon = pin("#144535", "A");
const dropoffIcon = pin("#bb9043", "B");
/** The phone's current position. */
const meIcon = Leaflet.divIcon({
  className: "",
  iconSize: [22, 22],
  iconAnchor: [11, 11],
  html: `<span style="display:block;width:22px;height:22px;border-radius:9999px;background:rgb(42 108 83 / .25)"><span style="position:absolute;left:5px;top:5px;width:12px;height:12px;border-radius:9999px;background:#2a6c53;border:2px solid #fff;box-shadow:0 1px 3px rgb(0 0 0 / .3)"></span></span>`,
});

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
  /** False: the parent moves the map itself (see onReady). */
  autoFit?: boolean;
  /** Gives the Leaflet map to the parent, e.g. to read its centre or move it. */
  onReady?: (map: Leaflet.Map) => void;
}

/** OpenStreetMap map with the pickup (A) and drop-off (B) points. */
export function RideMap({ center, pickup, dropoff, target = null, onPick, className = "h-72", bare = false, zoomControl = true, me = null, autoFit = true, onReady }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const markers = useRef<{ a?: Leaflet.Marker; b?: Leaflet.Marker; line?: Leaflet.Polyline; me?: Leaflet.Marker }>({});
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
    onReady?.(m);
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
    const mk = markers.current;
    mk.a?.remove();
    mk.b?.remove();
    mk.line?.remove();
    mk.a = pickup ? Leaflet.marker([pickup.lat, pickup.lng], { icon: pickupIcon }).addTo(m) : undefined;
    mk.b = dropoff ? Leaflet.marker([dropoff.lat, dropoff.lng], { icon: dropoffIcon }).addTo(m) : undefined;
    if (pickup && dropoff) {
      mk.line = Leaflet.polyline([[pickup.lat, pickup.lng], [dropoff.lat, dropoff.lng]], { color: "#144535", weight: 3, dashArray: "6 8" }).addTo(m);
      if (autoFit) m.fitBounds(Leaflet.latLngBounds([pickup.lat, pickup.lng], [dropoff.lat, dropoff.lng]), { padding: [40, 40], maxZoom: 16 });
    } else if ((pickup || dropoff) && autoFit) {
      const p = (pickup ?? dropoff)!;
      m.setView([p.lat, p.lng], Math.max(m.getZoom(), 14));
    }
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className={`z-0 w-full overflow-hidden ${bare ? "" : "rounded-xl border border-slate-200"} ${target ? "cursor-crosshair" : ""} ${className}`} />;
}
