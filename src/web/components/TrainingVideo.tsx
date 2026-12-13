import { useCallback, useEffect, useState } from "react";
import { Check, PlayCircle } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { formatDate, L, useAction } from "../lib/jobs";
import { Alert } from "./ui";

/** Application whose training video is shown: NOHIVO PRO, NOHIVO RIDE or NOHIVO HOME SERVICES. */
export type TrainingKind = "pro" | "ride" | "care";

/**
 * Last step of the sign-up, once every other step is passed: the training video and its instructions,
 * hosted on YouTube and played here, then the worker's confirmation that they watched it.
 */
export function TrainingVideo({ kind }: { kind: TrainingKind }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<{ videoId: string | null; watchedAt: string | null } | null>(null);
  const { msg, busy, run } = useAction();
  const load = useCallback(() => { api.get<{ videoId: string | null; watchedAt: string | null }>(`/training/${kind}`).then(setData).catch(() => null); }, [kind]);
  useEffect(load, [load]);
  if (!data) return null;
  const done = !!data.watchedAt;
  return (
    <section className="card space-y-4 p-5">
      <div className="flex items-center gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${done ? "bg-emerald-50 text-emerald-700" : "bg-gold-100 text-brand-900"}`}>
          {done ? <Check className="h-5 w-5" aria-hidden="true" /> : <PlayCircle className="h-5 w-5" aria-hidden="true" />}
        </span>
        <div>
          <h2 className="font-display text-lg font-bold text-ink">{done ? l("Formation et consignes", "Training and rules") : l("Dernière étape : formation et consignes", "Last step: training and rules")}</h2>
          {done && <p className="text-sm text-slate-500">{l("Vue le ", "Watched on ")}{formatDate(data.watchedAt!, lang)}</p>}
        </div>
      </div>
      {data.videoId ? (
        <div className="aspect-video w-full overflow-hidden rounded-2xl bg-black">
          <iframe
            className="h-full w-full"
            src={`https://www.youtube-nocookie.com/embed/${data.videoId}?rel=0&modestbranding=1&playsinline=1`}
            title={l("Vidéo de formation NOHIVO", "NOHIVO training video")}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        </div>
      ) : (
        <div className="flex aspect-video w-full items-center justify-center rounded-2xl bg-brand-900 text-gold-200">
          <span className="flex items-center gap-2 text-sm font-semibold"><PlayCircle className="h-6 w-6" aria-hidden="true" />{l("Vidéo bientôt disponible", "Video coming soon")}</span>
        </div>
      )}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {data.videoId && !done && (
        <button className="btn-primary w-full" disabled={busy}
          onClick={() => run(() => api.post(`/training/${kind}/watched`)).then((ok) => { if (ok) load(); })}>
          {l("J'ai regardé la vidéo et je respecte les consignes", "I watched the video and follow the rules")}
        </button>
      )}
    </section>
  );
}
