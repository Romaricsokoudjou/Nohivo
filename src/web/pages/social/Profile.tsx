import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Camera, ChevronLeft, Menu, MessageCircle, Pencil, Plus, Share2, Star, UserPlus } from "lucide-react";
import { api, ApiRequestError, fileUrl } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { AVATAR_MAX, shrinkImage } from "../../lib/images";
import { StoryRing, StoryViewer } from "./Stories";
import { BlueCheck, Spinner } from "../../components/ui";
import { compact, fullName, socialApi, type SocialAuthor, type SocialPost, type SocialProfile } from "../../lib/social";
import { ProfileRow, SocialShell } from "./Feed";
import { SocialAvatar } from "./PostCard";

const iconBtn = "flex h-11 w-11 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur-sm hover:bg-black/45";
/** Size the background picture is reduced to before it is sent. */
const COVER_MAX = 1600;

/** Grid of a profile's posts: photos as they are, texts on a green tile. */
function PostGrid({ path }: { path: string }) {
  const { lang } = useI18n();
  const [posts, setPosts] = useState<SocialPost[] | null>(null);
  useEffect(() => {
    setPosts(null);
    api.get<{ posts: SocialPost[] }>(path).then((r) => setPosts(r.posts)).catch(() => setPosts([]));
  }, [path]);
  if (!posts) return <div className="py-12"><Spinner /></div>;
  if (!posts.length) return <p className="px-4 py-14 text-center text-brand-300">{lang === "en" ? "No posts yet." : "Aucune publication pour l'instant."}</p>;
  const tints = ["bg-brand-700", "bg-brand-600", "bg-brand-800", "bg-gold-700"];
  return (
    <div className="grid grid-cols-3 gap-0.5 py-0.5">
      {posts.map((p, i) => {
        const img = fileUrl(p.imageKey);
        return (
          <Link key={p.id} to={`/fil/${p.id}`} className={`relative aspect-[3/4] overflow-hidden ${tints[i % tints.length]}`}>
            {img
              ? <img src={img} alt="" loading="lazy" className="h-full w-full object-cover" />
              : <span className="line-clamp-6 p-2.5 text-[13px] font-semibold leading-snug">{p.body}</span>}
            <span className="absolute bottom-1.5 left-2 text-xs font-bold drop-shadow">♥ {compact(p.likes, lang)}</span>
          </Link>
        );
      })}
    </div>
  );
}

