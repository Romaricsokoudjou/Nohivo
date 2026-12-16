import { api } from "./api";

export type SocialAuthor = { id: string; handle: string; firstName: string; lastName: string; avatarKey: string | null; blueBadge: boolean; proSlug?: string | null };
export type SocialPost = {
  id: string;
  body: string | null;
  imageKey: string | null;
  audience: "public" | "followers";
  likes: number;
  comments: number;
  createdAt: string;
  liked: boolean;
  mine: boolean;
  author: SocialAuthor;
};
export type SocialComment = { id: string; body: string; createdAt: string; mine: boolean; author: SocialAuthor };
export type SocialProfile = {
  id: string;
  handle: string;
  handleChosen: boolean;
  firstName: string;
  lastName: string;
  avatarKey: string | null;
  bio: string | null;
  blueBadge: boolean;
  followers: number;
  following: number;
  likes: number;
  isMe: boolean;
  iFollow: boolean;
  pro: { slug: string; ratingAvg: number; ratingCount: number; trades: string[] } | null;
  suspendedUntil: string | null;
  /** Background picture behind the name (the professional banner when the person chose none). */
  coverKey: string | null;
  /** True when the person chose their own background picture (it can then be removed). */
  ownCover: boolean;
  /** Stories the viewer can watch now, and whether they have seen them all. */
  stories: number;
  storiesSeen: boolean;
};
export type SocialStory = {
  id: string;
  imageKey: string;
  caption: string | null;
  audience: "public" | "followers";
  createdAt: string;
  expiresAt: string;
  mine: boolean;
  seen: boolean;
  views: number | null;
  author: SocialAuthor;
};
export type StoryTrayItem = { author: SocialAuthor; count: number; latestAt: string; seen: boolean; mine: boolean };
/** Seconds each story stays on screen. */
export const STORY_SECONDS = 5;

export const fullName = (a: { firstName: string; lastName: string }) => `${a.firstName} ${a.lastName}`.trim();

/** Short counts in the profile header: 1 204, 1,3 k, 2,4 M. */
export function compact(n: number, lang: string) {
  const loc = lang === "en" ? "en-US" : "fr-FR";
  if (n < 10000) return new Intl.NumberFormat(loc).format(n);
  if (n < 1_000_000) return `${new Intl.NumberFormat(loc, { maximumFractionDigits: 1 }).format(n / 1000)} k`;
  return `${new Intl.NumberFormat(loc, { maximumFractionDigits: 1 }).format(n / 1_000_000)} M`;
}

/** « 2 h », « hier », « 3 déc. ». */
export function ago(iso: string, lang: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  const en = lang === "en";
  if (s < 60) return en ? "now" : "à l'instant";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  if (s < 172800) return en ? "yesterday" : "hier";
  return new Date(iso).toLocaleDateString(en ? "en-GB" : "fr-FR", { day: "numeric", month: "short" });
}

export const socialApi = {
  like: (p: SocialPost) => (p.liked ? api.del<{ likes: number; liked: boolean }>(`/social/posts/${p.id}/like`) : api.post<{ likes: number; liked: boolean }>(`/social/posts/${p.id}/like`)),
  follow: (handle: string, on: boolean) =>
    on ? api.post<{ profile: SocialProfile }>(`/social/profiles/${encodeURIComponent(handle)}/follow`) : api.del<{ profile: SocialProfile }>(`/social/profiles/${encodeURIComponent(handle)}/follow`),
};

export const REPORT_REASONS: { key: string; fr: string; en: string }[] = [
  { key: "scam", fr: "Arnaque", en: "Scam" },
  { key: "spam", fr: "Spam ou publicité", en: "Spam or advertising" },
  { key: "hate", fr: "Insultes ou propos haineux", en: "Insults or hate" },
  { key: "violence", fr: "Violence ou menace", en: "Violence or threat" },
  { key: "nudity", fr: "Nudité", en: "Nudity" },
  { key: "other", fr: "Autre", en: "Other" },
];
