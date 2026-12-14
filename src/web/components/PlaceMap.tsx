import { useEffect, useRef } from "react";
import Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";

export interface MapPin { id: string; lat: number; lng: number; label: string; active?: boolean }

/**
 * OpenStreetMap map of NOHIVO PLACE: one price tag per establishment. A tap on a tag calls onSelect.
 * With a single pin and no label it shows the establishment's location.
 */
export function PlaceMap({ pins, onSelect, className = "h-80", center, zoom = 13 }: {
  pins: MapPin[]; onSelect?: (id: string) => void; className?: string; center?: { lat: number; lng: number }; zoom?: number;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const layer = useRef<Leaflet.LayerGroup | null>(null);
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    if (!el.current) return;
    const m = Leaflet.map(el.current, { zoomControl: true, attributionControl: true }).setView([center?.lat ?? 4.05, center?.lng ?? 9.7], zoom);
    Leaflet.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    map.current = m;
    layer.current = Leaflet.layerGroup().addTo(m);
    return () => { m.remove(); map.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const points: Leaflet.LatLngExpression[] = [];
    for (const p of pins) {
      const html = p.label
        ? `<span style="display:inline-block;transform:translate(-50%,-100%);white-space:nowrap;border-radius:999px;padding:4px 10px;font:700 12px Figtree,sans-serif;
            box-shadow:0 4px 12px rgba(6,26,20,.25);${p.active ? "background:#0f362a;color:#f3d58c" : "background:#fff;color:#0f362a;border:1px solid #d6c08a"}">${p.label.replace(/</g, "&lt;")}</span>`
        : `<svg width="30" height="40" viewBox="0 0 30 40" style="transform:translate(-50%,-100%)"><path d="M15 0C6.7 0 0 6.6 0 14.8 0 26 15 40 15 40s15-14 15-25.2C30 6.6 23.3 0 15 0z" fill="#144535"/><circle cx="15" cy="14.5" r="6" fill="#d4ad5f"/></svg>`;
      const icon = Leaflet.divIcon({ html, className: "", iconSize: [0, 0] });
      const mk = Leaflet.marker([p.lat, p.lng], { icon, keyboard: true, title: p.label }).addTo(g);
      mk.on("click", () => select.current?.(p.id));
      points.push([p.lat, p.lng]);
    }
    if (points.length === 1) m.setView(points[0], Math.max(m.getZoom(), 15));
    else if (points.length > 1) m.fitBounds(Leaflet.latLngBounds(points), { padding: [40, 40], maxZoom: 15 });
  }, [pins]);

  return <div ref={el} className={`z-0 w-full overflow-hidden rounded-2xl border border-slate-200 ${className}`} />;
}
