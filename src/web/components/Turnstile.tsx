import { useEffect, useRef, useState } from "react";
import { api, setTurnstileToken, TURNSTILE_USED_EVENT } from "../lib/api";
import { useI18n } from "../lib/i18n";

type TurnstileApi = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let siteKeyPromise: Promise<string | null> | null = null;
function siteKey() {
  siteKeyPromise ??= api
    .get<{ turnstileSiteKey: string | null }>("/auth/config")
    .then((r) => r.turnstileSiteKey)
    .catch(() => null);
  return siteKeyPromise;
}

let scriptPromise: Promise<TurnstileApi | null> | null = null;
function loadScript() {
  scriptPromise ??= new Promise((resolve) => {
    if (window.turnstile) return resolve(window.turnstile);
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => resolve(window.turnstile ?? null);
    s.onerror = () => resolve(null);
    document.head.appendChild(s);
  });
  return scriptPromise;
}

/**
 * Cloudflare Turnstile box (anti-robot) on the sign-up and sign-in forms. Shows nothing until the Turnstile keys are set
 * in Cloudflare; its answer goes with the next sign-up or sign-in, then the box asks for a new one.
 */
export function Turnstile() {
  const ref = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const { lang } = useI18n();

  useEffect(() => {
    let live = true;
    void siteKey().then((k) => live && setKey(k));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!key || !ref.current) return;
    let live = true;
    void loadScript().then((ts) => {
      if (!live || !ts || !ref.current) return;
      widget.current = ts.render(ref.current, {
        sitekey: key,
        language: lang === "en" ? "en" : "fr",
        theme: "light",
        callback: (token: string) => setTurnstileToken(token),
        "expired-callback": () => setTurnstileToken(null),
        "error-callback": () => setTurnstileToken(null),
      });
    });
    const onUsed = () => {
      if (widget.current && window.turnstile) window.turnstile.reset(widget.current);
    };
    window.addEventListener(TURNSTILE_USED_EVENT, onUsed);
    return () => {
      live = false;
      window.removeEventListener(TURNSTILE_USED_EVENT, onUsed);
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
      setTurnstileToken(null);
    };
  }, [key, lang]);

  if (!key) return null;
  return <div ref={ref} className="flex justify-center" />;
}
