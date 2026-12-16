import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { Camera, Eye, Flag, Image as ImageIcon, Plus, Trash2, X } from "lucide-react";
import { api, ApiRequestError, fileUrl } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { shrinkImage } from "../../lib/images";
import { useI18n } from "../../lib/i18n";
import { Spinner } from "../../components/ui";
import { ago, fullName, REPORT_REASONS, STORY_SECONDS, type SocialAuthor, type SocialStory, type StoryTrayItem } from "../../lib/social";
import { ProfileRow, SocialShell } from "./Feed";
import { SocialAvatar } from "./PostCard";

/** Gold ring of a profile photo that has stories: bright while some are unseen, quiet once all are seen. */
export function StoryRing({ seen, children, className = "" }: { seen: boolean; children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex rounded-full p-[3px] ${seen ? "bg-white/25" : "bg-[conic-gradient(#f0d89c,#d4b678,#8fd3a8,#f0d89c)]"} ${className}`}>
      <span className="inline-flex rounded-full border-[3px] border-[#0b0f0d]">{children}</span>
    </span>
  );
}

/**
 * Full-screen story player (Romaric, 2026-12-16). Plays the stories of each handle of the queue in turn,
 * STORY_SECONDS each; tap the right of the picture for the next one, the left to go back.
 */
export function StoryViewer({ queue, start = 0, onClose }: { queue: string[]; start?: number; onClose: () => void }) {
  const { lang, errorText } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [authorIdx, setAuthorIdx] = useState(start);
  const [stories, setStories] = useState<SocialStory[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [sheet, setSheet] = useState<"" | "viewers" | "report" | "reported" | "delete">("");
  const [viewers, setViewers] = useState<SocialAuthor[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const handle = queue[authorIdx];

  useEffect(() => {
    if (!handle) { closeRef.current(); return; }
    setStories(null);
    setIdx(0);
    api.get<{ stories: SocialStory[] }>(`/social/profiles/${encodeURIComponent(handle)}/stories`)
      .then((r) => {
        if (!r.stories.length) { setAuthorIdx((i) => i + 1); return; }
        setStories(r.stories);
        // Start at the first story not seen yet, as people expect.
        const first = r.stories.findIndex((s) => !s.seen && !s.mine);
        setIdx(first > 0 ? first : 0);
      })
      .catch(() => setAuthorIdx((i) => i + 1));
  }, [handle]);

  const story = stories?.[idx];
  const paused = sheet !== "";

  const next = useCallback(() => {
    if (!stories) return;
    if (idx + 1 < stories.length) setIdx(idx + 1);
    else setAuthorIdx((i) => i + 1);
  }, [idx, stories]);
  const prev = () => {
    if (idx > 0) setIdx(idx - 1);
    else if (authorIdx > 0) setAuthorIdx(authorIdx - 1);
    else setProgress(0);
  };

  // Count the view once the picture is on screen.
  useEffect(() => {
    if (!story || story.mine || !user) return;
    void api.post(`/social/stories/${story.id}/view`, {}).catch(() => undefined);
  }, [story, user]);

  // The timer: restarts on each story, holds while a sheet is open and goes on where it stopped.
  useEffect(() => {
    done.current = 0;
    setProgress(0);
  }, [story]);
  useEffect(() => {
    if (!story || paused) return;
    const begin = Date.now() - done.current * STORY_SECONDS * 1000;
    const t = window.setInterval(() => {
      const p = (Date.now() - begin) / (STORY_SECONDS * 1000);
      done.current = Math.min(p, 1);
      if (p >= 1) { window.clearInterval(t); next(); } else setProgress(p);
    }, 50);
    return () => window.clearInterval(t);
  }, [story, paused, next]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const openViewers = async () => {
    if (!story) return;
    setSheet("viewers");
    setViewers(null);
    const r = await api.get<{ profiles: SocialAuthor[] }>(`/social/stories/${story.id}/viewers`).catch(() => ({ profiles: [] }));
    setViewers(r.profiles);
  };
  const remove = async () => {
    if (!story || !stories) return;
    try {
      await api.del(`/social/stories/${story.id}`);
      const rest = stories.filter((s) => s.id !== story.id);
      setSheet("");
      if (!rest.length) { setAuthorIdx((i) => i + 1); return; }
      setStories(rest);
      setIdx(Math.min(idx, rest.length - 1));
    } catch (err) { setError(errorText(err instanceof ApiRequestError ? err.code : "")); }
  };
  const report = async (reason: string) => {
    if (!story) return;
    if (!user) { navigate("/connexion"); return; }
    await api.post(`/social/stories/${story.id}/report`, { reason }).catch(() => undefined);
    setSheet("reported");
  };

  const img = story ? fileUrl(story.imageKey) : null;
  return (
    <div role="dialog" aria-modal="true" aria-label={l("Story", "Story")} className="fixed inset-0 z-[70] flex justify-center bg-black text-white">
      <div className="relative flex h-full w-full max-w-md flex-col">
        {!story && <div className="m-auto"><Spinner /></div>}
        {story && (
          <>
            {img && <img src={img} alt={story.caption ?? ""} className="absolute inset-0 h-full w-full object-contain" />}
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/60 to-transparent" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/70 to-transparent" />
            <div className="relative z-10 flex gap-1 px-3 pt-[calc(env(safe-area-inset-top)+10px)]">
              {stories!.map((s, i) => (
                <span key={s.id} className="h-[3px] flex-1 overflow-hidden rounded bg-white/35">
                  <span className="block h-full bg-white" style={{ width: `${i < idx ? 100 : i === idx ? Math.round(progress * 100) : 0}%` }} />
                </span>
              ))}
            </div>
            <div className="relative z-10 flex items-center gap-2.5 px-3 py-2.5">
              <Link to={`/u/${story.author.handle}`} onClick={onClose} className="flex min-w-0 items-center gap-2.5">
                <SocialAvatar a={story.author} size="h-9 w-9 text-xs" />
                <span className="truncate text-[15px] font-bold">{fullName(story.author)}</span>
              </Link>
              <span className="shrink-0 text-sm text-white/80">{ago(story.createdAt, lang)}</span>
              <button type="button" onClick={onClose} aria-label={l("Fermer", "Close")} className="ml-auto flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10">
                <X className="h-6 w-6" aria-hidden="true" />
              </button>
            </div>
            <div className="relative z-0 flex flex-1">
              <button type="button" onClick={prev} aria-label={l("Story précédente", "Previous story")} className="h-full w-1/3" />
              <button type="button" onClick={next} aria-label={l("Story suivante", "Next story")} className="h-full w-2/3" />
            </div>
            {story.caption && (
              <p className="pointer-events-none absolute inset-x-6 top-1/2 z-10 -translate-y-1/2 rounded-xl bg-black/45 px-4 py-2.5 text-center text-xl font-extrabold leading-snug">{story.caption}</p>
            )}
            <div className="relative z-10 flex gap-2 px-3 pb-[calc(env(safe-area-inset-bottom)+14px)]">
              {story.mine ? (
                <>
                  <button type="button" onClick={() => void openViewers()} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-black/45 font-semibold hover:bg-black/60">
                    <Eye className="h-5 w-5" aria-hidden="true" />{l(`Vue par ${story.views ?? 0}`, `Seen by ${story.views ?? 0}`)}
                  </button>
                  <button type="button" onClick={() => setSheet("delete")} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-black/45 font-semibold hover:bg-black/60">
                    <Trash2 className="h-5 w-5" aria-hidden="true" />{l("Supprimer", "Delete")}
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => (user ? setSheet("report") : navigate("/connexion"))} className="ml-auto flex h-11 items-center justify-center gap-2 rounded-xl bg-black/45 px-4 font-semibold hover:bg-black/60">
                  <Flag className="h-4 w-4" aria-hidden="true" />{l("Signaler", "Report")}
                </button>
              )}
            </div>
          </>
        )}
        {sheet && (
          <div className="absolute inset-x-0 bottom-0 z-20 max-h-[70%] overflow-y-auto rounded-t-3xl bg-[#111815] px-4 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="font-bold">
                {sheet === "viewers" ? l("Personnes qui l'ont vue", "People who saw it")
                  : sheet === "delete" ? l("Supprimer cette story ?", "Delete this story?")
                    : sheet === "reported" ? l("Merci, c'est signalé", "Thanks, it's reported") : l("Pourquoi signaler ?", "Why report it?")}
              </p>
              <button type="button" onClick={() => setSheet("")} aria-label={l("Fermer", "Close")} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"><X className="h-5 w-5" aria-hidden="true" /></button>
            </div>
            {sheet === "viewers" && (!viewers ? <Spinner /> : viewers.length
              ? <ul>{viewers.map((v) => <ProfileRow key={v.id} p={v} />)}</ul>
              : <p className="py-6 text-center text-brand-300">{l("Personne pour l'instant.", "Nobody yet.")}</p>)}
            {sheet === "delete" && (
              <div className="flex gap-2">
                <button type="button" onClick={() => setSheet("")} className="h-11 flex-1 rounded-xl bg-white/10 font-semibold">{l("Annuler", "Cancel")}</button>
                <button type="button" onClick={() => void remove()} className="h-11 flex-1 rounded-xl bg-red-600 font-bold">{l("Supprimer", "Delete")}</button>
              </div>
            )}
            {sheet === "report" && (
              <ul className="flex flex-col gap-1">
                {REPORT_REASONS.map((r) => (
                  <li key={r.key}><button type="button" onClick={() => void report(r.key)} className="h-11 w-full rounded-xl px-3 text-left font-semibold hover:bg-white/10">{lang === "en" ? r.en : r.fr}</button></li>
                ))}
              </ul>
            )}
            {sheet === "reported" && <p className="pb-2 text-brand-200">{l("L'équipe NOHIVO va la regarder.", "The NOHIVO team will look at it.")}</p>}
            {error && <p className="mt-2 text-sm font-semibold text-red-300">{error}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

/** Row of rounds at the top of the feed: « Votre story » first, then the followed profiles. */
export function StoryTray() {
  const { lang } = useI18n();
  const { user } = useAuth();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [items, setItems] = useState<StoryTrayItem[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(() => {
    api.get<{ authors: StoryTrayItem[] }>("/social/stories/tray").then((r) => setItems(r.authors)).catch(() => setItems([]));
  }, []);
  useEffect(() => { if (user) load(); }, [user, load]);
  if (!user || !items) return null;
  const mine = items.find((i) => i.mine);
  const others = items.filter((i) => !i.mine);
  const queue = items.map((i) => i.author.handle);
  return (
    <>
      <div className="flex gap-3.5 overflow-x-auto px-4 py-3 [scrollbar-width:none]">
        <div className="flex w-[72px] shrink-0 flex-col items-center gap-1.5">
          <span className="relative">
            {mine
              ? <button type="button" onClick={() => setOpen(0)} aria-label={l("Voir votre story", "See your story")}><StoryRing seen={false}><SocialAvatar a={user} size="h-[60px] w-[60px] text-lg" /></StoryRing></button>
              : <Link to="/fil/story" aria-label={l("Ajouter une story", "Add a story")} className="inline-flex rounded-full p-[3px]"><span className="inline-flex rounded-full border-[3px] border-[#0b0f0d]"><SocialAvatar a={user} size="h-[60px] w-[60px] text-lg" /></span></Link>}
            <Link to="/fil/story" aria-label={l("Ajouter une story", "Add a story")} className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#0b0f0d] bg-gold-400 text-brand-950">
              <Plus className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
            </Link>
          </span>
          <span className="w-full truncate text-center text-xs text-brand-200">{l("Votre story", "Your story")}</span>
        </div>
        {others.map((it) => (
          <button key={it.author.id} type="button" onClick={() => setOpen(queue.indexOf(it.author.handle))} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5">
            <StoryRing seen={it.seen}><SocialAvatar a={it.author} size="h-[60px] w-[60px] text-lg" /></StoryRing>
            <span className="w-full truncate text-center text-xs text-brand-100">{it.author.firstName}</span>
          </button>
        ))}
      </div>
      {open !== null && <StoryViewer queue={queue} start={open} onClose={() => { setOpen(null); load(); }} />}
    </>
  );
}

/** /fil/story: one photo, a short text if wanted, seen 24 hours by everyone or by the followers only. */
export function NewStoryPage() {
  const { lang, errorText } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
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
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("caption", caption.trim());
    form.set("audience", audience);
    form.set("file", await shrinkImage(file, 1440, 1440));
    try {
      await api.post("/social/stories", form);
      navigate("/profil", { replace: true, state: { story: true } });
    } catch (err) {
      setError(err instanceof ApiRequestError && err.code === "social_suspended"
        ? l("Vous ne pouvez pas publier pour le moment.", "You cannot post for now.")
        : errorText(err instanceof ApiRequestError ? err.code : ""));
      setBusy(false);
    }
  };
  if (!user) return null;
  const chip = (on: boolean) => `h-10 flex-1 rounded-full text-sm ${on ? "bg-gold-400 font-bold text-brand-950" : "border border-brand-600 font-semibold text-brand-100"}`;
  return (
    <SocialShell>
      <form onSubmit={submit} className="flex min-h-[calc(100vh-4rem)] flex-col gap-4 px-4 py-4">
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => navigate(-1)} className="h-11 text-base font-semibold text-slate-300">{l("Annuler", "Cancel")}</button>
          <h1 className="font-display text-lg font-extrabold text-white">{l("Nouvelle story", "New story")}</h1>
          <span className="w-14" />
        </div>
        {preview ? (
          <div className="relative overflow-hidden rounded-3xl bg-black">
            <img src={preview} alt="" className="mx-auto max-h-[56vh] w-full object-contain" />
            {caption.trim() && <p className="pointer-events-none absolute inset-x-5 top-1/2 -translate-y-1/2 rounded-xl bg-black/45 px-4 py-2.5 text-center text-xl font-extrabold leading-snug">{caption}</p>}
            <button type="button" onClick={() => { setFile(null); setPreview(null); }} aria-label={l("Retirer la photo", "Remove photo")} className="absolute right-2.5 top-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-black/60"><X className="h-5 w-5" aria-hidden="true" /></button>
          </div>
        ) : (
          <div className="flex aspect-[3/4] max-h-[56vh] flex-col items-center justify-center gap-2 rounded-3xl border border-dashed border-brand-600 text-center text-brand-200">
            <ImageIcon className="h-9 w-9" aria-hidden="true" />
            <p className="px-6">{l("Choisissez une photo. Elle restera 24 heures.", "Pick a photo. It stays 24 hours.")}</p>
          </div>
        )}
        <div className="flex gap-2.5">
          <button type="button" onClick={() => gallery.current?.click()} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 font-semibold hover:bg-white/15"><ImageIcon className="h-5 w-5" aria-hidden="true" />{l("Galerie", "Gallery")}</button>
          <button type="button" onClick={() => camera.current?.click()} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 font-semibold hover:bg-white/15"><Camera className="h-5 w-5" aria-hidden="true" />{l("Appareil photo", "Camera")}</button>
          <input ref={gallery} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pick(e.target.files?.[0])} />
          <input ref={camera} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={(e) => pick(e.target.files?.[0])} />
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-brand-200">{l("Texte sur la photo (facultatif)", "Text on the photo (optional)")}</span>
          <input value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={100} className="h-12 w-full rounded-xl border-0 bg-white/10 px-4 text-white placeholder:text-brand-400 focus:ring-2 focus:ring-gold-400" />
        </label>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold text-brand-200">{l("Visible par", "Visible to")}</span>
          <div className="flex gap-2">
            <button type="button" className={chip(audience === "public")} onClick={() => setAudience("public")}>{l("Tout le monde", "Everyone")}</button>
            <button type="button" className={chip(audience === "followers")} onClick={() => setAudience("followers")}>{l("Mes abonnés", "My followers")}</button>
          </div>
        </div>
        {error && <p className="text-sm font-semibold text-red-300">{error}</p>}
        <button type="submit" disabled={busy || !file} className="mt-auto h-12 rounded-xl bg-gold-400 text-base font-extrabold text-brand-950 disabled:opacity-50">
          {busy ? "…" : l("Publier pour 24 heures", "Post for 24 hours")}
        </button>
      </form>
    </SocialShell>
  );
}
