import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { Mic, Send, X } from "lucide-react";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { appBase } from "../lib/appBase";
import { useRideChrome } from "../lib/rideApp";
import { useProChrome } from "../lib/proApp";

type App = "nohivo" | "pro" | "ride" | "store" | "place" | "lingo";
interface Msg { role: "user" | "assistant"; content: string; buttons?: { label: string; to: string }[] }

const SUGGESTIONS: Record<App, { fr: string[]; en: string[] }> = {
  nohivo: { fr: ["Comment marche NOHIVO ?", "Trouver un pro près de moi", "Où en est ma commande ?"], en: ["How does NOHIVO work?", "Find a pro near me", "Where is my order?"] },
  pro: { fr: ["Comment recevoir plus de demandes ?", "Combien j'ai gagné ?", "Mon compte est-il vérifié ?"], en: ["How do I get more requests?", "How much did I earn?", "Is my account verified?"] },
  ride: { fr: ["Combien j'ai gagné cette semaine ?", "Mon abonnement finit quand ?", "Règles d'annulation"], en: ["How much did I earn this week?", "When does my subscription end?", "Cancellation rules"] },
  store: { fr: ["Comment je suis payé ?", "Mes commandes en cours", "Documents demandés"], en: ["How am I paid?", "My current orders", "Required documents"] },
  place: { fr: ["Mes prochaines arrivées", "Quand suis-je payé ?", "Gérer une réclamation"], en: ["My next arrivals", "When am I paid?", "Handle a complaint"] },
  lingo: { fr: ["Comment créer un cours ?", "Mes prochains cours", "Combien je gagne ?"], en: ["How do I create a lesson?", "My next lessons", "How much do I earn?"] },
};

/** Pages where the floating button would cover the page's own main button or a conversation. */
const HIDDEN = /^\/(admin|go|flash|connexion|inscription|mot-de-passe-oublie)(\/|$)|^\/(lingo\/)?messages\/|^\/store\/messages\//;

type Recognition = { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void; stop: () => void };
const speechCtor = (): (new () => Recognition) | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

/**
 * « Assistant NOHIVO » (Romaric, 2026-12-20): a gold button in each application opens a conversation that explains
 * NOHIVO from A to Z and answers with the person's own data. It never pays or books: it offers buttons to the right page.
 */
