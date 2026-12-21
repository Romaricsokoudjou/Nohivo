import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { ArrowLeft, CheckCircle2, Circle, FileText, Languages, Plus, Send, Trash2, Upload } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError, formatMoney, toMinor } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";
import { DOC_KINDS, LEARNER_LEVELS, lessonLabel, useTeachingLanguages, type LearnerLevel, type Question } from "../../lib/lessons";

interface MyOffer {
  id: string;
  languageCode: string;
  language: string;
  isNative: boolean;
  level: "native" | "C2" | "C1" | "B2";
  hourlyRateMinor: number;
  currency: string;
  online: boolean;
  atStudent: boolean;
  atTeacher: boolean;
  levelsTaught: LearnerLevel[];
  description: string | null;
  answers: Record<string, unknown>;
  status: "draft" | "pending" | "approved" | "rejected";
  reviewNote: string | null;
  documents: { id: string; kind: string; fileName: string }[];
  specialties?: string[];
  videoStatus?: "none" | "uploading" | "pending" | "approved" | "rejected";
  videoNote?: string | null;
  videoSeconds?: number | null;
  videoStorage?: boolean;
}

export type { MyOffer };

/** What a teacher works on (NOHIVO LINGO filters). */
export const SPECIALTIES = ["conversation", "grammar", "pronunciation", "exams", "business", "travel", "children"] as const;
const SPECIALTY_LABELS: Record<string, { fr: string; en: string }> = {
  conversation: { fr: "Conversation", en: "Conversation" }, grammar: { fr: "Grammaire", en: "Grammar" },
  pronunciation: { fr: "Prononciation", en: "Pronunciation" }, exams: { fr: "Préparation aux examens", en: "Exam preparation" },
  business: { fr: "Langue professionnelle", en: "Business language" }, travel: { fr: "Voyages", en: "Travel" },
  children: { fr: "Enfants", en: "Children" },
};
export const specialtyLabel = (k: string, lang: string) => (lang === "en" ? SPECIALTY_LABELS[k]?.en : SPECIALTY_LABELS[k]?.fr) ?? k;

interface Data {
  profile: boolean;
  published?: boolean;
  slug?: string | null;
  currency?: string | null;
  profileIdentity?: boolean;
  offers: MyOffer[];
}

const statusStyle = {
  draft: "bg-slate-100 text-slate-700",
  pending: "bg-amber-50 text-amber-800",
  approved: "bg-brand-50 text-brand-700",
  rejected: "bg-red-50 text-red-700",
};

const minorUnits = (currency: string) => (["XAF", "XOF", "GNF", "RWF"].includes(currency) ? 0 : 2);

/* ---------------- Offer details (language, native status, rate, formats) ---------------- */

interface DetailsValue {
  languageCode: string;
  isNative: boolean;
  level: "native" | "C2" | "C1" | "B2";
  rate: string;
  online: boolean;
  atStudent: boolean;
  atTeacher: boolean;
  levelsTaught: LearnerLevel[];
  description: string;
  specialties: string[];
}

