import { useEffect, useState } from "react";
import { api } from "./api";

/** An ad as a screen shows it (NOHIVO ADS). */
export type Ad = {
  id: string;
  title: string;
  body: string | null;
  imageKey: string | null;
  link: string;
  advertiser: { name: string; avatarKey: string | null };
  /** « Pourquoi cette pub ? »: the reasons, already in the person's language. */
  why: string[];
};

export type Placement = "home" | "feed" | "search";

/** The ads of one place on screen (nothing while loading or when there is none). */
export function useAds(placement: Placement, n = 1, q?: string | null, enabled = true) {
  const [ads, setAds] = useState<Ad[]>([]);
  useEffect(() => {
    if (!enabled || (placement === "search" && !q)) { setAds([]); return; }
    let alive = true;
    const query = new URLSearchParams({ placement, n: String(n), ...(q ? { q } : {}) });
    api.get<{ ads: Ad[] }>(`/ads/serve?${query}`).then((r) => { if (alive) setAds(r.ads); }).catch(() => { if (alive) setAds([]); });
    return () => { alive = false; };
  }, [placement, n, q, enabled]);
  return [ads, setAds] as const;
}

/** Counts the click, then opens the ad's page: a NOHIVO page in the app, a website in a new tab. */
export async function openAd(ad: Ad, navigate: (to: string) => void) {
  const click = api.post<{ link: string }>(`/ads/${ad.id}/click`).catch(() => ({ link: ad.link }));
  if (ad.link.startsWith("https://")) {
    // Opened at once, in the same gesture, so that the phone does not block the new tab.
    window.open(ad.link, "_blank", "noopener,noreferrer");
    return;
  }
  navigate((await click).link);
}

export const AD_REPORT_REASONS = [
  { key: "scam", fr: "Arnaque", en: "Scam" },
  { key: "shocking", fr: "Choquante", en: "Shocking" },
  { key: "false", fr: "Mensongère", en: "Misleading" },
  { key: "annoying", fr: "Trop souvent", en: "Too often" },
  { key: "other", fr: "Autre", en: "Other" },
] as const;

export type AdSettings = {
  consent: boolean | null;
  sources: Record<"place" | "search" | "shop" | "services" | "follows", boolean>;
  interests: { code: string; label: string; blocked: boolean }[];
  hidden: number;
};

export type Campaign = {
  id: string;
  placement: Placement;
  pricing: "day" | "views" | "click";
  status: "pending" | "active" | "paused" | "rejected" | "ended";
  title: string;
  body: string | null;
  imageKey: string | null;
  link: string;
  country: string;
  currency: string;
  unit: number;
  daily: number;
  days: number;
  reserved: number;
  spent: number;
  refunded: number;
  impressions: number;
  clicks: number;
  startsAt: string | null;
  endsAt: string | null;
  rejectReason: string | null;
  createdAt: string;
  interests: string[];
  keywords: string[];
  cities: string[];
};

export const PLACEMENT_LABEL: Record<Placement, [string, string]> = {
  home: ["Accueil", "Home"],
  feed: ["Fil", "Feed"],
  search: ["Recherche", "Search"],
};

export const STATUS_LABEL: Record<Campaign["status"], [string, string]> = {
  pending: ["À valider", "Under review"],
  active: ["En cours", "Running"],
  paused: ["En pause", "Paused"],
  rejected: ["Refusée", "Refused"],
  ended: ["Terminée", "Finished"],
};
