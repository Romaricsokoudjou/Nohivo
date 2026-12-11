import { useState } from "react";
import { Check, Copy, ExternalLink, Monitor } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { openOnWebsite, PRO_SIGNUP_PATH, WEBSITE_URL } from "../lib/platform";
import { pick } from "../lib/lang";

/** Shown in the mobile apps: professionals create their account on the website. */
export function ProSignupOnWeb({ compact = false }: { compact?: boolean }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string, vars?: readonly (string | number)[]) => pick(lang, fr, en, vars);
  const [copied, setCopied] = useState(false);
  const address = WEBSITE_URL.replace(/^https:\/\//, "");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(WEBSITE_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={`rounded-2xl border border-gold-300/60 bg-gold-50 ${compact ? "p-4" : "p-6"}`}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-800 text-gold-300">
          <Monitor className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-ink">{l("Vous êtes professionnel ?", "Are you a professional?")}</p>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">
            {l(
              "L'inscription des professionnels et des entreprises prestataires se fait sur le site web NOHIVO, depuis un navigateur. Une fois inscrit, vous pourrez vous connecter dans l'application.",
              "Professionals and service companies sign up on the NOHIVO website, from a browser. Once registered, you can log in to the app.",
            )}
          </p>
          <button type="button" className="btn-gold mt-3" onClick={() => openOnWebsite(PRO_SIGNUP_PATH)}>
            {l("Ouvrir l'inscription sur le site", "Open sign-up on the website")}
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </button>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="break-all rounded-lg bg-white px-3 py-2 text-sm font-semibold text-brand-800 ring-1 ring-slate-200">{address}</span>
            <button type="button" onClick={copy} className="btn-outline px-3 py-2">
              {copied ? <Check className="h-4 w-4 text-brand-700" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
              {copied ? l("Adresse copiée", "Address copied") : l("Copier l'adresse", "Copy address")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
