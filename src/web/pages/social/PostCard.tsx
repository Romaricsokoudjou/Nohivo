import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Heart, MessageCircle, MoreHorizontal, Share2, Users } from "lucide-react";
import { api, fileUrl } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { BlueCheck } from "../../components/ui";
import { ago, fullName, REPORT_REASONS, socialApi, type SocialAuthor, type SocialPost } from "../../lib/social";

/** Round photo of a profile, or its initials, on the dark NOHIVO background. */
export function SocialAvatar({ a, size = "h-11 w-11 text-sm" }: { a: Pick<SocialAuthor, "firstName" | "lastName" | "avatarKey">; size?: string }) {
  const src = fileUrl(a.avatarKey);
  const initials = `${a.firstName[0] ?? ""}${a.lastName[0] ?? ""}`.toUpperCase();
  return src
    ? <img src={src} alt="" className={`${size} shrink-0 rounded-full object-cover`} />
    : <span className={`${size} flex shrink-0 items-center justify-center rounded-full bg-brand-600 font-extrabold text-gold-300`}>{initials}</span>;
}

export function WorkersBadge() {
  return <span className="ml-1.5 rounded-full bg-gold-400 px-1.5 py-px align-middle text-[10px] font-extrabold tracking-wide text-brand-950">WORKERS</span>;
}

/** One post of the feed: author, text, photo, J'aime, comments, share, and Commander for a professional. */
export function PostCard({ post, onChange, onRemoved, full = false }: { post: SocialPost; onChange?: (p: SocialPost) => void; onRemoved?: () => void; full?: boolean }) {
  const { lang } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [menu, setMenu] = useState<"" | "menu" | "report" | "reported">("");
  const [busy, setBusy] = useState(false);
  const img = fileUrl(post.imageKey);
  const link = `/fil/${post.id}`;

  const like = async () => {
    if (!user) return navigate("/connexion");
    if (busy) return;
    setBusy(true);
    const optimistic = { ...post, liked: !post.liked, likes: post.likes + (post.liked ? -1 : 1) };
    onChange?.(optimistic);
    try {
      const r = await socialApi.like(post);
      onChange?.({ ...post, liked: r.liked, likes: r.likes });
    } catch {
      onChange?.(post);
    } finally {
      setBusy(false);
    }
  };
  const share = async () => {
    const url = `${location.origin}${link}`;
    try {
      if (navigator.share) await navigator.share({ url, text: post.body?.slice(0, 100) ?? "NOHIVO" });
      else await navigator.clipboard.writeText(url);
    } catch { /* cancelled */ }
  };
  const remove = async () => {
    setMenu("");
    await api.del(`/social/posts/${post.id}`).catch(() => undefined);
    onRemoved?.();
  };
  const report = async (reason: string) => {
    await api.post(`/social/posts/${post.id}/report`, { reason }).catch(() => undefined);
    setMenu("reported");
  };

  return (
    <article className="flex flex-col gap-2.5 border-b border-white/10 px-4 pb-1 pt-3.5 text-white">
      <div className="flex items-center gap-2.5">
        <Link to={`/u/${post.author.handle}`} aria-label={fullName(post.author)}><SocialAvatar a={post.author} /></Link>
        <Link to={`/u/${post.author.handle}`} className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[15px] font-bold">
            {fullName(post.author)}{post.author.blueBadge && <BlueCheck className="ml-1 inline h-4 w-4 align-[-2px]" />}{post.author.proSlug && <WorkersBadge />}
          </span>
          <span className="flex items-center gap-1 text-[13px] text-brand-300">
            @{post.author.handle} · {ago(post.createdAt, lang)}
            {post.audience === "followers" && <Users className="h-3.5 w-3.5" aria-label={l("Abonnés seulement", "Followers only")} />}
          </span>
        </Link>
        <div className="relative">
          <button type="button" onClick={() => setMenu(menu ? "" : "menu")} aria-label={l("Plus", "More")} className="flex h-11 w-11 items-center justify-center rounded-full text-slate-300 hover:bg-white/10">
            <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
          </button>
          {menu && (
            <div className="absolute right-0 top-11 z-20 w-60 overflow-hidden rounded-xl border border-white/10 bg-[#141b18] py-1 shadow-xl">
              {menu === "menu" && (post.mine
                ? <button type="button" onClick={remove} className="block w-full px-4 py-3 text-left text-sm font-semibold text-red-300 hover:bg-white/5">{l("Supprimer la publication", "Delete post")}</button>
                : <button type="button" onClick={() => (user ? setMenu("report") : navigate("/connexion"))} className="block w-full px-4 py-3 text-left text-sm font-semibold hover:bg-white/5">{l("Signaler", "Report")}</button>)}
              {menu === "report" && REPORT_REASONS.map((r) => (
                <button key={r.key} type="button" onClick={() => report(r.key)} className="block w-full px-4 py-2.5 text-left text-sm hover:bg-white/5">{lang === "en" ? r.en : r.fr}</button>
              ))}
              {menu === "reported" && <p className="px-4 py-3 text-sm text-brand-200">{l("Merci, la publication est signalée.", "Thanks, the post is reported.")}</p>}
            </div>
          )}
        </div>
      </div>
      {post.body && (
        full
          ? <p className="whitespace-pre-line text-[15px] leading-snug">{post.body}</p>
          : <Link to={link} className="line-clamp-6 whitespace-pre-line text-[15px] leading-snug">{post.body}</Link>
      )}
      {img && <Link to={link}><img src={img} alt="" loading="lazy" className="max-h-[520px] w-full rounded-2xl bg-brand-900 object-cover" /></Link>}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-5 text-sm font-semibold text-slate-300">
          <button type="button" onClick={like} aria-pressed={post.liked} aria-label={l("J'aime", "Like")} className={`flex h-11 items-center gap-1.5 ${post.liked ? "text-red-400" : ""}`}>
            <Heart className="h-[22px] w-[22px]" fill={post.liked ? "currentColor" : "none"} aria-hidden="true" />{post.likes}
          </button>
          <Link to={link} aria-label={l("Commentaires", "Comments")} className="flex h-11 items-center gap-1.5"><MessageCircle className="h-[22px] w-[22px]" aria-hidden="true" />{post.comments}</Link>
          <button type="button" onClick={share} aria-label={l("Partager", "Share")} className="flex h-11 items-center"><Share2 className="h-[22px] w-[22px]" aria-hidden="true" /></button>
        </div>
        {post.author.proSlug && !post.mine && (
          <Link to={`/p/${post.author.proSlug}`} className="flex h-9 items-center rounded-lg bg-gold-400 px-3.5 text-sm font-extrabold text-brand-950 hover:bg-gold-300">{l("Commander", "Order")}</Link>
        )}
      </div>
    </article>
  );
}
