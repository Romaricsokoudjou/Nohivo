import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { localeOf, pick } from "./lang";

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

/** One short line under a name field, only when the name cannot be changed now. */
export function nameHint(rule: NameRule | null | undefined, lang: string): string | undefined {
  if (!rule || rule.canChange || !rule.nextAllowedAt) return undefined;
  const date = new Date(rule.nextAllowedAt).toLocaleDateString(localeOf(lang), { day: "numeric", month: "long" });
  return pick(lang, "Modifiable à nouveau le {0}.", "Can be changed again on {0}.", [date]);
}
