import { useEffect, useState } from "react";
import { Link } from "react-router";
import { BriefcaseBusiness } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { photo } from "../lib/photos";

/**
 * Welcome screen of the NOHIVO app for someone not signed in (Romaric, 2026-12-22 : « La première afiche doit être du genre,
 * inspire toi juste de ceci … Dois unique, evolue et garde notre esprit »): real photos of people of every origin in turn,
 * then « Se connecter » and « Créer un compte ».
 */
const SLIDES = [
  "photo-1542278881-48c06d8c8286", // woman, Lagos
  "photo-1688241320695-6ca991df8818", // craftsman at work, Ghana
  "photo-1768244016470-271b210a8407", // friends, Kenya
  "photo-1625283518288-00362afc8663", // friends of mixed origins, London
];
const SLIDE_MS = 4000;

export function WelcomePage() {
  const { lang, setLang } = useI18n();
  const en = lang === "en";
  const [index, setIndex] = useState(0);
  const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    if (still) return;
    const t = window.setInterval(() => setIndex((i) => (i + 1) % SLIDES.length), SLIDE_MS);
    return () => window.clearInterval(t);
  }, [still]);

  return (
    <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col bg-ivory px-5 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-[calc(env(safe-area-inset-top)+14px)] md:min-h-[calc(100vh-72px)] md:py-10">
      <div className="flex items-center justify-between">
        <span className="font-display text-2xl font-extrabold tracking-tight text-brand-800">nohivo<span className="text-gold-500">.</span></span>
        <span className="flex gap-1 text-sm font-semibold">
          {(["fr", "en"] as const).map((l) => (
            <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l}
              className={`rounded-full px-2.5 py-1 ${lang === l ? "bg-brand-700 text-white" : "text-slate-500"}`}>{l.toUpperCase()}</button>
          ))}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-4 gap-1.5" aria-hidden="true">
        {SLIDES.map((id, i) => (
          <span key={id} className={`h-1 rounded-full transition-colors duration-500 ${i <= index ? "bg-gold-400" : "bg-slate-200"}`} />
        ))}
      </div>

      <div className="relative mt-4 min-h-[300px] flex-1 overflow-hidden rounded-3xl bg-brand-900">
        {SLIDES.map((id, i) => (
          <img key={id} src={photo(id, 900, 1200)} alt="" loading={i === 0 ? "eager" : "lazy"}
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-1000 ${i === index ? "opacity-100" : "opacity-0"}`} />
        ))}
        <div className="absolute inset-0 bg-gradient-to-t from-brand-950/50 via-transparent to-transparent" aria-hidden="true" />
      </div>

      <h1 className="mt-6 text-center font-display text-[1.7rem] font-bold leading-tight text-ink">
        {en ? "All of NOHIVO, in one app" : "Tout NOHIVO, dans une seule appli"}
      </h1>
      <p className="mt-2 text-center text-slate-600">
        {en ? "A pro, a ride, a meal, a purchase: wherever you are." : "Un pro, une course, un repas, un achat : partout où vous êtes."}
      </p>

      <div className="mt-6 space-y-2.5">
        <Link to="/connexion" className="btn-primary w-full">{en ? "Log in" : "Se connecter"}</Link>
        <Link to="/inscription" className="btn w-full border-2 border-gold-400 bg-white font-semibold text-brand-800">{en ? "Create an account" : "Créer un compte"}</Link>
      </div>
      <p className="mt-4 flex items-center justify-center gap-1.5 text-sm text-slate-700">
        <BriefcaseBusiness className="h-4 w-4" aria-hidden="true" />
        {en ? "I am a pro: " : "Je suis un pro : "}
        <Link to="/rejoindre" className="font-semibold text-gold-700">{en ? "Join NOHIVO" : "Rejoindre NOHIVO"}</Link>
      </p>
      <p className="mt-3 text-center text-xs text-slate-500">
        <Link to="/a-propos">{en ? "About" : "À propos"}</Link> · <Link to="/confidentialite">{en ? "Privacy" : "Confidentialité"}</Link> · <Link to="/conditions">{en ? "Terms" : "Conditions"}</Link>
      </p>
    </div>
  );
}
