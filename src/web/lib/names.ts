import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

/** What the account may do with one of its names right now (see src/worker/lib/nameChanges.ts). */
export interface NameRule {
  rule: "user" | "pro";
  canChange: boolean;
  remaining: number;
  nextAllowedAt: string | null;
}

export interface NameRules {
  rule: "user" | "pro";
  user: NameRule;
  pro: NameRule | null;
  company: NameRule | null;
}

export function useNameRules() {
  const [rules, setRules] = useState<NameRules | null>(null);
  const reload = useCallback(() => {
    api.get<NameRules>("/me/name-rules").then(setRules).catch(() => setRules(null));
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { rules, reload };
}

/** One line shown under a name field. */
export function nameHint(rule: NameRule | null | undefined, lang: string): string | undefined {
  if (!rule) return undefined;
  const en = lang === "en";
  const date = rule.nextAllowedAt
    ? new Date(rule.nextAllowedAt).toLocaleDateString(en ? "en-GB" : "fr-FR", { day: "numeric", month: "long", year: "numeric" })
    : "";
  if (rule.rule === "user") {
    if (!rule.canChange) return en ? `Limit reached: you can change your name again on ${date}.` : `Limite atteinte : vous pourrez changer votre nom le ${date}.`;
    return en
      ? `You can change your name ${rule.remaining} more time${rule.remaining > 1 ? "s" : ""} over 30 days.`
      : `Vous pouvez encore changer votre nom ${rule.remaining} fois sur 30 jours.`;
  }
  if (!rule.canChange) return en ? `Next change possible on ${date} (one change every 30 days).` : `Prochain changement possible le ${date} (un changement tous les 30 jours).`;
  return en
    ? "You can change this name once. After that, you will have to wait 30 days."
    : "Vous pouvez changer ce nom une fois. Ensuite, il faudra attendre 30 jours.";
}
