import { useCallback, useEffect, useState } from "react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useAction } from "../../lib/jobs";

type Kind = "pro" | "ride" | "care";
const LABELS: [Kind, string][] = [
  ["pro", "NOHIVO PRO (professionnels)"],
  ["ride", "NOHIVO RIDE (chauffeurs et livreurs)"],
  ["care", "NOHIVO HOME SERVICES (baby-sitters, aides à domicile...)"],
];

/** Same rules as the server: watch, youtu.be, shorts, embed or live link. */
function youtubeId(url: string): string | null {
  try {
    const u = new URL(url.trim());
    const host = u.hostname.replace(/^www\.|^m\./, "");
    let id: string | null = null;
    if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
    else if (host === "youtube.com" || host === "youtube-nocookie.com") id = u.searchParams.get("v") ?? u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/)?.[1] ?? null;
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** Links of the training videos shown as the last step of the sign-up, one per application. */
export function AdminTraining() {
  const { user } = useAuth();
  const canEdit = !!user?.permissions.includes("pros.verify");
  const [links, setLinks] = useState<Record<Kind, string> | null>(null);
  const [watched, setWatched] = useState<Partial<Record<Kind, number>>>({});
  const action = useAction();
  const load = useCallback(() => {
    api.get<{ videos: Record<Kind, string | null>; watched: Partial<Record<Kind, number>> }>("/admin/training").then((r) => {
      setLinks({ pro: r.videos.pro ?? "", ride: r.videos.ride ?? "", care: r.videos.care ?? "" });
      setWatched(r.watched);
    });
  }, []);
  useEffect(load, [load]);
  if (!links) return <Spinner />;
  const save = () => action.run(() => api.put("/admin/training", { pro: links.pro || null, ride: links.ride || null, care: links.care || null }), "Liens enregistrés.")
    .then((ok) => { if (ok) load(); });
  return (
    <>
      <PageTitle sub="Dernière étape de l'inscription, une fois toutes les autres franchies. La vidéo est sur YouTube et se lit dans les applications NOHIVO.">
        Vidéos de formation
      </PageTitle>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      <div className="space-y-4">
        {LABELS.map(([k, label]) => {
          const id = youtubeId(links[k]);
          return (
            <div key={k} className="card space-y-3 p-4">
              <Field label={label} hint={`${watched[k] ?? 0} personne(s) l'ont regardée.`}>
                <input className="input" placeholder="https://www.youtube.com/watch?v=..." disabled={!canEdit} value={links[k]}
                  onChange={(e) => setLinks({ ...links, [k]: e.target.value })} />
              </Field>
              {links[k] && !id && <p className="text-sm text-red-700">Lien YouTube non reconnu.</p>}
              {id && (
                <div className="aspect-video w-full max-w-xl overflow-hidden rounded-xl bg-black">
                  <iframe className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${id}?rel=0`} title={label} allowFullScreen />
                </div>
              )}
            </div>
          );
        })}
        {canEdit && <button className="btn-primary" disabled={action.busy} onClick={save}>Enregistrer</button>}
      </div>
    </>
  );
}
