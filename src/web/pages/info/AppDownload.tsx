import { Link } from "react-router";
import { ChevronDown, Download, Share, Smartphone, SquarePlus } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { ANDROID_APK_URL, isMobileApp } from "../../lib/platform";

/** How to install the NOHIVO apps, and answers to common questions. */
export function AppDownloadPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const inApp = isMobileApp();

  const faq = [
    {
      q: l("L'application est-elle gratuite ?", "Is the app free?"),
      a: l("Oui. Le téléchargement, l'inscription et la recherche de professionnels sont gratuits pour les clients.", "Yes. Downloading, signing up and searching for professionals are free for clients."),
    },
    {
      q: l("Qui peut créer un compte dans l'application ?", "Who can create an account in the app?"),
      a: l(
        "Les clients : particuliers et entreprises qui commandent des services. Les professionnels et les entreprises prestataires s'inscrivent sur le site web, puis peuvent se connecter dans l'application.",
        "Clients: individuals and companies ordering services. Professionals and service companies sign up on the website, then can log in to the app.",
      ),
    },
    {
      q: l("Faut-il mettre l'application à jour ?", "Do I need to update the app?"),
      a: l("Non. L'application affiche toujours la dernière version de NOHIVO : les nouveautés arrivent toutes seules.", "No. The app always shows the latest version of NOHIVO: new features arrive on their own."),
    },
    {
      q: l("Android bloque l'installation, que faire ?", "Android blocks the installation, what should I do?"),
      a: l(
        "Le fichier ne vient pas du Play Store, Android demande donc votre accord. Ouvrez le fichier téléchargé, touchez Paramètres, autorisez l'installation pour votre navigateur, puis revenez en arrière et touchez Installer.",
        "The file does not come from the Play Store, so Android asks for your consent. Open the downloaded file, tap Settings, allow installs from your browser, then go back and tap Install.",
      ),
    },
    {
      q: l("L'application est-elle sur l'App Store ou le Play Store ?", "Is the app on the App Store or Play Store?"),
      a: l("Pas encore. Pour l'instant, elle s'installe directement avec les étapes ci-dessus.", "Not yet. For now, install it directly with the steps above."),
    },
  ];

  return (
    <>
      <section className="bg-brand-950 text-white">
        <div className="mx-auto max-w-5xl px-4 py-16">
          <p className="text-sm font-semibold uppercase tracking-widest text-gold-300">{l("Application mobile", "Mobile app")}</p>
          <h1 className="mt-3 font-display text-4xl leading-tight text-white sm:text-5xl">{l("NOHIVO dans votre poche.", "NOHIVO in your pocket.")}</h1>
          <p className="mt-4 max-w-2xl text-lg text-brand-100/85">
            {l(
              "Trouvez un professionnel, suivez vos demandes et échangez par message, depuis votre téléphone.",
              "Find a professional, follow your requests and chat, from your phone.",
            )}
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-14">
        {inApp && (
          <p className="mb-8 rounded-xl bg-brand-50 p-4 text-sm font-medium text-brand-800">
            {l("Vous utilisez déjà l'application NOHIVO.", "You are already using the NOHIVO app.")}
          </p>
        )}
        <div className="grid gap-6 md:grid-cols-2">
          <div className="card p-6">
            <Smartphone className="h-7 w-7 text-gold-500" aria-hidden="true" />
            <h2 className="mt-3 text-xl font-semibold">Android</h2>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-slate-600">
              <li>{l("Touchez « Télécharger l'APK ».", "Tap “Download the APK”.")}</li>
              <li>{l("Ouvrez le fichier nohivo.apk.", "Open the nohivo.apk file.")}</li>
              <li>{l("Autorisez l'installation si Android le demande.", "Allow the installation if Android asks.")}</li>
            </ol>
            <a href={ANDROID_APK_URL} className="btn-primary mt-6 w-full sm:w-auto" rel="noopener">
              <Download className="h-4 w-4" aria-hidden="true" />
              {l("Télécharger l'APK", "Download the APK")}
            </a>
          </div>
          <div className="card p-6">
            <Smartphone className="h-7 w-7 text-gold-500" aria-hidden="true" />
            <h2 className="mt-3 text-xl font-semibold">iPhone</h2>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-slate-600">
              <li>{l("Ouvrez ce site dans Safari.", "Open this website in Safari.")}</li>
              <li>
                {l("Touchez", "Tap")} <Share className="inline h-4 w-4 align-[-2px] text-brand-700" aria-label={l("Partager", "Share")} />{" "}
                {l("(Partager).", "(Share).")}
              </li>
              <li>
                {l("Choisissez", "Choose")} <SquarePlus className="inline h-4 w-4 align-[-2px] text-brand-700" aria-hidden="true" />{" "}
                {l("« Sur l'écran d'accueil ».", "“Add to Home Screen”.")}
              </li>
            </ol>
            <p className="mt-6 text-sm text-slate-500">{l("L'icône NOHIVO apparaît alors sur votre écran d'accueil.", "The NOHIVO icon then appears on your home screen.")}</p>
          </div>
        </div>

        <p className="mt-8 text-sm text-slate-600">
          {l("Professionnel ou entreprise prestataire ?", "Professional or service company?")}{" "}
          <Link to="/devenir-pro" className="font-semibold text-brand-700">{l("L'inscription se fait sur le site web", "Sign-up happens on the website")}</Link>.
        </p>

        <h2 className="mt-16 font-display text-3xl">{l("Questions fréquentes", "Frequently asked questions")}</h2>
        <div className="mt-6 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {faq.map((f) => (
            <details key={f.q} className="group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-ink">
                {f.q}
                <ChevronDown className="h-5 w-5 shrink-0 text-slate-400 transition group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">{f.a}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