export function AssistantNohivo() {
  const { user } = useAuth();
  const { lang, errorText } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { pathname } = useLocation();
  const base = appBase(pathname);
  const ride = useRideChrome();
  const pro = useProChrome() && !ride;
  const app: App = base === "/store" ? "store" : base === "/place" ? "place" : pathname.startsWith("/lingo") ? "lingo" : ride ? "ride" : pro ? "pro" : "nohivo";
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [out, setOut] = useState(false);
  const tuck = useRef<ReturnType<typeof setTimeout> | null>(null);
  const storeKey = `nohivo-assistant-${app}`;
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const rec = useRef<Recognition | null>(null);

  useEffect(() => {
    if (!user) return;
    api.get<{ enabled: boolean }>("/assistant/status").then((r) => setEnabled(r.enabled)).catch(() => setEnabled(false));
  }, [user]);
  useEffect(() => {
    try { setMsgs(JSON.parse(sessionStorage.getItem(storeKey) ?? "[]")); } catch { setMsgs([]); }
  }, [storeKey]);
  useEffect(() => {
    try { sessionStorage.setItem(storeKey, JSON.stringify(msgs.slice(-30))); } catch { /* full */ }
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, storeKey]);
  useEffect(() => { setOpen(false); setOut(false); }, [pathname]);
  useEffect(() => () => { if (tuck.current) clearTimeout(tuck.current); }, []);

  if (!user || !enabled || (base === "/admin") || (!open && HIDDEN.test(pathname))) return null;

  const send = async (content: string) => {
    const q = content.trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: q }];
    setMsgs(next);
    setText("");
    setBusy(true);
    try {
      const r = await api.post<{ reply: string; buttons: { label: string; to: string }[] }>("/assistant/chat", {
        app, lang, messages: next.slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 2000) })),
      });
      setMsgs([...next, { role: "assistant", content: r.reply, buttons: r.buttons }]);
    } catch (e) {
      const code = e instanceof ApiRequestError ? e.code : "assistant_unavailable";
      setMsgs([...next, { role: "assistant", content: errorText(code) }]);
    } finally {
      setBusy(false);
    }
  };

  const Speech = speechCtor();
  const listen = () => {
    if (!Speech) return;
    if (listening) { rec.current?.stop(); return; }
    const r = new Speech();
    r.lang = lang === "en" ? "en-US" : "fr-FR";
    r.interimResults = false;
    r.onresult = (e) => { const said = e.results[0]?.[0]?.transcript ?? ""; if (said) void send(said); };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  };

  if (!open) {
    // Tucked into the right edge, with only a small tab showing, so it never covers the page (GO options above all).
    // A first touch slides it out; a touch on the slid-out button opens the Assistant. It slides back in by itself.
    return (
      <button type="button"
        onClick={() => {
          if (out) { setOut(false); setOpen(true); return; }
          setOut(true);
          if (tuck.current) clearTimeout(tuck.current);
          tuck.current = setTimeout(() => setOut(false), 4000);
        }}
        aria-label={l("Assistant NOHIVO", "NOHIVO Assistant")} aria-expanded={out}
        style={{ transform: out ? "translateX(0)" : "translateX(calc(100% - 22px))" }}
        className="fixed right-0 z-40 flex items-center gap-2 rounded-l-full bg-brand-800 py-2.5 pl-2.5 pr-4 text-sm font-semibold text-gold-300 shadow-lg shadow-brand-900/30 transition-transform duration-300 ease-out max-md:bottom-[calc(env(safe-area-inset-bottom)+84px)] md:bottom-6">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-gold-400 text-sm font-extrabold text-brand-900" aria-hidden="true">N</span>
        {l("Assistant", "Assistant")}
      </button>
    );
  }

  const first = user.firstName ? ` ${user.firstName}` : "";
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30 md:p-4" role="dialog" aria-modal="true" aria-label="Assistant NOHIVO" onClick={() => setOpen(false)}>
      <div className="flex h-full w-full flex-col overflow-hidden bg-brand-50 md:max-w-md md:rounded-2xl md:shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 bg-brand-800 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+12px)] text-white">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-gold-400 font-extrabold text-brand-900" aria-hidden="true">N</span>
          <p className="flex-1 font-semibold">Assistant NOHIVO</p>
          <button type="button" className="rounded-full p-2 hover:bg-white/10" onClick={() => setOpen(false)} aria-label={l("Fermer", "Close")}><X className="h-5 w-5" /></button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          <div className="max-w-[85%] rounded-2xl rounded-bl-sm border border-brand-100 bg-white px-3 py-2 text-sm text-ink">
            {l(`Bonjour${first}. Je réponds à toutes vos questions sur NOHIVO.`, `Hello${first}. I answer all your questions about NOHIVO.`)}
          </div>
          {msgs.length === 0 && (
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS[app][lang === "en" ? "en" : "fr"].map((s) => (
                <button key={s} type="button" className="rounded-full border border-gold-300 bg-white px-3 py-1.5 text-xs text-brand-800" onClick={() => void send(s)}>{s}</button>
              ))}
            </div>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={m.role === "user" ? "flex justify-end" : ""}>
              <div className={`max-w-[85%] whitespace-pre-line rounded-2xl px-3 py-2 text-sm ${m.role === "user" ? "rounded-br-sm bg-brand-700 text-white" : "rounded-bl-sm border border-brand-100 bg-white text-ink"}`}>
                {m.content.replace(/\*\*/g, "")}
              </div>
              {m.buttons && m.buttons.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {m.buttons.map((b) => (
                    <Link key={b.to + b.label} to={b.to} onClick={() => setOpen(false)} className="rounded-xl bg-gold-400 px-3 py-2 text-xs font-bold text-brand-900">{b.label}</Link>
                  ))}
                </div>
              )}
            </div>
          ))}
          {busy && <div className="w-16 rounded-2xl border border-brand-100 bg-white px-3 py-2 text-center text-sm text-slate-400">…</div>}
          <div ref={end} />
        </div>
        <form className="flex items-center gap-2 border-t border-brand-100 bg-white p-3 pb-[calc(env(safe-area-inset-bottom)+12px)]" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <input className="input flex-1 rounded-full" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
            placeholder={Speech ? l("Écrivez ou parlez…", "Type or speak…") : l("Écrivez votre question…", "Type your question…")} />
          {Speech && !text && (
            <button type="button" onClick={listen} aria-label={l("Parler", "Speak")}
              className={`grid h-10 w-10 place-items-center rounded-full ${listening ? "bg-gold-400 text-brand-900" : "bg-brand-700 text-gold-300"}`}><Mic className="h-5 w-5" /></button>
          )}
          {(text || !Speech) && (
            <button type="submit" disabled={busy || !text.trim()} aria-label={l("Envoyer", "Send")} className="grid h-10 w-10 place-items-center rounded-full bg-brand-700 text-gold-300 disabled:opacity-50"><Send className="h-5 w-5" /></button>
          )}
        </form>
      </div>
    </div>
  );
}
