import { useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { useI18n } from "./i18n";
import { L } from "./jobs";

const KEY = "nohivo.parrain";

/** Keeps the sponsor code of a referral link (?parrain=CODE) for the whole visit, until the account is created. */
export function captureReferral(search: string) {
  const code = new URLSearchParams(search).get("parrain");
  if (code) {
    try { sessionStorage.setItem(KEY, code.trim().toUpperCase().slice(0, 20)); } catch { /* private mode */ }
  }
}

/** Sponsor code brought by a referral link during this visit, if any. */
export function storedReferral(): string {
  try { return sessionStorage.getItem(KEY) ?? ""; } catch { return ""; }
}

export function clearReferral() {
  try { sessionStorage.removeItem(KEY); } catch { /* private mode */ }
}

export const referralLink = (code: string, path = "/inscription") => `${window.location.origin}${path}?parrain=${encodeURIComponent(code)}`;

/** The person's code with buttons to copy it, copy the link and share the link. */
export function ShareCode({ code, path, message }: { code: string; path?: string; message: string }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const link = referralLink(code, path);
  const copy = async (what: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(what === "code" ? code : link);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch { /* clipboard refused: the code stays selectable */ }
  };
  const share = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: "NOHIVO", text: `${message} ${l("Mon code", "My code")} : ${code}`, url: link }); } catch { /* cancelled */ }
    } else {
      await copy("link");
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-brand-300 bg-brand-50 px-4 py-3">
        <span className="select-all font-mono text-2xl font-bold tracking-widest text-brand-900">{code}</span>
        <button type="button" className="btn-outline shrink-0 px-3 py-1.5 text-sm" onClick={() => copy("code")} aria-label={l("Copier le code", "Copy the code")}>
          {copied === "code" ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          <span className="ml-1">{copied === "code" ? l("Copié", "Copied") : l("Copier", "Copy")}</span>
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary px-4 py-2 text-sm" onClick={share}>
          <Share2 className="mr-1 h-4 w-4" aria-hidden="true" />{l("Partager mon lien", "Share my link")}
        </button>
        <button type="button" className="btn-outline px-4 py-2 text-sm" onClick={() => copy("link")}>
          {copied === "link" ? l("Lien copié", "Link copied") : l("Copier le lien", "Copy the link")}
        </button>
      </div>
    </div>
  );
}
