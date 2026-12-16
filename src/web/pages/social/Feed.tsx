import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { Camera, ChevronLeft, Image as ImageIcon, Plus, Search, X } from "lucide-react";
import { api, ApiRequestError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { shrinkImage } from "../../lib/images";
import { useI18n } from "../../lib/i18n";
import { Spinner } from "../../components/ui";
import { ago, fullName, type SocialAuthor, type SocialComment, type SocialPost } from "../../lib/social";
import { PostCard, SocialAvatar, WorkersBadge } from "./PostCard";
import { SponsoredPost } from "./SponsoredPost";
import { useAds } from "../../lib/ads";
import { StoryTray } from "./Stories";

const FEED_AD_EVERY = 6;

/** Dark full-width page of the feed and profiles, as on the approved mockup. */
export function SocialShell({ children }: { children: React.ReactNode }) {
  return <div className="min-h-[calc(100vh-4rem)] bg-[#0b0f0d] text-white"><div className="mx-auto max-w-xl">{children}</div></div>;
}

function usePosts(path: string | null) {
  const [posts, setPosts] = useState<SocialPost[] | null>(null);
  const [more, setMore] = useState(false);
  const load = useCallback(async (before?: string) => {
    if (!path) return;
    const sep = path.includes("?") ? "&" : "?";
    const r = await api.get<{ posts: SocialPost[] }>(`${path}${before ? `${sep}before=${encodeURIComponent(before)}` : ""}`).catch(() => ({ posts: [] }));
    setPosts((old) => (before && old ? [...old, ...r.posts] : r.posts));
    setMore(r.posts.length >= 20);
  }, [path]);
  useEffect(() => { setPosts(null); void load(); }, [load]);
  const update = (p: SocialPost) => setPosts((old) => old?.map((x) => (x.id === p.id ? p : x)) ?? old);
  const remove = (id: string) => setPosts((old) => old?.filter((x) => x.id !== id) ?? old);
  const next = () => posts?.length && load(posts[posts.length - 1].createdAt);
  return { posts, more, update, remove, next };
}

export function PostList({ path, ads: withAds = false }: { path: string; ads?: boolean }) {
  const { lang } = useI18n();
  const { posts, more, update, remove, next } = usePosts(path);
  // One sponsored post after every six posts of the feed (NOHIVO ADS).
  const [ads, setAds] = useAds("feed", 3, null, withAds);
  if (!posts) return <div className="py-16"><Spinner /></div>;
  if (!posts.length) return <p className="px-4 py-16 text-center text-brand-300">{lang === "en" ? "No posts yet." : "Aucune publication pour l'instant."}</p>;
  return (
    <>
      {posts.map((p, i) => {
        const ad = (i + 1) % FEED_AD_EVERY === 0 ? ads[(i + 1) / FEED_AD_EVERY - 1] : undefined;
        return (
          <Fragment key={p.id}>
            <PostCard post={p} onChange={update} onRemoved={() => remove(p.id)} />
            {ad && <SponsoredPost ad={ad} onHidden={() => setAds(ads.filter((x) => x.id !== ad.id))} />}
          </Fragment>
        );
      })}
      {more && <button type="button" onClick={next} className="mx-auto my-6 block h-11 rounded-full bg-white/10 px-6 text-sm font-semibold hover:bg-white/15">{lang === "en" ? "More" : "Voir plus"}</button>}
    </>
  );
}

/** /fil: everyone's posts (« Pour toi ») or those of the followed profiles (« Abonnements »). */
export function FeedPage() {
  const { lang } = useI18n();
  const { user } = useAuth();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [params, setParams] = useSearchParams();
  const tab = params.get("onglet") === "abonnements" && user ? "following" : "all";
  const tabCls = (on: boolean) => `h-11 border-b-2 text-[15px] ${on ? "border-gold-400 font-bold text-white" : "border-transparent font-semibold text-brand-300"}`;
  return (
    <SocialShell>
      <div className="flex items-center justify-between px-4 pt-4">
        <h1 className="font-display text-[26px] text-white font-extrabold">{l("Fil", "Feed")}</h1>
        <Link to="/fil/chercher" aria-label={l("Rechercher des profils", "Find profiles")} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 hover:bg-white/15"><Search className="h-5 w-5" aria-hidden="true" /></Link>
      </div>
      <StoryTray />
      <div className="flex gap-6 border-b border-white/10 px-4 pt-1">
        <button type="button" className={tabCls(tab === "all")} onClick={() => setParams({}, { replace: true })}>{l("Pour toi", "For you")}</button>
        <button type="button" className={tabCls(tab === "following")} onClick={() => setParams(user ? { onglet: "abonnements" } : {}, { replace: true })}>{l("Abonnements", "Following")}</button>
      </div>
      <PostList key={tab} path={`/social/feed?tab=${tab}`} ads />
      <Link
        to={user ? "/fil/publier" : "/connexion"}
        aria-label={l("Nouvelle publication", "New post")}
        className="fixed bottom-[calc(env(safe-area-inset-bottom)+92px)] right-5 z-30 flex h-[58px] w-[58px] items-center justify-center rounded-full bg-gold-400 text-brand-950 shadow-[0_10px_24px_-8px_rgba(0,0,0,.6)] hover:bg-gold-300 md:bottom-8"
      >
        <Plus className="h-7 w-7" strokeWidth={2.6} aria-hidden="true" />
      </Link>
    </SocialShell>
  );
}

/** /fil/publier: a text, a photo, or both; seen by everyone or by the followers only. */
export function NewPostPage() {
  const { lang, errorText } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [audience, setAudience] = useState<"public" | "followers">("public");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const pick = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setPreview(URL.createObjectURL(f));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim() && !file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("body", body);
    form.set("audience", audience);
    if (file) form.set("file", await shrinkImage(file, 1600, 1600));
    try {
      const r = await api.post<{ id: string }>("/social/posts", form);
      navigate(`/fil/${r.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof ApiRequestError && err.code === "social_suspended"
        ? l("Vous ne pouvez pas publier pour le moment.", "You cannot post for now.")
        : errorText(err instanceof ApiRequestError ? err.code : ""));
      setBusy(false);
    }
  };
  if (!user) return null;
  const chip = (on: boolean) => `h-9 rounded-full px-3.5 text-sm ${on ? "bg-gold-400 font-bold text-brand-950" : "border border-brand-600 font-semibold text-brand-100"}`;
  return (
    <SocialShell>
      <form onSubmit={submit} className="flex flex-col gap-4 px-4 py-4">
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => navigate(-1)} className="h-11 text-base font-semibold text-slate-300">{l("Annuler", "Cancel")}</button>
          <button type="submit" disabled={busy || (!body.trim() && !file)} className="h-10 rounded-full bg-gold-400 px-5 text-[15px] font-extrabold text-brand-950 disabled:opacity-50">{busy ? "…" : l("Publier", "Post")}</button>
        </div>
        <div className="flex gap-3">
          <SocialAvatar a={user} />
          <label className="flex flex-1 flex-col">
            <span className="sr-only">{l("Texte de la publication", "Post text")}</span>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={5} autoFocus placeholder={l("Quoi de neuf ?", "What's new?")} className="resize-none border-0 bg-transparent py-2 text-lg leading-snug text-white placeholder:text-brand-400 focus:outline-none focus:ring-0" />
          </label>
        </div>
        {preview && (
          <div className="relative overflow-hidden rounded-2xl">
            <img src={preview} alt="" className="max-h-[420px] w-full object-cover" />
            <button type="button" onClick={() => { setFile(null); setPreview(null); }} aria-label={l("Retirer la photo", "Remove photo")} className="absolute right-2.5 top-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-black/60"><X className="h-5 w-5" aria-hidden="true" /></button>
          </div>
        )}
        <div className="flex gap-2.5">
          <button type="button" onClick={() => gallery.current?.click()} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 font-semibold hover:bg-white/15"><ImageIcon className="h-5 w-5" aria-hidden="true" />{l("Galerie", "Gallery")}</button>
          <button type="button" onClick={() => camera.current?.click()} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 font-semibold hover:bg-white/15"><Camera className="h-5 w-5" aria-hidden="true" />{l("Appareil photo", "Camera")}</button>
          <input ref={gallery} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pick(e.target.files?.[0])} />
          <input ref={camera} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={(e) => pick(e.target.files?.[0])} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-sm font-semibold text-brand-300">{l("Visible par", "Visible to")}</span>
          <button type="button" className={chip(audience === "public")} onClick={() => setAudience("public")}>{l("Tout le monde", "Everyone")}</button>
          <button type="button" className={chip(audience === "followers")} onClick={() => setAudience("followers")}>{l("Mes abonnés", "My followers")}</button>
        </div>
        {error && <p className="text-sm font-semibold text-red-300">{error}</p>}
      </form>
    </SocialShell>
  );
}

/** /fil/:id: one post with its comments. */
export function PostPage() {
  const { id = "" } = useParams();
  const { lang, errorText } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [data, setData] = useState<{ post: SocialPost; comments: SocialComment[] } | null | false>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.get<{ post: SocialPost; comments: SocialComment[] }>(`/social/posts/${id}`).then(setData).catch(() => setData(false)), [id]);
  useEffect(() => { void load(); }, [load]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setError(null);
    try {
      await api.post(`/social/posts/${id}/comments`, { body: text.trim() });
      setText("");
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError && err.code === "social_suspended" ? l("Vous ne pouvez pas commenter pour le moment.", "You cannot comment for now.") : errorText(err instanceof ApiRequestError ? err.code : ""));
    }
  };
  const removeComment = async (cid: string) => {
    await api.del(`/social/comments/${cid}`).catch(() => undefined);
    await load();
  };

  return (
    <SocialShell>
      <div className="flex items-center px-2 pt-2">
        <button type="button" onClick={() => navigate(-1)} aria-label={l("Retour", "Back")} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"><ChevronLeft className="h-6 w-6" aria-hidden="true" /></button>
      </div>
      {data === null && <div className="py-16"><Spinner /></div>}
      {data === false && <p className="px-4 py-16 text-center text-brand-300">{l("Cette publication n'existe plus.", "This post no longer exists.")}</p>}
      {data && (
        <>
          <PostCard full post={data.post} onChange={(p) => setData({ ...data, post: p })} onRemoved={() => navigate("/fil", { replace: true })} />
          <ul className="flex flex-col">
            {data.comments.map((c) => (
              <li key={c.id} className="flex gap-2.5 border-b border-white/5 px-4 py-3">
                <Link to={`/u/${c.author.handle}`}><SocialAvatar a={c.author} size="h-9 w-9 text-xs" /></Link>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] text-brand-300"><Link to={`/u/${c.author.handle}`} className="font-bold text-white">{fullName(c.author)}</Link> · {ago(c.createdAt, lang)}</p>
                  <p className="whitespace-pre-line text-[15px] leading-snug">{c.body}</p>
                </div>
                {(c.mine || data.post.mine) && (
                  <button type="button" onClick={() => removeComment(c.id)} aria-label={l("Supprimer le commentaire", "Delete comment")} className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-white/10"><X className="h-4 w-4" aria-hidden="true" /></button>
                )}
              </li>
            ))}
          </ul>
          {user
            ? (
              <form onSubmit={send} className="sticky bottom-[calc(env(safe-area-inset-bottom)+72px)] flex gap-2 border-t border-white/10 bg-[#0b0f0d] px-4 py-3 md:bottom-0">
                <label className="flex-1">
                  <span className="sr-only">{l("Votre commentaire", "Your comment")}</span>
                  <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder={l("Ajouter un commentaire", "Add a comment")} className="h-11 w-full rounded-full border-0 bg-white/10 px-4 text-white placeholder:text-brand-400 focus:ring-2 focus:ring-gold-400" />
                </label>
                <button type="submit" disabled={!text.trim()} className="h-11 rounded-full bg-gold-400 px-4 font-bold text-brand-950 disabled:opacity-50">{l("Envoyer", "Send")}</button>
              </form>
            )
            : <Link to="/connexion" className="mx-4 my-4 block rounded-xl bg-white/10 py-3 text-center font-semibold">{l("Se connecter pour commenter", "Sign in to comment")}</Link>}
          {error && <p className="px-4 pb-4 text-sm font-semibold text-red-300">{error}</p>}
        </>
      )}
    </SocialShell>
  );
}

export function ProfileRow({ p }: { p: SocialAuthor }) {
  return (
    <li>
      <Link to={`/u/${p.handle}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/5">
        <SocialAvatar a={p} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-bold">{fullName(p)}{p.proSlug && <WorkersBadge />}</span>
          <span className="text-sm text-brand-300">@{p.handle}</span>
        </span>
      </Link>
    </li>
  );
}

/** /fil/chercher: find a profile by name or @identifiant. */
export function FindPeoplePage() {
  const { lang } = useI18n();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<SocialAuthor[] | null>(null);
  useEffect(() => {
    const term = q.trim();
    if (!term) { setRows(null); return; }
    const t = setTimeout(() => {
      api.get<{ profiles: SocialAuthor[] }>(`/social/search?q=${encodeURIComponent(term)}`).then((r) => setRows(r.profiles)).catch(() => setRows([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <SocialShell>
      <div className="flex items-center gap-2 px-2 py-3">
        <button type="button" onClick={() => navigate(-1)} aria-label={l("Retour", "Back")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-white/10"><ChevronLeft className="h-6 w-6" aria-hidden="true" /></button>
        <label className="flex-1">
          <span className="sr-only">{l("Nom ou @identifiant", "Name or @handle")}</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus placeholder={l("Nom ou @identifiant", "Name or @handle")} className="h-11 w-full rounded-full border-0 bg-white/10 px-4 text-white placeholder:text-brand-400 focus:ring-2 focus:ring-gold-400" />
        </label>
      </div>
      {rows && !rows.length && <p className="px-4 py-10 text-center text-brand-300">{l("Aucun profil trouvé.", "No profile found.")}</p>}
      {rows && <ul>{rows.map((p) => <ProfileRow key={p.id} p={p} />)}</ul>}
    </SocialShell>
  );
}