function ProfileView({ handle, me = false }: { handle: string; me?: boolean }) {
  const { lang } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [p, setP] = useState<SocialProfile | null | false>(null);
  const [tab, setTab] = useState<"posts" | "liked">("posts");
  const [busy, setBusy] = useState(false);
  const [watching, setWatching] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const coverInput = useRef<HTMLInputElement>(null);

  const load = useCallback(() => api.get<{ profile: SocialProfile }>(me ? "/social/me" : `/social/profiles/${encodeURIComponent(handle)}`).then((r) => setP(r.profile)).catch(() => setP(false)), [handle, me]);
  useEffect(() => {
    setP(null);
    void load();
  }, [load]);

  if (p === null) return <SocialShell><div className="py-20"><Spinner /></div></SocialShell>;
  if (p === false) return <SocialShell><p className="px-4 py-20 text-center text-brand-300">{l("Ce profil n'existe pas.", "This profile does not exist.")}</p></SocialShell>;

  const follow = async () => {
    if (!user) return navigate("/connexion");
    setBusy(true);
    try { setP((await socialApi.follow(p.handle, !p.iFollow)).profile); } finally { setBusy(false); }
  };
  const share = async () => {
    const url = `${location.origin}/u/${p.handle}`;
    try { if (navigator.share) await navigator.share({ url, title: fullName(p) }); else await navigator.clipboard.writeText(url); } catch { /* cancelled */ }
  };
  // Conversations are between a client and a professional: Message shows on a professional's profile.
  const message = async () => {
    if (!user) return navigate("/connexion");
    if (!p.pro) return;
    try {
      const r = await api.post<{ conversation: { id: string } }>("/conversations", { proSlug: p.pro.slug });
      navigate(`/messages/${r.conversation.id}`);
    } catch { navigate("/messages"); }
  };
  const changeCover = async (f: File | undefined) => {
    if (!f) return;
    setCoverBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", await shrinkImage(f, COVER_MAX, COVER_MAX));
      await api.post("/me/cover", fd);
      await load();
    } catch { /* the edit page shows errors; here the picture simply stays as it was */ } finally { setCoverBusy(false); }
  };
  const cover = fileUrl(p.coverKey);
  const avatar = <SocialAvatar a={p} size="h-[92px] w-[92px] text-3xl" />;
  const counter = (n: number, label: string, to?: string) => {
    const inner = <><span className="text-xl font-extrabold">{compact(n, lang)}</span><span className="text-[13px] text-brand-200">{label}</span></>;
    return to ? <Link to={to} className="flex flex-col">{inner}</Link> : <div className="flex flex-col">{inner}</div>;
  };
  const soft = "h-11 flex-1 rounded-xl bg-white/10 text-[15px] font-semibold hover:bg-white/15";
  const tabCls = (on: boolean) => `h-12 flex-1 border-b-2 text-sm ${on ? "border-gold-400 font-bold text-white" : "border-transparent font-semibold text-brand-300"}`;

  return (
    <SocialShell>
      <div className="relative isolate flex flex-col gap-3.5 bg-brand-900 px-4 pb-4 pt-4">
        {cover && (
          <div aria-hidden="true" className="absolute inset-x-0 top-0 -z-10 h-64 overflow-hidden">
            <img src={cover} alt="" className="h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-b from-brand-900/30 via-brand-900/60 to-brand-900" />
          </div>
        )}
        <div className="relative flex items-center justify-between">
          {p.isMe
            ? <Link to="/profil/modifier" aria-label={l("Modifier le profil", "Edit profile")} className={iconBtn}><Pencil className="h-5 w-5" aria-hidden="true" /></Link>
            : <button type="button" onClick={() => navigate(-1)} aria-label={l("Retour", "Back")} className={iconBtn}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>}
          <div className="flex gap-2.5">
            {p.isMe
              ? <>
                  <button type="button" onClick={() => coverInput.current?.click()} disabled={coverBusy} aria-label={l("Changer l'image de fond", "Change background picture")} className={iconBtn}>
                    {coverBusy ? <Spinner /> : <Camera className="h-5 w-5" aria-hidden="true" />}
                  </button>
                  <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void changeCover(e.target.files?.[0]); e.target.value = ""; }} />
                  <Link to="/fil/chercher" aria-label={l("Trouver des amis", "Find friends")} className={iconBtn}><UserPlus className="h-5 w-5" aria-hidden="true" /></Link>
                  <Link to="/compte" aria-label={l("Mon compte", "My account")} className={iconBtn}><Menu className="h-5 w-5" aria-hidden="true" /></Link>
                </>
              : <button type="button" onClick={share} aria-label={l("Partager", "Share")} className={iconBtn}><Share2 className="h-5 w-5" aria-hidden="true" /></button>}
          </div>
        </div>
        <div className={`relative flex items-start justify-between gap-3 ${cover ? "pt-16" : ""}`}>
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="flex items-center gap-1.5 font-display text-white text-[28px] font-extrabold leading-tight">
              <span className="min-w-0 break-words">{fullName(p)}</span>{p.blueBadge && <BlueCheck className="h-5 w-5 shrink-0" />}
            </h1>
            <p className="text-[15px] text-brand-200">@{p.handle}</p>
            {p.pro && (
              <div className="mt-1 flex flex-wrap gap-1.5">
                <span className="rounded-full bg-gold-400 px-2.5 py-1 text-xs font-extrabold text-brand-950">WORKERS</span>
                {p.pro.trades.map((t) => <span key={t} className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold">{t}</span>)}
              </div>
            )}
          </div>
          <div className="relative shrink-0">
            {p.stories > 0
              ? <button type="button" onClick={() => setWatching(true)} aria-label={l("Voir la story", "See the story")}><StoryRing seen={p.storiesSeen && !p.isMe}>{avatar}</StoryRing></button>
              : <span className="inline-flex rounded-full ring-[3px] ring-gold-400">{avatar}</span>}
            {p.isMe && (
              <Link to="/fil/story" aria-label={l("Ajouter une story", "Add a story")} className="absolute -bottom-1 -right-1 flex h-[34px] w-[34px] items-center justify-center rounded-full border-[3px] border-brand-900 bg-gold-400 text-brand-950">
                <Plus className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
        <div className="relative flex gap-7">
          {counter(p.following, l("Abonnements", "Following"), `/u/${p.handle}/abonnements`)}
          {counter(p.followers, l("Abonnés", "Followers"), `/u/${p.handle}/abonnes`)}
          {p.pro
            ? <div className="flex flex-col"><span className="flex items-center gap-1 text-xl font-extrabold">{p.pro.ratingAvg.toFixed(1).replace(".", lang === "en" ? "." : ",")}<Star className="h-4 w-4 fill-gold-400 text-gold-400" aria-hidden="true" /></span><span className="text-[13px] text-brand-200">{p.pro.ratingCount} {l("avis", "reviews")}</span></div>
            : counter(p.likes, l("J'aime", "Likes"))}
        </div>
        {p.bio && <p className="whitespace-pre-line text-[15px] leading-snug text-brand-50">{p.bio}</p>}
        {p.suspendedUntil && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-sm font-semibold text-red-200">{l(`Publication suspendue jusqu'au ${new Date(p.suspendedUntil).toLocaleDateString("fr-FR")}`, `Posting suspended until ${new Date(p.suspendedUntil).toLocaleDateString("en-GB")}`)}</p>}
        <div className="flex gap-2">
          {p.isMe
            ? <>
                <Link to="/profil/modifier" className={`${soft} flex items-center justify-center`}>{l("Modifier le profil", "Edit profile")}</Link>
                <button type="button" onClick={share} className={soft}>{l("Partager", "Share")}</button>
              </>
            : <>
                <button type="button" onClick={follow} disabled={busy} className={`h-11 flex-[1.2] rounded-xl text-[15px] font-extrabold ${p.iFollow ? "bg-white/10 text-white" : "bg-gold-400 text-brand-950 hover:bg-gold-300"}`}>
                  {p.iFollow ? l("Abonné", "Following") : l("S'abonner", "Follow")}
                </button>
                {p.pro && <button type="button" onClick={message} className={`${soft} flex items-center justify-center gap-1.5`}><MessageCircle className="h-4 w-4" aria-hidden="true" />{l("Message", "Message")}</button>}
                {p.pro && <Link to={`/p/${p.pro.slug}`} className="flex h-11 flex-1 items-center justify-center rounded-xl border border-gold-400 text-[15px] font-bold text-gold-300 hover:bg-gold-400/10">{l("Commander", "Order")}</Link>}
              </>}
        </div>
      </div>
      <div className="flex border-b border-white/10">
        <button type="button" className={tabCls(tab === "posts")} onClick={() => setTab("posts")}>{l("Publications", "Posts")}</button>
        {p.pro
          ? <Link to={`/p/${p.pro.slug}`} className={`${tabCls(false)} flex items-center justify-center`}>{l("Avis", "Reviews")}</Link>
          : <button type="button" className={tabCls(tab === "liked")} onClick={() => setTab("liked")}>{l("J'aime", "Likes")}</button>}
      </div>
      <PostGrid key={tab} path={`/social/profiles/${encodeURIComponent(p.handle)}/${tab === "posts" ? "posts" : "liked"}`} />
      {watching && <StoryViewer queue={[p.handle]} onClose={() => { setWatching(false); void load(); }} />}
    </SocialShell>
  );
}

/** /profil: my own profile. */
export function MyProfilePage() {
  return <ProfileView handle="" me />;
}

/** /u/:handle: someone's profile. */
export function UserProfilePage() {
  const { handle = "" } = useParams();
  return <ProfileView handle={handle} />;
}

/** /u/:handle/abonnes and /u/:handle/abonnements. */
export function FollowsPage({ list }: { list: "followers" | "following" }) {
  const { handle = "" } = useParams();
  const { lang } = useI18n();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [rows, setRows] = useState<SocialAuthor[] | null>(null);
  useEffect(() => {
    setRows(null);
    api.get<{ profiles: SocialAuthor[] }>(`/social/profiles/${encodeURIComponent(handle)}/${list}`).then((r) => setRows(r.profiles)).catch(() => setRows([]));
  }, [handle, list]);
  const tabCls = (on: boolean) => `h-12 flex-1 border-b-2 text-sm ${on ? "border-gold-400 font-bold" : "border-transparent font-semibold text-brand-300"}`;
  return (
    <SocialShell>
      <div className="flex items-center gap-2 px-2 pt-2">
        <button type="button" onClick={() => navigate(-1)} aria-label={l("Retour", "Back")} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"><ChevronLeft className="h-6 w-6" aria-hidden="true" /></button>
        <p className="font-bold">@{handle}</p>
      </div>
      <div className="flex border-b border-white/10">
        <button type="button" className={tabCls(list === "following")} onClick={() => navigate(`/u/${handle}/abonnements`, { replace: true })}>{l("Abonnements", "Following")}</button>
        <button type="button" className={tabCls(list === "followers")} onClick={() => navigate(`/u/${handle}/abonnes`, { replace: true })}>{l("Abonnés", "Followers")}</button>
      </div>
      {!rows && <div className="py-12"><Spinner /></div>}
      {rows && !rows.length && <p className="px-4 py-12 text-center text-brand-300">{l("Personne pour l'instant.", "Nobody yet.")}</p>}
      {rows && <ul>{rows.map((r) => <ProfileRow key={r.id} p={r} />)}</ul>}
    </SocialShell>
  );
}

/** /profil/modifier: photo, @identifiant and bio. The name is changed in Paramètres. */
export function EditProfilePage() {
  const { lang, errorText } = useI18n();
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [p, setP] = useState<SocialProfile | null>(null);
  const [handle, setHandle] = useState("");
  const [bio, setBio] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);

  const load = useCallback(() => api.get<{ profile: SocialProfile }>("/social/me").then((r) => {
    setP(r.profile);
    setHandle(r.profile.handleChosen ? r.profile.handle : "");
    setBio(r.profile.bio ?? "");
  }), []);
  useEffect(() => { void load(); }, [load]);

  const photo = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", await shrinkImage(f, AVATAR_MAX, AVATAR_MAX));
      await api.post("/me/avatar", fd);
      await refresh();
      await load();
    } catch (err) { setError(errorText(err instanceof ApiRequestError ? err.code : "")); } finally { setBusy(false); }
  };
  const coverPhoto = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", await shrinkImage(f, COVER_MAX, COVER_MAX));
      await api.post("/me/cover", fd);
      await load();
    } catch (err) { setError(errorText(err instanceof ApiRequestError ? err.code : "")); } finally { setBusy(false); }
  };
  const removeCover = async () => {
    setBusy(true);
    try { await api.del("/me/cover"); await load(); } catch (err) { setError(errorText(err instanceof ApiRequestError ? err.code : "")); } finally { setBusy(false); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.patch("/social/me", { ...(handle.trim() ? { handle: handle.trim() } : {}), bio: bio.trim() || null });
      navigate("/profil", { replace: true });
    } catch (err) {
      const code = err instanceof ApiRequestError ? err.code : "";
      setError(code === "handle_taken" ? l("Cet identifiant est déjà pris.", "This handle is taken.")
        : code === "handle_invalid" ? l("3 à 30 caractères : lettres minuscules, chiffres, point ou tiret bas.", "3 to 30 characters: lower-case letters, digits, dot or underscore.")
          : errorText(err instanceof ApiRequestError ? err.code : ""));
      setBusy(false);
    }
  };
  if (!p || !user) return <SocialShell><div className="py-20"><Spinner /></div></SocialShell>;
  const input = "h-12 w-full rounded-xl border-0 bg-white/10 px-4 text-white placeholder:text-brand-400 focus:ring-2 focus:ring-gold-400";
  return (
    <SocialShell>
      <form onSubmit={save} className="flex flex-col gap-5 px-4 py-4">
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => navigate(-1)} className="h-11 font-semibold text-slate-300">{l("Annuler", "Cancel")}</button>
          <h1 className="font-display text-lg font-extrabold text-white">{l("Modifier le profil", "Edit profile")}</h1>
          <button type="submit" disabled={busy} className="h-10 rounded-full bg-gold-400 px-5 font-extrabold text-brand-950 disabled:opacity-50">{l("Enregistrer", "Save")}</button>
        </div>
        <button type="button" onClick={() => fileInput.current?.click()} className="mx-auto flex flex-col items-center gap-2 font-semibold text-gold-300" disabled={busy}>
          <SocialAvatar a={{ ...p, avatarKey: user.avatarKey }} size="h-24 w-24 text-3xl ring-[3px] ring-gold-400" />
          {l("Changer la photo", "Change photo")}
        </button>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void photo(e.target.files?.[0])} />
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold text-brand-200">{l("Image de fond", "Background picture")}</span>
          <div className="relative h-28 overflow-hidden rounded-2xl bg-brand-800">
            {p.coverKey && <img src={fileUrl(p.coverKey) ?? undefined} alt="" className="h-full w-full object-cover" />}
            {!p.coverKey && <p className="flex h-full items-center justify-center px-4 text-center text-sm text-brand-300">{l("Une photo derrière votre nom, sur votre profil.", "A photo behind your name, on your profile.")}</p>}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => coverInput.current?.click()} disabled={busy} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 font-semibold hover:bg-white/15"><Camera className="h-5 w-5" aria-hidden="true" />{l("Changer l'image de fond", "Change background")}</button>
            {p.ownCover && <button type="button" onClick={() => void removeCover()} disabled={busy} className="h-11 rounded-xl px-4 font-semibold text-red-300 hover:bg-white/10">{l("Retirer", "Remove")}</button>}
          </div>
          <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void coverPhoto(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-brand-200">{l("Identifiant", "Handle")}</span>
          <span className="relative">
            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-brand-300">@</span>
            <input value={handle} onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ""))} maxLength={30} placeholder={p.handle} className={`${input} pl-8`} autoCapitalize="none" autoCorrect="off" />
          </span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-brand-200">Bio</span>
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={160} rows={3} className={`${input} h-auto resize-none py-3`} />
        </label>
        {error && <p className="text-sm font-semibold text-red-300">{error}</p>}
      </form>
    </SocialShell>
  );
}
