import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import type { Point } from "./mobility";

/** Seconds between two positions sent to the server. */
const SEND_EVERY_MS = 8_000;

export type ShareState = "off" | "waiting" | "on" | "denied" | "unavailable";

/**
 * NOHIVO RIDE: while `active` (online, or on a mission), follows the phone's position and sends it to the server
 * every few seconds. During a mission the server passes it on live to the client; nothing is sent otherwise.
 * Returns the last position, to show the driver where they are.
 */
export function useShareLocation(active: boolean) {
  const [position, setPosition] = useState<Point | null>(null);
  const [state, setState] = useState<ShareState>("off");
  const last = useRef(0);
  useEffect(() => {
    if (!active) { setState("off"); return; }
    if (!("geolocation" in navigator)) { setState("unavailable"); return; }
    setState("waiting");
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const point = { lat: p.coords.latitude, lng: p.coords.longitude };
        setPosition(point);
        setState("on");
        const now = Date.now();
        if (now - last.current < SEND_EVERY_MS) return;
        last.current = now;
        api.post("/mobility/courier/location", { ...point, accuracy: Math.round(p.coords.accuracy) }).catch(() => 0);
      },
      (e) => setState(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [active]);
  return { position, state };
}