function DetailsFields({ value, set, currency, lockNative, newOffer, taken }: {
  value: DetailsValue; set: (v: DetailsValue) => void; currency: string; lockNative: boolean; newOffer: boolean; taken: string[];
}) {
  const { lang } = useI18n();
  const l = L(lang);
  const languages = useTeachingLanguages();
  const toggleLevel = (lv: LearnerLevel) =>
    set({ ...value, levelsTaught: value.levelsTaught.includes(lv) ? value.levelsTaught.filter((x) => x !== lv) : [...value.levelsTaught, lv] });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {newOffer && (
        <Field label={l("Langue enseignée", "Language you teach")}>
          <select className="input" required value={value.languageCode} onChange={(e) => set({ ...value, languageCode: e.target.value })}>
            <option value="">{l("Choisir une langue", "Choose a language")}</option>
            {(languages ?? []).filter((x) => !taken.includes(x.code)).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
          </select>
        </Field>
      )}
      <fieldset className={newOffer ? "" : "sm:col-span-2"}>
        <legend className="label">{l("Est-ce votre langue maternelle ?", "Is it your mother tongue?")}</legend>
        <div className="flex flex-wrap gap-4 pt-1 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" className="accent-brand-700" disabled={lockNative} checked={value.isNative} onChange={() => set({ ...value, isNative: true, level: "native" })} />
            {l("Oui, je suis natif", "Yes, I am a native speaker")}
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" className="accent-brand-700" disabled={lockNative} checked={!value.isNative} onChange={() => set({ ...value, isNative: false, level: value.level === "native" ? "C1" : value.level })} />
            {l("Non, je l'ai apprise", "No, I learned it")}
          </label>
        </div>
        {lockNative && <p className="mt-1 text-xs text-slate-500">{l("Modifiable uniquement avant l'envoi du dossier ou après un refus.", "Can only change before sending the file or after a refusal.")}</p>}
      </fieldset>
      {!value.isNative && (
        <Field label={l("Votre niveau certifié", "Your certified level")}>
          <select className="input" disabled={lockNative} value={value.level} onChange={(e) => set({ ...value, level: e.target.value as DetailsValue["level"] })}>
            {(["C2", "C1", "B2"] as const).map((lv) => <option key={lv} value={lv}>{lessonLabel(lv, lang)}</option>)}
          </select>
        </Field>
      )}
      <Field label={`${l("Votre tarif à l'heure", "Your hourly rate")} · ${currency}`} hint={l("Vous fixez librement votre tarif. NOHIVO retient 15 % de chaque cours payé pour l'entretien de la plateforme.", "You set your own rate. NOHIVO keeps 15% of each paid lesson to run the platform.")}>
        <input type="number" className="input" required min={minorUnits(currency) ? 0.01 : 1} step={minorUnits(currency) ? 0.01 : 1}
          value={value.rate} onChange={(e) => set({ ...value, rate: e.target.value })} />
      </Field>
      <fieldset>
        <legend className="label">{l("Formats proposés", "Formats offered")}</legend>
        {([["online", "online"], ["atStudent", "at_student"], ["atTeacher", "at_teacher"]] as const).map(([k, label]) => (
          <label key={k} className="flex items-center gap-2 py-0.5 text-sm">
            <input type="checkbox" className="accent-brand-700" checked={value[k]} onChange={(e) => set({ ...value, [k]: e.target.checked })} />
            {lessonLabel(label, lang)}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend className="label">{l("Niveaux d'élèves acceptés", "Learner levels accepted")}</legend>
        {LEARNER_LEVELS.map((lv) => (
          <label key={lv} className="flex items-center gap-2 py-0.5 text-sm">
            <input type="checkbox" className="accent-brand-700" checked={value.levelsTaught.includes(lv)} onChange={() => toggleLevel(lv)} />
            {lessonLabel(lv, lang)}
          </label>
        ))}
      </fieldset>
      <fieldset className="sm:col-span-2">
        <legend className="label">{l("Ce que vous travaillez avec vos élèves", "What you work on with your learners")}</legend>
        <div className="flex flex-wrap gap-2 pt-1">
          {SPECIALTIES.map((k) => {
            const on = value.specialties.includes(k);
            return (
              <button type="button" key={k} aria-pressed={on} onClick={() => set({ ...value, specialties: on ? value.specialties.filter((x) => x !== k) : [...value.specialties, k] })}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold ${on ? "bg-brand-700 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300"}`}>
                {specialtyLabel(k, lang)}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="sm:col-span-2">
        <Field label={l("Présentation de vos cours (visible des clients)", "About your lessons (shown to clients)")}>
          <textarea className="input min-h-24" maxLength={2000} value={value.description} onChange={(e) => set({ ...value, description: e.target.value })} />
        </Field>
      </div>
    </div>
  );
}

const detailsPayload = (v: DetailsValue, currency: string) => ({
  hourlyRateMinor: toMinor(Number(v.rate), currency),
  online: v.online,
  atStudent: v.atStudent,
  atTeacher: v.atTeacher,
  levelsTaught: v.levelsTaught,
  description: v.description.trim() || null,
  specialties: v.specialties,
  isNative: v.isNative,
  level: v.isNative ? "native" : v.level,
});

function NewOffer({ currency, taken, onCreated }: { currency: string; taken: string[]; onCreated: (id: string) => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { msg, busy, run } = useAction();
  const [value, setValue] = useState<DetailsValue>({
    languageCode: "", isNative: true, level: "native", rate: "", online: true, atStudent: false, atTeacher: false,
    levelsTaught: ["beginner", "elementary", "intermediate"], description: "", specialties: ["conversation"],
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const r = await api.post<{ offer: { id: string } }>("/me/lessons/offers", { languageCode: value.languageCode, ...detailsPayload(value, currency) });
      onCreated(r.offer.id);
    });
  };
  return (
    <section className="card space-y-4 p-6">
      <h2 className="flex items-center gap-2 font-display font-bold text-xl text-ink"><Plus className="h-5 w-5 text-gold-600" aria-hidden="true" />{l("Ajouter une langue", "Add a language")}</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <form onSubmit={submit} className="space-y-4">
        <DetailsFields value={value} set={setValue} currency={currency} lockNative={false} newOffer taken={taken} />
        <button className="btn-primary" disabled={busy}>{l("Continuer vers le questionnaire", "Continue to the questionnaire")}</button>
      </form>
    </section>
  );
}

/* ---------------- Questionnaire ---------------- */

function QuestionInput({ q, value, onChange, disabled }: { q: Question; value: unknown; onChange: (v: unknown) => void; disabled: boolean }) {
  const { lang } = useI18n();
  const l = L(lang);
  const label = lang === "en" ? q.promptEn : q.promptFr;
  const opt = (o: { fr: string; en: string }) => (lang === "en" ? o.en : o.fr);
  const title = <span className="label">{label}{q.required && <span className="text-red-600"> *</span>}</span>;
  switch (q.kind) {
    case "text":
      return <label className="block">{title}<input className="input" maxLength={500} disabled={disabled} value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} /></label>;
    case "long_text":
      return <label className="block">{title}<textarea className="input min-h-24" maxLength={4000} disabled={disabled} value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} /></label>;
    case "number":
      return <label className="block">{title}<input type="number" min={0} max={100} className="input w-32" disabled={disabled} value={value === undefined ? "" : String(value)} onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))} /></label>;
    case "yes_no":
      return (
        <fieldset>{title}
          <div className="flex gap-4 text-sm">
            {[true, false].map((b) => (
              <label key={String(b)} className="flex items-center gap-2"><input type="radio" className="accent-brand-700" disabled={disabled} checked={value === b} onChange={() => onChange(b)} />{b ? l("Oui", "Yes") : l("Non", "No")}</label>
            ))}
          </div>
        </fieldset>
      );
    case "choice":
      return (
        <fieldset>{title}
          {q.options.map((o) => (
            <label key={o.value} className="flex items-center gap-2 py-0.5 text-sm"><input type="radio" className="accent-brand-700" disabled={disabled} checked={value === o.value} onChange={() => onChange(o.value)} />{opt(o)}</label>
          ))}
        </fieldset>
      );
    case "multi": {
      const list = Array.isArray(value) ? (value as string[]) : [];
      return (
        <fieldset>{title}
          {q.options.map((o) => (
            <label key={o.value} className="flex items-center gap-2 py-0.5 text-sm">
              <input type="checkbox" className="accent-brand-700" disabled={disabled} checked={list.includes(o.value)}
                onChange={() => onChange(list.includes(o.value) ? list.filter((x) => x !== o.value) : [...list, o.value])} />{opt(o)}
            </label>
          ))}
        </fieldset>
      );
    }
  }
}

/* ---------------- One offer: details, questionnaire, documents, submission ---------------- */

function OfferCard({ offer, questions, profileIdentity, open, onToggle, reload, extras }: {
  offer: MyOffer; questions: Question[]; profileIdentity: boolean; open: boolean; onToggle: () => void; reload: () => void;
  extras?: (offer: MyOffer, reload: () => void) => ReactNode;
}) {
  const { lang } = useI18n();
  const l = L(lang);
  const editable = offer.status === "draft" || offer.status === "rejected";
  const details = useAction();
  const answersAction = useAction();
  const docsAction = useAction();
  const submitAction = useAction();
  const [value, setValue] = useState<DetailsValue>(() => ({
    languageCode: offer.languageCode, isNative: offer.isNative, level: offer.level,
    rate: String(offer.hourlyRateMinor / 10 ** minorUnits(offer.currency)), online: offer.online, atStudent: offer.atStudent,
    atTeacher: offer.atTeacher, levelsTaught: offer.levelsTaught, description: offer.description ?? "",
    specialties: offer.specialties ?? [],
  }));
  const [answers, setAnswers] = useState<Record<string, unknown>>(offer.answers);
  const [docKind, setDocKind] = useState<string>("cv");
  const [missing, setMissing] = useState<string[]>([]);

  const mine = questions.filter((q) => q.audience === "all" || q.audience === (offer.isNative ? "native" : "non_native"));
  const answered = mine.filter((q) => offer.answers[q.id] !== undefined).length;
  const requiredLeft = mine.filter((q) => q.required && offer.answers[q.id] === undefined).length;
  const kinds = offer.documents.map((d) => d.kind);
  const required = [
    { key: "identity", ok: kinds.includes("identity") || profileIdentity, label: lessonLabel("identity", lang) },
    { key: "cv", ok: kinds.includes("cv"), label: lessonLabel("cv", lang) },
    ...(offer.isNative ? [] : [{ key: "language_certificate", ok: kinds.includes("language_certificate") || kinds.includes("diploma"), label: l("Certificat de langue ou diplôme dans cette langue", "Language certificate or diploma in this language") }]),
  ];

  const saveDetails = (e: FormEvent) => {
    e.preventDefault();
    details.run(() => api.put(`/me/lessons/offers/${offer.id}`, detailsPayload(value, offer.currency)).then(reload), l("Enregistré.", "Saved."));
  };
  const saveAnswers = (e: FormEvent) => {
    e.preventDefault();
    answersAction.run(() => api.put(`/me/lessons/offers/${offer.id}/answers`, { answers }).then(reload), l("Réponses enregistrées.", "Answers saved."));
  };
  const upload = (file: File | undefined) => {
    if (!file) return;
    const fd = new FormData();
    fd.set("kind", docKind);
    fd.set("file", file);
    docsAction.run(() => api.post(`/me/lessons/offers/${offer.id}/documents`, fd).then(reload), l("Document ajouté.", "Document added."));
  };
  const submit = async () => {
    setMissing([]);
    const ok = await submitAction.run(async () => {
      try {
        await api.post(`/me/lessons/offers/${offer.id}/submit`);
      } catch (e) {
        if (e instanceof ApiRequestError && Array.isArray(e.data?.missing)) setMissing(e.data.missing as string[]);
        throw e;
      }
    }, l("Dossier envoyé : l'équipe NOHIVO va le vérifier.", "File sent: the NOHIVO team will review it."));
    if (ok) reload();
  };

  return (
    <article className="card overflow-hidden">
      <button type="button" onClick={onToggle} className="flex w-full flex-wrap items-center justify-between gap-3 p-5 text-left">
        <span className="flex items-center gap-3">
          <Languages className="h-5 w-5 text-gold-600" aria-hidden="true" />
          <span className="text-lg font-semibold text-ink">{offer.language}</span>
          <span className="text-sm text-slate-600">{offer.isNative ? l("Natif", "Native") : `${l("Niveau", "Level")} ${offer.level}`}</span>
          <span className="text-sm font-medium text-brand-700">{formatMoney(offer.hourlyRateMinor, offer.currency, lang)} / h</span>
        </span>
        <span className={`badge ${statusStyle[offer.status]}`}>{lessonLabel(offer.status, lang)}</span>
      </button>

      {open && (
        <div className="space-y-6 border-t border-slate-100 p-5">
          {offer.status === "rejected" && offer.reviewNote && <Alert>{l("Motif du refus : ", "Reason: ")}{offer.reviewNote}</Alert>}
          {offer.status === "pending" && <Alert kind="info">{l("Dossier en cours de vérification. Vous serez notifié de la décision.", "File under review. You will be notified of the decision.")}</Alert>}

          {extras?.(offer, reload)}
          <section className="space-y-3">
            <h3 className="font-semibold text-ink">1. {l("Langue, niveau et tarif", "Language, level and rate")}</h3>
            {details.msg && <Alert kind={details.msg.kind}>{details.msg.text}</Alert>}
            <form onSubmit={saveDetails} className="space-y-4">
              <DetailsFields value={value} set={setValue} currency={offer.currency} lockNative={!editable} newOffer={false} taken={[]} />
              <button className="btn-outline" disabled={details.busy}>{l("Enregistrer", "Save")}</button>
            </form>
          </section>

          <section className="space-y-3">
            <h3 className="font-semibold text-ink">
              2. {l("Questionnaire d'aptitude", "Aptitude questionnaire")}
              <span className="ml-2 text-sm font-normal text-slate-500">{answered}/{mine.length}</span>
            </h3>
            <p className="text-sm text-slate-600">
              {offer.isNative
                ? l("Questions pour les professeurs dont c'est la langue maternelle.", "Questions for teachers whose mother tongue it is.")
                : l("Questions pour les professeurs qui ont appris cette langue.", "Questions for teachers who learned this language.")}
              {" "}{l("Certaines réponses seront affichées sur votre profil pour renseigner les clients.", "Some answers will be shown on your profile to inform clients.")}
            </p>
            {answersAction.msg && <Alert kind={answersAction.msg.kind}>{answersAction.msg.text}</Alert>}
            <form onSubmit={saveAnswers} className="space-y-4">
              {mine.map((q) => (
                <QuestionInput key={q.id} q={q} value={answers[q.id]} disabled={!editable} onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))} />
              ))}
              {editable && <button className="btn-outline" disabled={answersAction.busy}>{l("Enregistrer les réponses", "Save answers")}</button>}
            </form>
          </section>

          <section className="space-y-3">
            <h3 className="font-semibold text-ink">3. {l("Documents", "Documents")}</h3>
            <ul className="space-y-1 text-sm">
              {required.map((r) => (
                <li key={r.key} className="flex items-center gap-2">
                  {r.ok ? <CheckCircle2 className="h-4 w-4 text-brand-600" aria-hidden="true" /> : <Circle className="h-4 w-4 text-slate-400" aria-hidden="true" />}
                  {r.label}{r.key === "identity" && profileIdentity && !kinds.includes("identity") ? l(" (déjà fournie dans votre profil)", " (already in your profile)") : ""}
                </li>
              ))}
            </ul>
            {docsAction.msg && <Alert kind={docsAction.msg.kind}>{docsAction.msg.text}</Alert>}
            {offer.documents.length > 0 && (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
                {offer.documents.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-gold-600" aria-hidden="true" />
                      <span className="truncate">{d.fileName}</span><span className="text-xs text-slate-500">· {lessonLabel(d.kind, lang)}</span></span>
                    {editable && (
                      <button type="button" className="text-red-700" aria-label={l("Supprimer", "Delete")}
                        onClick={() => docsAction.run(() => api.del(`/me/lessons/offers/${offer.id}/documents/${d.id}`).then(reload))}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {editable && (
              <div className="flex flex-wrap items-end gap-3">
                <Field label={l("Type de document", "Document type")}>
                  <select className="input" value={docKind} onChange={(e) => setDocKind(e.target.value)}>
                    {DOC_KINDS.filter((k) => offer.isNative || k !== "native_proof").map((k) => <option key={k} value={k}>{lessonLabel(k, lang)}</option>)}
                  </select>
                </Field>
                <label className="btn-outline cursor-pointer">
                  <Upload className="h-4 w-4" aria-hidden="true" />{l("Ajouter un fichier (PDF ou photo)", "Add a file (PDF or photo)")}
                  <input type="file" className="sr-only" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
                </label>
              </div>
            )}
          </section>

          <section className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
            {submitAction.msg && <div className="w-full"><Alert kind={submitAction.msg.kind}>{submitAction.msg.text}</Alert></div>}
            {missing.length > 0 && (
              <div className="w-full text-sm text-red-700">
                {l("À compléter : ", "Still missing: ")}
                {missing.map((m) => (m === "answers" ? l(`questions obligatoires (${requiredLeft})`, `required questions (${requiredLeft})`) : m === "language_certificate" ? l("certificat ou diplôme de langue", "language certificate or diploma")
                  : m === "languages" ? l("vos langues (maternelle et d'explication)", "your languages (mother tongue and explanation)")
                  : m === "video" ? l("vidéo de présentation de 5 minutes", "5-minute presentation video") : lessonLabel(m, lang))).join(", ")}
              </div>
            )}
            {editable && (
              <button type="button" className="btn-primary" disabled={submitAction.busy} onClick={submit}>
                <Send className="h-4 w-4" aria-hidden="true" />{l("Envoyer mon dossier pour vérification", "Send my file for review")}
              </button>
            )}
            {offer.status === "approved" && (
              <button type="button" className="btn-outline" onClick={() => submitAction.run(() => api.post(`/me/lessons/offers/${offer.id}/withdraw`).then(reload), l("Langue retirée de la recherche.", "Language removed from search."))}>
                {l("Ne plus proposer cette langue", "Stop offering this language")}
              </button>
            )}
            {offer.status !== "pending" && (
              <button type="button" className="text-sm text-red-700 underline" onClick={() => {
                if (!window.confirm(l("Supprimer cette langue et ses documents ?", "Delete this language and its documents?"))) return;
                submitAction.run(() => api.del(`/me/lessons/offers/${offer.id}`).then(reload));
              }}>
                {l("Supprimer", "Delete")}
              </button>
            )}
          </section>
        </div>
      )}
    </article>
  );
}

/**
 * The teacher's space. In NOHIVO LINGO it opens with the teacher's languages (before any offer) and shows, for each
 * language, the presentation video and the suggested rate; it no longer leads to NOHIVO WORKERS.
 */
export function TeacherSpacePage({ lingo }: { lingo?: { header: ReactNode; extras: (offer: MyOffer, reload: () => void) => ReactNode; ready: boolean } } = {}) {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<Data | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    api.get<Data>(`/me/lessons/offers?lang=${lang}`).then((d) => {
      setData(d);
      setOpen((o) => o ?? d.offers.find((x) => x.status === "draft" || x.status === "rejected")?.id ?? null);
    }).catch((e) => setError(errorText(e.code)));
  }, [lang, errorText]);
  useEffect(load, [load]);
  useEffect(() => {
    api.get<{ questions: Question[] }>("/me/lessons/questions").then((r) => setQuestions(r.questions)).catch(() => setQuestions([]));
  }, []);

  const taken = useMemo(() => data?.offers.map((o) => o.languageCode) ?? [], [data]);

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (!data) return <Spinner />;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-10">
      {!lingo && <Link to="/pro" className="inline-flex items-center gap-1 text-sm text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Espace pro", "Pro space")}</Link>}
      {lingo?.header}
      {(!lingo || lingo.ready) && <PageTitle sub={lingo ? l(
        "Proposez une ou plusieurs langues, quel que soit votre pays. Chaque langue est vérifiée par l'équipe NOHIVO avant d'être visible des élèves. Vous fixez votre tarif à l'heure.",
        "Offer one or more languages, whatever your country. Each language is reviewed by the NOHIVO team before learners can see it. You set your hourly rate.",
      ) : l(
        "Proposez une ou plusieurs langues, quel que soit votre pays. Chaque langue est vérifiée par l'équipe NOHIVO avant d'être visible des clients. Vous fixez votre tarif à l'heure.",
        "Offer one or more languages, whatever your country. Each language is reviewed by the NOHIVO team before clients can see it. You set your hourly rate.",
      )}>{l("Mes cours de langue", "My language lessons")}</PageTitle>}

      {lingo && (!lingo.ready || !data.profile) ? null : !data.profile ? (
        <Alert kind="info">
          {l("Créez d'abord votre profil professionnel (nom affiché, ville), puis revenez ici pour ajouter les langues que vous enseignez. ", "First create your professional profile (public name, city), then come back to add the languages you teach. ")}
          <Link to="/pro" className="font-semibold underline">{l("Créer mon profil", "Create my profile")}</Link>
        </Alert>
      ) : (
        <>
          {!data.published && !lingo && (
            <Alert kind="info">
              {l("Votre profil n'est pas encore publié : les clients ne vous verront qu'une fois le profil publié depuis l'espace pro. ", "Your profile is not published yet: clients will only see you once it is published from the pro space. ")}
              <Link to="/pro/profil" className="font-semibold underline">{l("Publier mon profil", "Publish my profile")}</Link>
            </Alert>
          )}
          <ol className="grid gap-3 text-sm sm:grid-cols-4">
            {[
              l("Choisissez la langue et dites si c'est votre langue maternelle", "Pick the language and say whether it is your mother tongue"),
              l("Répondez au questionnaire", "Answer the questionnaire"),
              l("Ajoutez les documents demandés", "Add the requested documents"),
              lingo ? l("Envoyez le dossier : après validation, les élèves peuvent vous choisir", "Send the file: once approved, learners can choose you")
                : l("Envoyez le dossier : après validation, les clients peuvent vous choisir", "Send the file: once approved, clients can choose you"),
            ].map((s, i) => (
              <li key={s} className="card p-4"><span className="font-display text-xl font-bold text-gold-600">{i + 1}</span><p className="mt-1 text-slate-700">{s}</p></li>
            ))}
          </ol>
          {data.offers.map((o) => (
            <OfferCard key={o.id} offer={o} questions={questions} profileIdentity={!!data.profileIdentity} open={open === o.id}
              onToggle={() => setOpen(open === o.id ? null : o.id)} reload={load} extras={lingo?.extras} />
          ))}
          {data.currency && <NewOffer currency={data.currency} taken={taken} onCreated={(id) => { setOpen(id); load(); }} />}
        </>
      )}
    </div>
  );
}
