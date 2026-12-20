import { useCallback, useEffect, useState } from "react";
import { Alert, Spinner } from "../../components/ui";
import { api, ApiRequestError, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";

type Overview = {
  counting: boolean;
  now: { perMinute: number; perSecond: number; activeAccounts: number; activeDrivers: number; gpsSenders: number };
  minutes: { start: number; total: number; rejected: number; errors: number; gps: number }[];
  top: { principal: string; label: string; requests: number }[];
  blocks: { kind: "auto" | "manual"; subject: string; label: string; until: string; reason: string; by?: string | null }[];
  last24h: Record<string, number>;
  suspiciousIps: { ip: string; n: number; lastAt: string }[];
  adminsWithout2fa: { id: string; memberId: string; name: string; role: string }[];
  database: { queryMs: number; connections: number | null };
};
type Limits = Record<"user" | "driver" | "admin" | "anonymous" | "search" | "login" | "otp" | "payment" | "gps", number>;
type Event = { id: string; kind: string; ip: string | null; device: string; details: Record<string, unknown> | null; createdAt: string; memberId: string | null; name: string | null };
type Session = { id: string; device: string; ip: string | null; createdAt: string; mfaPending: boolean; mfaVerifiedAt: string | null; memberId: string; name: string; role: string | null; current: boolean };

const LIMIT_LABEL: Record<keyof Limits, string> = {
  user: "Utilisateur",
  driver: "Chauffeur ou livreur",
  admin: "Administrateur",
  anonymous: "Visiteur sans compte (par adresse IP)",
  search: "Recherches",
  login: "Connexion (essais par compte)",
  otp: "Demandes de code par e-mail",
  payment: "Paiements",
  gps: "Positions GPS",
};

const EVENT_LABEL: Record<string, string> = {
  login: "Connexion",
  login_failed: "Mot de passe incorrect",
  login_locked: "Compte verrouillé",
  new_device: "Nouvel appareil",
  mfa_enabled: "Double vérification activée",
  mfa_disabled: "Double vérification désactivée",
  mfa_failed: "Code 2FA incorrect",
  mfa_ok: "Code 2FA accepté",
  recovery_used: "Code de secours utilisé",
  recovery_regenerated: "Nouveaux codes de secours",
  mfa_reset_by_admin: "2FA réinitialisée par un admin",
  rate_limited: "Limite dépassée",
  auto_block: "Blocage automatique",
  manual_block: "Blocage manuel",
  unblock: "Déblocage",
  turnstile_failed: "Anti-robot échoué",
  session_revoked: "Session fermée",
  limits_changed: "Limites modifiées",
};

const COUNT_LABEL: [string, string][] = [
  ["loginFailed", "Mots de passe incorrects"],
  ["loginLocked", "Comptes verrouillés"],
  ["rateLimited", "Limites dépassées"],
  ["autoBlocks", "Blocages automatiques"],
  ["mfaFailed", "Codes 2FA incorrects"],
  ["newDevices", "Nouveaux appareils"],
  ["turnstileFailed", "Anti-robot échoués"],
];

const fmt = (d: string) => new Date(d).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function Tile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-sm text-slate-600">{label}</p>
      <p className="mt-1 text-xl font-extrabold text-ink">{value}</p>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="mb-3 font-bold text-ink">{title}</h2>
      {children}
    </section>
  );
}

/** Requests of the last hour, minute by minute (refused ones in red). */
function Chart({ minutes }: { minutes: Overview["minutes"] }) {
  if (!minutes.length) return <p className="text-sm text-slate-500">Aucune requête comptée dans la dernière heure.</p>;
  const max = Math.max(1, ...minutes.map((m) => m.total));
  const w = 600;
  const h = 120;
  const bar = w / 60;
  const first = minutes[minutes.length - 1].start - 59 * 60_000;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-32 w-full" role="img" aria-label="Requêtes par minute, dernière heure">
      {minutes.filter((m) => m.start >= first).map((m) => {
        const x = ((m.start - first) / 60_000) * bar;
        const th = (m.total / max) * (h - 4);
        const rh = (m.rejected / max) * (h - 4);
        return (
          <g key={m.start}>
            <rect x={x + 1} y={h - th} width={bar - 2} height={th} className="fill-brand-600" />
            {m.rejected > 0 && <rect x={x + 1} y={h - rh} width={bar - 2} height={rh} className="fill-red-500" />}
          </g>
        );
      })}
    </svg>
  );
}

