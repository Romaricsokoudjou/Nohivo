import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import "./styles.css";
import { I18nProvider } from "./lib/i18n";
import { ThemeProvider } from "./lib/theme";
import { AuthProvider } from "./lib/auth";
import { CallProvider } from "./lib/calls";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <AuthProvider>
          <BrowserRouter>
            <CallProvider>
              <App />
            </CallProvider>
          </BrowserRouter>
        </AuthProvider>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
);

// Lift the opening screen once the gold has filled the name (about 1.8 s after the page opened).
const splash = document.getElementById("nh-splash");
if (splash) {
  const opened = (window as unknown as { __nhSplashAt?: number }).__nhSplashAt ?? Date.now();
  const fill = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 400 : 1850;
  window.setTimeout(() => {
    splash.style.opacity = "0";
    window.setTimeout(() => splash.remove(), 400);
  }, Math.max(0, fill - (Date.now() - opened)));
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => null);
  });
}

// After a new version goes live, an app left open still asks for the old page files, which no longer exist.
// Reload once to pick up the new version instead of staying on « Chargement… » (at most once a minute).
window.addEventListener("vite:preloadError", (event) => {
  try {
    const last = Number(sessionStorage.getItem("nohivo-reload-at") ?? 0);
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem("nohivo-reload-at", String(Date.now()));
  } catch { return; /* storage refused: no reload, to avoid a loop */ }
  event.preventDefault();
  window.location.reload();
});
