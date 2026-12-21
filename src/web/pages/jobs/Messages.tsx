import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Download, FileText, Mic, Paperclip, Pause, Phone, PhoneIncoming, PhoneMissed, Play, Send, Trash2, Video, X } from "lucide-react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";
import { useCalls } from "../../lib/calls";
import { realtime } from "../../lib/realtime";

interface ConversationRow {
  id: string; lastMessageAt: string; otherName: string; role: string; preview: string | null; unread: number;
  previewKind: string | null; previewName: string | null;
}
interface Message {
  id: string; body: string | null; kind: "text" | "image" | "file" | "audio" | "call"; mine: boolean; hasAttachment: boolean;
  attachmentName: string | null; attachmentType: string | null; attachmentSize: number | null; durationSec: number | null;
  callVideo: boolean | null; callStatus: string | null; callMine: boolean | null; readAt: string | null; createdAt: string;
}

const timeFmt = (v: string, lang: string) => {
  const d = new Date(v);
  const sameDay = d.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "fr-FR", sameDay ? { timeStyle: "short" } : { dateStyle: "short", timeStyle: "short" }).format(d);
};

function previewLabel(c: ConversationRow, l: (fr: string, en: string) => string) {
  if (c.previewKind === "audio") return l("Message vocal", "Voice message");
  if (c.previewKind === "call") return l("Appel", "Call");
  if (c.previewKind === "file" && !c.preview) return `${l("Fichier", "File")} : ${c.previewName ?? ""}`;
  return c.preview || l("Photo", "Photo");
}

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
                <p className="truncate text-sm text-slate-600">{previewLabel(c, l)}</p>
              </div>
              {c.unread > 0 && <span className="badge bg-gold-500 text-brand-900">{c.unread}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ACCEPT = [
  "image/jpeg", "image/png", "image/webp", "image/gif", ".heic", "application/pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
  ".odt", ".ods", ".txt", ".csv", ".zip", "audio/*", "video/mp4", "video/quicktime",
].join(",");
const MAX_FILE = 10 * 1024 * 1024;
const MAX_VOICE_SEC = 300;

const sizeFmt = (n: number | null) => {
  if (!n) return "";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} Ko`;
  return `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
};
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Picks a recording format the current browser supports; MP4/AAC first because every phone can play it. */
function recorderType() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const t of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return "";
}

/** Voice message player. The file is fetched once as a blob so it plays everywhere, including iPhone. */
function VoicePlayer({ id, duration, mine }: { id: string; duration: number | null; mine: boolean }) {
  const { lang } = useI18n();
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [total, setTotal] = useState(duration ?? 0);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => () => {
    if (audio.current) {
      audio.current.pause();
      URL.revokeObjectURL(audio.current.src);
    }
  }, []);

  const toggle = async () => {
    if (audio.current) {
      if (playing) audio.current.pause();
      else void audio.current.play().catch(() => setFailed(true));
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/messages/${id}/attachment`, { credentials: "same-origin" });
      if (!res.ok) throw new Error();
      const a = new Audio(URL.createObjectURL(await res.blob()));
      a.onplay = () => setPlaying(true);
      a.onpause = () => setPlaying(false);
      a.onended = () => { setPlaying(false); setPos(0); };
      a.ontimeupdate = () => setPos(a.currentTime);
      a.onloadedmetadata = () => { if (Number.isFinite(a.duration) && a.duration > 0) setTotal(a.duration); };
      audio.current = a;
      await a.play();
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const pct = total > 0 ? Math.min(100, (pos / total) * 100) : 0;
  return (
    <div className="flex min-w-48 items-center gap-3 py-1">
      <button type="button" onClick={toggle} disabled={loading}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${mine ? "bg-white text-brand-700" : "bg-brand-700 text-white"}`}
        aria-label={playing ? "Pause" : lang === "en" ? "Play" : "Écouter"}>
        {loading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
          : playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
      </button>
      <div className="flex-1">
        <div className={`h-1.5 rounded-full ${mine ? "bg-white/30" : "bg-slate-300"}`}>
          <div className={`h-1.5 rounded-full ${mine ? "bg-gold-300" : "bg-brand-700"}`} style={{ width: `${pct}%` }} />
        </div>
        <p className={`mt-1 text-[11px] ${mine ? "text-brand-100" : "text-slate-500"}`}>
          {failed ? (lang === "en" ? "Cannot play" : "Lecture impossible") : clock(playing || pos ? pos : total)}
        </p>
      </div>
      <Mic className={`h-4 w-4 shrink-0 ${mine ? "text-gold-300" : "text-brand-700"}`} aria-hidden="true" />
    </div>
  );
}

