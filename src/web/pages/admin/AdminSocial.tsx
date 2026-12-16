import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, fileUrl } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";
import { REPORT_REASONS } from "../../lib/social";

type Row = {
  id: string;
  body: string | null;
  imageKey: string | null;
  audience: string;
  createdAt: string;
  deletedAt: string | null;
  deletedReason: string | null;
  likes: number;
  comments: number;
  reports: number;
  reasons: string[];
  authorId: string;
  handle: string;
  authorName: string;
  memberId: string;
  authorSuspended: boolean;
};
type Stats = { today: number; flagged: number; deletedWeek: number; suspended: number };
type StoryRow = {
  id: string;
  imageKey: string;
  caption: string | null;
  audience: string;
  createdAt: string;
  expiresAt: string;
  reports: number;
  reasons: string[];
  authorId: string;
  handle: string;
  authorName: string;
  memberId: string;
  authorSuspended: boolean;
};
type View = "reported" | "all" | "deleted";

/** ADMIN « Fil d'actualité »: reported posts first; from 2 reports a post is in red. The administrator decides. */
export function AdminSocial() {
  const { lang } = useI18n();
  const l = L(lang);
  const [view, setView] = useState<View>("reported");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ posts: Row[]; total: number } | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const { msg, busy, run } = useAction();
  const [stories, setStories] = useState<StoryRow[] | null>(null);

  const load = useCallback(() => {
    setData(null);
    api.get<{ stories: StoryRow[] }>("/admin/social/stories").then((r) => setStories(r.stories)).catch(() => setStories([]));
    api.get<{ posts: Row[]; total: number }>(`/admin/social/posts?view=${view}&page=${page}`).then(setData).catch(() => setData({ posts: [], total: 0 }));
    api.get<Stats>("/admin/social/stats").then(setStats).catch(() => setStats(null));
  }, [view, page]);
  useEffect(() => { load(); }, [load]);

  const reasonLabel = (k: string) => {
    const r = REPORT_REASONS.find((x) => x.key === k);
    return r ? (lang === "en" ? r.en : r.fr) : k;
  };
  const date = (iso: string) => new Date(iso).toLocaleString(lang === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const need = (id: string) => (reasons[id]?.trim().length ?? 0) >= 3;
  const keep = (id: string) => run(() => api.post(`/admin/social/posts/${id}/keep`, {}).then(load), l("Publication gardée.", "Post kept."));
  const remove = (id: string) => run(() => api.post(`/admin/social/posts/${id}/delete`, { reason: reasons[id] }).then(load), l("Publication supprimée. L'auteur est prévenu.", "Post deleted. The author has been notified."));
  const suspend = (id: string) => run(() => api.post(`/admin/social/posts/${id}/suspend-author`, { reason: reasons[id] }).then(load), l("Auteur suspendu 30 jours.", "Author suspended for 30 days."));
  const restore = (id: string) => run(() => api.post(`/admin/social/posts/${id}/restore`, {}).then(load), l("Publication remise en ligne.", "Post restored."));
  const unsuspend = (userId: string) => run(() => api.post(`/admin/social/users/${userId}/unsuspend`, {}).then(load), l("L'auteur peut de nouveau publier.", "The author can post again."));

  const keepStory = (id: string) => run(() => api.post(`/admin/social/stories/${id}/keep`, {}).then(load), l("Story gardée.", "Story kept."));
  const removeStory = (id: string, suspend: boolean) => run(() => api.post(`/admin/social/stories/${id}/delete`, { reason: reasons[id], suspend }).then(load),
    suspend ? l("Story supprimée, auteur suspendu 30 jours.", "Story deleted, author suspended for 30 days.") : l("Story supprimée. L'auteur est prévenu.", "Story deleted. The author has been notified."));

  const pill = (v: View, label: string) => (
    <button type="button" onClick={() => { setView(v); setPage(1); }} className={`h-10 rounded-full px-4 text-sm ${view === v ? "bg-brand-700 font-bold text-white" : "border border-brand-200 bg-white font-semibold text-brand-700 hover:bg-brand-50"}`}>{label}</button>
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / 50)) : 1;

  return (
    <div className="space-y-4">
      <PageTitle>{l("Fil d'actualité", "News feed")}</PageTitle>
      {stats && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            [l("Publications aujourd'hui", "Posts today"), stats.today, ""],
            [l("En rouge (2 signalements ou plus)", "Flagged (2 reports or more)"), stats.flagged, stats.flagged ? "text-red-700" : ""],
            [l("Supprimées cette semaine", "Deleted this week"), stats.deletedWeek, ""],
            [l("Auteurs suspendus", "Suspended authors"), stats.suspended, ""],
          ].map(([label, n, cls]) => (
            <div key={String(label)} className="card p-4"><p className="text-sm font-semibold text-slate-500">{label}</p><p className={`text-2xl font-extrabold ${cls}`}>{n}</p></div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {pill("reported", l("Signalées", "Reported"))}
        {pill("all", l("Toutes les publications", "All posts"))}
        {pill("deleted", l("Supprimées", "Deleted"))}
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {!data && <Spinner />}
      {data && !data.posts.length && <p className="py-8 text-center text-slate-500">{l("Aucune publication.", "No posts.")}</p>}
      {data && data.posts.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-brand-50 text-left text-xs font-bold uppercase tracking-wide text-brand-700">
              <tr>
                <th scope="col" className="px-3 py-3">{l("Auteur", "Author")}</th>
                <th scope="col" className="px-3 py-3">{l("Publication", "Post")}</th>
                <th scope="col" className="px-3 py-3">{l("Signalements", "Reports")}</th>
                <th scope="col" className="px-3 py-3">{l("Date", "Date")}</th>
                <th scope="col" className="px-3 py-3">{l("Décision", "Decision")}</th>
              </tr>
            </thead>
            <tbody>
              {data.posts.map((p) => {
                const red = p.reports >= 2 && !p.deletedAt;
                const img = fileUrl(p.imageKey);
                return (
                  <tr key={p.id} className={`border-t border-slate-100 align-top ${red ? "bg-red-50" : ""}`}>
                    <th scope="row" className="px-3 py-3 text-left font-semibold">
                      <Link to={`/u/${p.handle}`} className="text-brand-700 hover:underline">{p.authorName}</Link>
                      <span className="block text-xs font-normal text-slate-500">@{p.handle} · {p.memberId}</span>
                      {p.authorSuspended && <span className="mt-1 inline-block rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">{l("Suspendu", "Suspended")}</span>}
                    </th>
                    <td className="max-w-[340px] px-3 py-3">
                      <div className="flex gap-2">
                        {img && <a href={img} target="_blank" rel="noreferrer"><img src={img} alt="" className="h-16 w-16 rounded-lg object-cover" /></a>}
                        <Link to={`/fil/${p.id}`} className="line-clamp-4 whitespace-pre-line text-slate-700 hover:underline">{p.body ?? l("[photo]", "[photo]")}</Link>
                      </div>
                      <span className="mt-1 block text-xs text-slate-500">♥ {p.likes} · {p.comments} {l("commentaires", "comments")}{p.audience === "followers" ? ` · ${l("abonnés seulement", "followers only")}` : ""}</span>
                      {p.deletedAt && <span className="mt-1 block text-xs font-semibold text-red-700">{l("Supprimée", "Deleted")} : {p.deletedReason}</span>}
                    </td>
                    <td className="px-3 py-3">
                      <span className={`inline-block min-w-7 rounded-full px-2 py-0.5 text-center font-extrabold ${red ? "bg-red-700 text-white" : "bg-slate-100 text-slate-700"}`}>{p.reports}</span>
                      {p.reasons.length > 0 && <span className="mt-1 block text-xs text-slate-600">{p.reasons.map(reasonLabel).join(", ")}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-500">{date(p.createdAt)}</td>
                    <td className="px-3 py-3">
                      {p.deletedAt
                        ? <button type="button" disabled={busy} onClick={() => restore(p.id)} className="btn border border-brand-300 px-3 text-brand-700">{l("Remettre en ligne", "Restore")}</button>
                        : (
                          <div className="flex flex-col gap-2">
                            <label>
                              <span className="sr-only">{l("Motif", "Reason")}</span>
                              <input value={reasons[p.id] ?? ""} onChange={(e) => setReasons({ ...reasons, [p.id]: e.target.value })} placeholder={l("Motif", "Reason")} className="input h-9 text-sm" />
                            </label>
                            <div className="flex flex-wrap gap-1.5">
                              {p.reports > 0 && <button type="button" disabled={busy} onClick={() => keep(p.id)} className="btn h-9 border border-brand-300 px-3 text-brand-700">{l("Garder", "Keep")}</button>}
                              <button type="button" disabled={busy || !need(p.id)} onClick={() => remove(p.id)} className="btn h-9 bg-brand-700 px-3 text-white disabled:opacity-40">{l("Supprimer", "Delete")}</button>
                              <button type="button" disabled={busy || !need(p.id)} onClick={() => suspend(p.id)} className="btn h-9 border border-red-600 px-3 text-red-700 disabled:opacity-40">{l("Suspendre l'auteur", "Suspend author")}</button>
                            </div>
                          </div>
                        )}
                      {p.authorSuspended && <button type="button" disabled={busy} onClick={() => unsuspend(p.authorId)} className="mt-2 text-xs font-semibold text-brand-700 underline">{l("Lever la suspension", "Lift suspension")}</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {stories && stories.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold text-ink">{l("Stories signalées", "Reported stories")}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {stories.map((st) => {
              const red = st.reports >= 2;
              const img = fileUrl(st.imageKey);
              return (
                <div key={st.id} className={`card flex gap-3 p-3 ${red ? "border-red-300 bg-red-50" : ""}`}>
                  {img && <a href={img} target="_blank" rel="noreferrer" className="shrink-0"><img src={img} alt="" className="h-28 w-20 rounded-lg object-cover" /></a>}
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
                    <Link to={`/u/${st.handle}`} className="font-semibold text-brand-700 hover:underline">{st.authorName}</Link>
                    <span className="text-xs text-slate-500">@{st.handle} · {st.memberId} · {date(st.createdAt)}</span>
                    {st.caption && <p className="text-slate-700">{st.caption}</p>}
                    <p className="text-xs"><span className={`mr-1 inline-block rounded-full px-2 py-0.5 font-extrabold ${red ? "bg-red-700 text-white" : "bg-slate-100 text-slate-700"}`}>{st.reports}</span>{st.reasons.map(reasonLabel).join(", ")}</p>
                    <label>
                      <span className="sr-only">{l("Motif", "Reason")}</span>
                      <input value={reasons[st.id] ?? ""} onChange={(e) => setReasons({ ...reasons, [st.id]: e.target.value })} placeholder={l("Motif", "Reason")} className="input h-9 text-sm" />
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" disabled={busy} onClick={() => keepStory(st.id)} className="btn h-9 border border-brand-300 px-3 text-brand-700">{l("Garder", "Keep")}</button>
                      <button type="button" disabled={busy || !need(st.id)} onClick={() => removeStory(st.id, false)} className="btn h-9 bg-brand-700 px-3 text-white disabled:opacity-40">{l("Supprimer", "Delete")}</button>
                      <button type="button" disabled={busy || !need(st.id)} onClick={() => removeStory(st.id, true)} className="btn h-9 border border-red-600 px-3 text-red-700 disabled:opacity-40">{l("Suspendre l'auteur", "Suspend author")}</button>
                    </div>
                    {st.authorSuspended && <button type="button" disabled={busy} onClick={() => unsuspend(st.authorId)} className="self-start text-xs font-semibold text-brand-700 underline">{l("Lever la suspension", "Lift suspension")}</button>}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="btn border border-slate-300 px-3">‹</button>
          <span className="text-sm text-slate-600">{page} / {pages}</span>
          <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="btn border border-slate-300 px-3">›</button>
        </div>
      )}
    </div>
  );
}
