import { lazy, Suspense, useEffect, useRef } from "react";
import { X } from "lucide-react";
import { Spinner } from "./ui";
import { useI18n } from "../lib/i18n";

/**
 * The conditions, the refund policy and the privacy policy, opened over the current screen.
 * Romaric (21/12/2026): reading the conditions while signing up a hotel in PLACE must not send the owner to NOHIVO.
 * So the professional apps (PLACE, WORKERS, STORE, RIDE, LINGO) show these documents here, without leaving the app
 * and without losing what was typed in the form. The phone's back button closes the sheet.
 */
export type DocumentKey = "conditions" | "remboursement" | "confidentialite";

const Terms = lazy(() => import("../pages/info/Refund").then((m) => ({ default: m.TermsPage })));
const Refund = lazy(() => import("../pages/info/Refund").then((m) => ({ default: m.RefundPage })));
const Privacy = lazy(() => import("../pages/info/Privacy").then((m) => ({ default: m.PrivacyPage })));

export function DocumentSheet({ doc, onClose }: { doc: DocumentKey | null; onClose: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!doc) return;
    // One history step for the sheet, so that the back button closes it instead of leaving the form.
    window.history.pushState({ ...(window.history.state ?? {}), nohivoSheet: doc }, "");
    let poppedByBack = false;
    const onPop = () => {
      poppedByBack = true;
      closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      // Closed with the button: take back the history step it added.
      if (!poppedByBack && window.history.state?.nohivoSheet === doc) window.history.back();
    };
  }, [doc]);

  if (!doc) return null;
  const title = doc === "conditions" ? l("Conditions générales", "Terms and conditions")
    : doc === "remboursement" ? l("Remboursement et annulation", "Refunds and cancellation")
    : l("Confidentialité", "Privacy");

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-ivory" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex min-h-14 items-center gap-3 border-b border-slate-200 bg-white px-4 pt-[env(safe-area-inset-top)]">
        <p className="flex-1 truncate font-display font-bold text-ink">{title}</p>
        <button type="button" onClick={onClose} className="flex min-h-[44px] items-center gap-1 rounded-lg px-3 text-sm font-semibold text-brand-700 hover:bg-slate-50">
          <X className="h-5 w-5" aria-hidden="true" />{l("Fermer", "Close")}
        </button>
      </div>
      <div ref={panelRef} tabIndex={-1} className="flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)] outline-none">
        <Suspense fallback={<div className="flex justify-center py-10"><Spinner /></div>}>
          {doc === "conditions" ? <Terms /> : doc === "remboursement" ? <Refund /> : <Privacy />}
        </Suspense>
      </div>
    </div>
  );
}