export function ConversationPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const calls = useCalls();
  const [conv, setConv] = useState<{ id: string; role: string; otherName: string; proSlug: string | null; rideId?: string | null; open?: boolean } | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [voiceHint, setVoiceHint] = useState(false);
  const action = useAction();
  const bottom = useRef<HTMLDivElement>(null);
  const autoCall = useRef(false);

  // Voice recording
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const recStart = useRef(0);
  const recTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const discard = useRef(false);

  const load = useCallback(() => {
    api.get<{ conversation: typeof conv; messages: Message[] }>(`/conversations/${id}`)
      .then((r) => { setConv(r.conversation); setMessages(r.messages); })
      .catch((e) => setError(errorText(e.code)));
  }, [id, errorText]);

  useEffect(() => {
    load();
    const off = realtime.subscribe((e) => { if (e.type === "message" && e.conversationId === id) load(); });
    let tick = 0;
    const timer = setInterval(() => {
      tick++;
      if (document.visibilityState === "visible" && (!realtime.connected || tick % 4 === 0)) load();
    }, 8000);
    return () => { off(); clearInterval(timer); };
  }, [load, id]);

  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [messages.length]);

  // Links from the profile ("Appeler") or from a missed call ("Laisser un message vocal").
  useEffect(() => {
    if (!conv || autoCall.current || conv.open === false) return;
    const appel = params.get("appel");
    if (appel === "audio" || appel === "video") {
      autoCall.current = true;
      calls.startCall(conv.id, conv.otherName, appel === "video");
    }
    if (params.get("vocal")) setVoiceHint(true);
    if (appel || params.get("vocal")) setParams({}, { replace: true });
  }, [conv, params, setParams, calls]);

  useEffect(() => () => {
    clearInterval(recTimer.current);
    discard.current = true;
    recorder.current?.state === "recording" && recorder.current.stop();
  }, []);

  const post = (fd: FormData | { body: string }) => action.run(async () => {
    await api.post(`/conversations/${id}/messages`, fd);
    load();
  });

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !file) return;
    if (file && file.size > MAX_FILE) {
      action.setMsg({ kind: "error", text: errorText("file_too_large") });
      return;
    }
    const body = text;
    const f = file;
    void (async () => {
      let ok: boolean;
      if (f) {
        const fd = new FormData();
        fd.append("body", body);
        fd.append("file", f);
        ok = await post(fd);
      } else ok = await post({ body });
      if (ok) { setText(""); setFile(null); }
    })();
  };

  const startRecording = async () => {
    setVoiceHint(false);
    action.setMsg(null);
    const type = recorderType();
    if (type === null || !navigator.mediaDevices?.getUserMedia) {
      action.setMsg({ kind: "error", text: l("Votre navigateur ne permet pas d'enregistrer un message vocal.", "Your browser cannot record voice messages.") });
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      action.setMsg({ kind: "error", text: l("Autorisez l'accès au micro pour enregistrer un message vocal.", "Allow microphone access to record a voice message.") });
      return;
    }
    const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48_000 } : undefined);
    chunks.current = [];
    discard.current = false;
    rec.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(recTimer.current);
      setRecording(false);
      const seconds = Math.round((Date.now() - recStart.current) / 1000);
      if (discard.current || !chunks.current.length || seconds < 1) return;
      const mime = (rec.mimeType || type || "audio/webm").split(";")[0];
      const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
      const blob = new Blob(chunks.current, { type: mime });
      const fd = new FormData();
      fd.append("file", new File([blob], `message-vocal.${ext}`, { type: mime }));
      fd.append("duration", String(seconds));
      void post(fd);
    };
    recorder.current = rec;
    recStart.current = Date.now();
    setRecSec(0);
    rec.start(1000);
    setRecording(true);
    recTimer.current = setInterval(() => {
      const s = Math.floor((Date.now() - recStart.current) / 1000);
      setRecSec(s);
      if (s >= MAX_VOICE_SEC) rec.stop();
    }, 250);
  };

  const stopRecording = (keep: boolean) => {
    discard.current = !keep;
    if (recorder.current?.state === "recording") recorder.current.stop();
  };

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (!conv) return <Spinner />;

  const callLabel = (m: Message) => {
    const video = !!m.callVideo;
    switch (m.callStatus) {
      case "ended": return `${video ? l("Appel vidéo", "Video call") : l("Appel audio", "Audio call")}${m.durationSec ? ` · ${clock(m.durationSec)}` : ""}`;
      case "declined": return m.callMine ? l("Appel refusé", "Call declined") : l("Appel refusé par vous", "Call you declined");
      default: return m.callMine
        ? (video ? l("Appel vidéo sans réponse", "Unanswered video call") : l("Appel sans réponse", "Unanswered call"))
        : (video ? l("Appel vidéo manqué", "Missed video call") : l("Appel manqué", "Missed call"));
    }
  };

  const busy = action.busy || calls.busy;
  // The ride, the delivery or the mission is over: the conversation is only read (Romaric, 2026-12-21).
  const open = conv.open !== false;

  return (
    <div className="mx-auto flex max-w-3xl flex-col px-4 py-6" style={{ minHeight: "calc(100vh - 4rem)" }}>
      <div className="mb-4 flex items-center gap-3">
        <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(conv.rideId ? `/courses/${conv.rideId}` : "/demandes"))}
          aria-label={l("Retour", "Back")}><ArrowLeft className="h-5 w-5 text-brand-700" /></button>
        <div className="min-w-0 flex-1">
          <span className="block truncate text-lg font-bold text-brand-800">{conv.otherName}</span>
          {!open && <span className="text-xs font-semibold text-slate-500">{l("Discussion terminée", "Conversation ended")}</span>}
        </div>
        {open && <>
        <button type="button" className="btn-outline px-3" disabled={calls.busy} onClick={() => calls.startCall(conv.id, conv.otherName, false)}
          aria-label={l("Appel audio", "Audio call")} title={l("Appel audio", "Audio call")}>
          <Phone className="h-5 w-5" aria-hidden="true" />
        </button>
        <button type="button" className="btn-outline px-3" disabled={calls.busy} onClick={() => calls.startCall(conv.id, conv.otherName, true)}
          aria-label={l("Appel vidéo", "Video call")} title={l("Appel vidéo", "Video call")}>
          <Video className="h-5 w-5" aria-hidden="true" />
        </button>
        </>}
      </div>
      <div className="card flex-1 space-y-3 overflow-y-auto p-4" style={{ maxHeight: "60vh" }}>
        {messages.length === 0 && open && <p className="py-8 text-center text-sm text-slate-500">{l("Écrivez votre premier message, envoyez un vocal ou appelez.", "Write your first message, send a voice note or call.")}</p>}
        {messages.map((m) => m.kind === "call" ? (
          <div key={m.id} className="flex justify-center">
            <div className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs ${m.callStatus === "ended" ? "bg-brand-50 text-brand-800" : "bg-red-50 text-red-700"}`}>
              {m.callStatus === "ended" ? (m.callVideo ? <Video className="h-3.5 w-3.5" aria-hidden="true" /> : <PhoneIncoming className="h-3.5 w-3.5" aria-hidden="true" />)
                : <PhoneMissed className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{callLabel(m)}</span>
              <span className="text-slate-500">· {timeFmt(m.createdAt, lang)}</span>
              {open && !m.callMine && m.callStatus !== "ended" && (
                <button type="button" className="font-semibold underline" disabled={calls.busy} onClick={() => calls.startCall(conv.id, conv.otherName, !!m.callVideo)}>
                  {l("Rappeler", "Call back")}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm ${m.mine ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-800"}`}>
              {m.hasAttachment && m.kind === "image" && (
                <a href={`/api/v1/messages/${m.id}/attachment`} target="_blank" rel="noreferrer">
                  <img src={`/api/v1/messages/${m.id}/attachment`} alt="" className="mb-2 max-h-60 rounded-lg" loading="lazy" />
                </a>
              )}
              {m.hasAttachment && m.kind === "audio" && <VoicePlayer id={m.id} duration={m.durationSec} mine={m.mine} />}
              {m.hasAttachment && m.kind === "file" && (
                <a href={`/api/v1/messages/${m.id}/attachment?download=1`} download={m.attachmentName ?? true}
                  className={`mb-1 flex items-center gap-3 rounded-xl px-3 py-2 ${m.mine ? "bg-white/10 hover:bg-white/20" : "bg-white hover:bg-slate-50"}`}>
                  <FileText className={`h-8 w-8 shrink-0 ${m.mine ? "text-gold-300" : "text-brand-700"}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{m.attachmentName}</span>
                    <span className={`text-xs ${m.mine ? "text-brand-100" : "text-slate-500"}`}>{sizeFmt(m.attachmentSize)}</span>
                  </span>
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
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
      {voiceHint && !recording && (
        <p className="mt-3 rounded-xl bg-gold-50 px-3 py-2 text-sm text-brand-900">
          {l("Appuyez sur le micro pour enregistrer votre message vocal.", "Tap the microphone to record your voice message.")}
        </p>
      )}

      {!open ? null : recording ? (
        <div className="mt-3 flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-3 py-2">
          <button type="button" className="btn-outline px-3" onClick={() => stopRecording(false)} aria-label={l("Annuler l'enregistrement", "Cancel recording")}>
            <Trash2 className="h-5 w-5" aria-hidden="true" />
          </button>
          <span className="h-3 w-3 animate-pulse rounded-full bg-red-600" aria-hidden="true" />
          <span className="flex-1 text-sm font-semibold text-red-700" aria-live="polite">
            {l("Enregistrement", "Recording")} {clock(recSec)} <span className="font-normal text-red-500">/ {clock(MAX_VOICE_SEC)}</span>
          </span>
          <button type="button" className="btn-primary px-3" onClick={() => stopRecording(true)} aria-label={l("Envoyer le message vocal", "Send voice message")}>
            <Send className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <form onSubmit={send} className="mt-3 flex items-end gap-2">
          <label className="btn-outline cursor-pointer px-3" aria-label={l("Joindre une photo ou un fichier", "Attach a photo or a file")} title={l("Photo ou fichier", "Photo or file")}>
            <Paperclip className="h-5 w-5" aria-hidden="true" />
            <input type="file" accept={ACCEPT} className="sr-only" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          </label>
          <div className="flex-1">
            {file && (
              <div className="mb-2 inline-flex max-w-full items-center gap-2 rounded-lg bg-slate-100 px-2 py-1 text-xs">
                <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{file.name}</span>
                <span className="shrink-0 text-slate-500">{sizeFmt(file.size)}</span>
                <button type="button" onClick={() => setFile(null)} aria-label={l("Retirer", "Remove")}><X className="h-3 w-3" aria-hidden="true" /></button>
              </div>
            )}
            <textarea className="input min-h-12" rows={2} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(e); } }}
              placeholder={l("Votre message", "Your message")} />
          </div>
          {text.trim() || file ? (
            <button className="btn-primary px-3" disabled={busy} aria-label={l("Envoyer", "Send")}><Send className="h-5 w-5" aria-hidden="true" /></button>
          ) : (
            <button type="button" className={`btn-primary px-3 ${voiceHint ? "ring-4 ring-gold-400" : ""}`} disabled={busy} onClick={startRecording}
              aria-label={l("Enregistrer un message vocal", "Record a voice message")} title={l("Message vocal", "Voice message")}>
              <Mic className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </form>
      )}
    </div>
  );
}
