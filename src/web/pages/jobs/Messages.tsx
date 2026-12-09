import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, ImagePlus, Send, X } from "lucide-react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";

interface ConversationRow { id: string; lastMessageAt: string; otherName: string; role: string; preview: string | null; unread: number }
interface Message { id: string; body: string | null; mine: boolean; hasAttachment: boolean; readAt: string | null; createdAt: string }

const timeFmt = (v: string, lang: string) => {
  const d = new Date(v);
  const sameDay = d.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "fr-FR", sameDay ? { timeStyle: "short" } : { dateStyle: "short", timeStyle: "short" }).format(d);
};

export function ConversationsPage() {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const [rows, setRows] = useState<ConversationRow[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.get<{ conversations: ConversationRow[] }>("/conversations").then((r) => setRows(r.conversations)).catch((e) => setError(errorText(e.code)));
  }, [errorText]);
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <PageTitle>{l("Messages", "Messages")}</PageTitle>
      {error && <Alert>{error}</Alert>}
      {!rows && !error && <Spinner />}
      {rows?.length === 0 && (
        <div className="card p-8 text-center text-slate-600">
          {l("Aucune conversation. Vous pouvez écrire à un professionnel depuis son profil ou depuis une demande.", "No conversations yet. You can write to a professional from their profile or from a request.")}
        </div>
      )}
      <ul className="card divide-y divide-slate-100">
        {rows?.map((c) => (
          <li key={c.id}>
            <Link to={`/messages/${c.id}`} className="flex items-center gap-4 p-4 hover:bg-slate-50">
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className={`truncate ${c.unread ? "font-bold text-brand-800" : "font-semibold"}`}>{c.otherName}</span>
                  <span className="shrink-0 text-xs text-slate-500">{timeFmt(c.lastMessageAt, lang)}</span>
                </div>
                <p className="truncate text-sm text-slate-600">{c.preview || l("Photo", "Photo")}</p>
              </div>
              {c.unread > 0 && <span className="badge bg-gold-500 text-brand-900">{c.unread}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ConversationPage() {
  const { id } = useParams();
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const [conv, setConv] = useState<{ id: string; role: string; otherName: string; proSlug: string } | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const action = useAction();
  const bottom = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api.get<{ conversation: typeof conv; messages: Message[] }>(`/conversations/${id}`)
      .then((r) => { setConv(r.conversation); setMessages(r.messages); })
      .catch((e) => setError(errorText(e.code)));
  }, [id, errorText]);

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") load(); }, 8000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [messages.length]);

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !file) return;
    action.run(async () => {
      if (file) {
        const fd = new FormData();
        fd.append("body", text);
        fd.append("file", file);
        await api.post(`/conversations/${id}/messages`, fd);
      } else {
        await api.post(`/conversations/${id}/messages`, { body: text });
      }
      setText("");
      setFile(null);
      load();
    });
  };

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (!conv) return <Spinner />;

  return (
    <div className="mx-auto flex max-w-3xl flex-col px-4 py-6" style={{ minHeight: "calc(100vh - 4rem)" }}>
      <div className="mb-4 flex items-center gap-3">
        <Link to="/messages" aria-label={l("Retour", "Back")}><ArrowLeft className="h-5 w-5 text-brand-700" /></Link>
        {conv.role === "client" ? <Link to={`/p/${conv.proSlug}`} className="text-lg font-bold text-brand-800 underline">{conv.otherName}</Link>
          : <span className="text-lg font-bold text-brand-800">{conv.otherName}</span>}
      </div>
      <div className="card flex-1 space-y-3 overflow-y-auto p-4" style={{ maxHeight: "60vh" }}>
        {messages.length === 0 && <p className="py-8 text-center text-sm text-slate-500">{l("Écrivez votre premier message.", "Write your first message.")}</p>}
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm ${m.mine ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-800"}`}>
              {m.hasAttachment && (
                <a href={`/api/v1/messages/${m.id}/attachment`} target="_blank" rel="noreferrer">
                  <img src={`/api/v1/messages/${m.id}/attachment`} alt="" className="mb-2 max-h-60 rounded-lg" loading="lazy" />
                </a>
              )}
              {m.body && <p className="whitespace-pre-line">{m.body}</p>}
              <p className={`mt-1 text-right text-[10px] ${m.mine ? "text-brand-100" : "text-slate-500"}`}>
                {timeFmt(m.createdAt, lang)}{m.mine && m.readAt ? ` · ${l("lu", "read")}` : ""}
              </p>
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      {action.msg?.kind === "error" && <div className="mt-3"><Alert>{action.msg.text}</Alert></div>}
      <form onSubmit={send} className="mt-3 flex items-end gap-2">
        <label className="btn-outline cursor-pointer px-3" aria-label={l("Joindre une photo", "Attach a photo")}>
          <ImagePlus className="h-5 w-5" aria-hidden="true" />
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
        </label>
        <div className="flex-1">
          {file && (
            <div className="mb-2 inline-flex items-center gap-2 rounded-lg bg-slate-100 px-2 py-1 text-xs">
              {file.name}
              <button type="button" onClick={() => setFile(null)} aria-label={l("Retirer", "Remove")}><X className="h-3 w-3" aria-hidden="true" /></button>
            </div>
          )}
          <textarea className="input min-h-12" rows={2} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(e); } }}
            placeholder={l("Votre message", "Your message")} />
        </div>
        <button className="btn-primary px-3" disabled={action.busy} aria-label={l("Envoyer", "Send")}><Send className="h-5 w-5" aria-hidden="true" /></button>
      </form>
    </div>
  );
}