/** ADMIN › Sécurité et performances (Romaric's « PROMPT GLOBAL – SÉCURISATION », 19 December 2026). */
export function AdminSecurity() {
  const { errorText } = useI18n();
  const { user } = useAuth();
  const canManage = !!user?.permissions.includes("security.manage");
  const [data, setData] = useState<Overview | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [hours, setHours] = useState(12);
  const [events, setEvents] = useState<Event[] | null>(null);
  const [kind, setKind] = useState("");
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [block, setBlock] = useState({ subject: "", minutes: 60, reason: "" });
  const [resetMember, setResetMember] = useState("");

  const fail = (e: unknown) => setError(e instanceof ApiRequestError ? errorText(e.code) : errorText("unknown"));

  const load = useCallback(async () => {
    try {
      const [o, l, s] = await Promise.all([
        api.get<Overview>("/admin/security/overview"),
        api.get<{ limits: Limits; adminSessionHours: number }>("/admin/security/limits"),
        api.get<{ sessions: Session[] }>("/admin/security/sessions"),
      ]);
      setData(o);
      setLimits(l.limits);
      setHours(l.adminSessionHours);
      setSessions(s.sessions);
    } catch (e) {
      fail(e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    api.get<{ events: Event[] }>(`/admin/security/events${qs({ kind })}`).then((r) => setEvents(r.events)).catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  const act = async (fn: () => Promise<unknown>, message: string) => {
    setError("");
    setDone("");
    try {
      await fn();
      setDone(message);
      await load();
    } catch (e) {
      fail(e);
    }
  };

  if (!data) return error ? <div className="p-6"><Alert>{error}</Alert></div> : <Spinner />;

  return (
    <div className="space-y-5 p-4 lg:p-8">
      <h1 className="font-display text-2xl font-bold text-ink">Sécurité et performances</h1>
      {error && <Alert>{error}</Alert>}
      {done && <Alert kind="success">{done}</Alert>}
      {!data.counting && <Alert kind="info">Le compteur de requêtes ne répond pas : les limites ne s'appliquent pas en ce moment.</Alert>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Requêtes par minute" value={data.now.perMinute} />
        <Tile label="Requêtes par seconde" value={data.now.perSecond} />
        <Tile label="Comptes actifs (5 min)" value={data.now.activeAccounts} />
        <Tile label="Chauffeurs et livreurs actifs" value={data.now.activeDrivers} />
        <Tile label="Envoient leur position GPS" value={data.now.gpsSenders} />
        <Tile label="Refusées (1 h)" value={data.minutes.reduce((s, m) => s + m.rejected, 0)} />
        <Tile label="Erreurs serveur (1 h)" value={data.minutes.reduce((s, m) => s + m.errors, 0)} />
        <Tile label="Base de données" value={`${data.database.queryMs} ms · ${data.database.connections ?? "?"} conn.`} />
      </div>

      <Card title="Requêtes, dernière heure">
        <Chart minutes={data.minutes} />
      </Card>

      <Card title="Dernières 24 heures">
        <div className="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
          {COUNT_LABEL.map(([k, label]) => (
            <button key={k} type="button" className="rounded-xl bg-slate-50 p-3 text-left hover:bg-slate-100" onClick={() => setKind({ loginFailed: "login_failed", loginLocked: "login_locked", rateLimited: "rate_limited", autoBlocks: "auto_block", mfaFailed: "mfa_failed", newDevices: "new_device", turnstileFailed: "turnstile_failed" }[k] ?? "")}>
              <span className="block text-slate-600">{label}</span>
              <span className="text-lg font-extrabold text-ink">{data.last24h[k] ?? 0}</span>
            </button>
          ))}
        </div>
      </Card>

      {data.adminsWithout2fa.length > 0 && (
        <Card title="Administrateurs sans double vérification">
          <ul className="space-y-1 text-sm">
            {data.adminsWithout2fa.map((a) => <li key={a.id}><b>{a.memberId}</b> · {a.name} <span className="text-slate-500">({a.role})</span></li>)}
          </ul>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Blocages en cours">
          {data.blocks.length === 0 ? <p className="text-sm text-slate-500">Aucun.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {data.blocks.map((b) => (
                <li key={b.kind + b.subject} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <b>{b.label}</b>
                    <span className="block text-xs text-slate-500">{b.kind === "auto" ? "Automatique" : `Par ${b.by ?? "?"}`} · {b.reason} · jusqu'à {fmt(b.until)}</span>
                  </span>
                  {canManage && <button className="btn-outline px-3 py-1 text-xs" onClick={() => void act(() => api.post("/admin/security/blocks/lift", { subject: b.subject }), "Débloqué.")}>Débloquer</button>}
                </li>
              ))}
            </ul>
          )}
          {canManage && (
            <form className="mt-4 grid gap-2 sm:grid-cols-[1fr_7rem]" onSubmit={(e) => { e.preventDefault(); void act(() => api.post("/admin/security/blocks", block), "Bloqué."); }}>
              <input className="input" placeholder="N° de membre ou adresse IP" value={block.subject} onChange={(e) => setBlock({ ...block, subject: e.target.value })} required />
              <input className="input" type="number" min={5} aria-label="Minutes" value={block.minutes} onChange={(e) => setBlock({ ...block, minutes: Number(e.target.value) })} />
              <input className="input sm:col-span-2" placeholder="Motif" value={block.reason} onChange={(e) => setBlock({ ...block, reason: e.target.value })} required />
              <button className="btn-danger sm:col-span-2">Bloquer temporairement</button>
            </form>
          )}
        </Card>

        <Card title="Plus actifs cette minute">
          {data.top.length === 0 ? <p className="text-sm text-slate-500">Aucun.</p> : (
            <ul className="space-y-1 text-sm">{data.top.map((t) => <li key={t.principal} className="flex justify-between"><span>{t.label}</span><b>{t.requests}</b></li>)}</ul>
          )}
          <h3 className="mb-2 mt-4 text-sm font-bold text-ink">Adresses IP suspectes (24 h)</h3>
          {data.suspiciousIps.length === 0 ? <p className="text-sm text-slate-500">Aucune.</p> : (
            <ul className="space-y-1 text-sm">{data.suspiciousIps.map((i) => <li key={i.ip} className="flex justify-between"><span>{i.ip}</span><span><b>{i.n}</b> · {fmt(i.lastAt)}</span></li>)}</ul>
          )}
        </Card>
      </div>

      {limits && (
        <Card title="Limites par minute">
          <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void act(() => api.put("/admin/security/limits", { limits, adminSessionHours: hours }), "Limites enregistrées."); }}>
            {(Object.keys(LIMIT_LABEL) as (keyof Limits)[]).map((k) => (
              <label key={k} className="text-sm">
                <span className="mb-1 block text-slate-600">{LIMIT_LABEL[k]}</span>
                <input className="input" type="number" min={1} disabled={!canManage} value={limits[k]} onChange={(e) => setLimits({ ...limits, [k]: Number(e.target.value) })} />
              </label>
            ))}
            <label className="text-sm">
              <span className="mb-1 block text-slate-600">Code 2FA redemandé aux admins après (heures)</span>
              <input className="input" type="number" min={1} max={72} disabled={!canManage} value={hours} onChange={(e) => setHours(Number(e.target.value))} />
            </label>
            {canManage && <button className="btn-primary sm:col-span-2 lg:col-span-3">Enregistrer</button>}
          </form>
        </Card>
      )}

      <Card title="Sessions des administrateurs">
        {!sessions ? <Spinner /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr className="text-left text-xs text-slate-600"><th className="p-2">Compte</th><th className="p-2">Appareil</th><th className="p-2">IP</th><th className="p-2">Ouverte</th><th className="p-2">2FA</th><th className="p-2" /></tr></thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id} className="border-t border-slate-100">
                    <td className="p-2"><b>{s.memberId}</b> · {s.name}</td>
                    <td className="p-2">{s.device}</td>
                    <td className="p-2">{s.ip ?? "–"}</td>
                    <td className="p-2">{fmt(s.createdAt)}</td>
                    <td className="p-2">{s.mfaPending ? "En attente" : s.mfaVerifiedAt ? fmt(s.mfaVerifiedAt) : "–"}</td>
                    <td className="p-2 text-right">
                      {s.current ? <span className="text-xs text-slate-500">Vous</span> : canManage && (
                        <button className="btn-outline px-3 py-1 text-xs" onClick={() => void act(() => api.del(`/admin/security/sessions/${s.id}`), "Session fermée.")}>Fermer</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {canManage && (
          <form className="mt-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (window.confirm(`Retirer l'application d'authentification de ${resetMember} ?`)) void act(() => api.post(`/admin/security/users/${encodeURIComponent(resetMember.trim())}/reset-2fa`), "Double vérification réinitialisée."); }}>
            <input className="input w-auto flex-1" placeholder="N° de membre (téléphone perdu)" value={resetMember} onChange={(e) => setResetMember(e.target.value)} required />
            <button className="btn-outline">Réinitialiser sa 2FA</button>
          </form>
        )}
      </Card>

      <Card title="Journal de sécurité">
        <select className="input mb-3 w-auto" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
          <option value="">Tous les événements</option>
          {Object.entries(EVENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {!events ? <Spinner /> : events.length === 0 ? <p className="text-sm text-slate-500">Aucun événement.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr className="text-left text-xs text-slate-600"><th className="p-2">Date</th><th className="p-2">Événement</th><th className="p-2">Compte</th><th className="p-2">IP</th><th className="p-2">Appareil</th></tr></thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id} className="border-t border-slate-100">
                    <td className="p-2 whitespace-nowrap">{fmt(e.createdAt)}</td>
                    <td className="p-2">{EVENT_LABEL[e.kind] ?? e.kind}{typeof e.details?.who === "string" && <span className="block text-xs text-slate-500">{e.details.who as string}</span>}</td>
                    <td className="p-2">{e.memberId ? `${e.memberId} · ${e.name}` : "–"}</td>
                    <td className="p-2">{e.ip ?? "–"}</td>
                    <td className="p-2">{e.device}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
