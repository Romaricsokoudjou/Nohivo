import { Link } from "react-router";
import { BadgeCheck, CalendarCheck, ChevronRight, ClipboardList } from "lucide-react";
import { SearchBar } from "../components/SearchBar";
import { CategoryIcon } from "../components/Icon";
import { LogoMark } from "../components/Logo";
import { useI18n } from "../lib/i18n";
import { useCatalog } from "../lib/ref";
import { useAuth } from "../lib/auth";

export function HomePage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const categories = useCatalog();

  const steps = [
    { icon: ClipboardList, title: t("home.how1.t"), text: t("home.how1.d") },
    { icon: BadgeCheck, title: t("home.how2.t"), text: t("home.how2.d") },
    { icon: CalendarCheck, title: t("home.how3.t"), text: t("home.how3.d") },
  ];

  return (
    <>
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-900 via-brand-800 to-brand-700">
        <svg className="absolute -right-24 -top-24 h-[520px] w-[520px] opacity-10" viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r="90" fill="none" stroke="#e0bd52" strokeWidth="1" />
          <circle cx="100" cy="100" r="60" fill="none" stroke="#e0bd52" strokeWidth="1" />
          <path d="M10 100h180M100 10v180M30 55c45 20 95 20 140 0M30 145c45-20 95-20 140 0" stroke="#e0bd52" fill="none" />
        </svg>
        <div className="relative mx-auto max-w-5xl px-4 pb-20 pt-16 text-center sm:pt-24">
          <LogoMark className="mx-auto h-16 w-16" />
          <h1 className="mt-6 text-3xl font-extrabold leading-tight text-white sm:text-5xl">{t("home.title")}</h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-brand-100 sm:text-lg">{t("home.subtitle")}</p>
          <div className="mx-auto mt-10 max-w-4xl text-left">
            <SearchBar />
          </div>
          <p className="mt-6 text-sm font-medium text-gold-300">{t("home.launch")}</p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-16">
        <h2 className="text-2xl font-bold text-brand-800">{t("home.categories")}</h2>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {(categories ?? []).map((cat) => (
            <Link
              key={cat.id}
              to={`/recherche?category=${cat.slug}&label=${encodeURIComponent(cat.name)}`}
              className="group card flex flex-col gap-3 p-4 transition hover:-translate-y-0.5 hover:border-gold-400 hover:shadow-md"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700 group-hover:bg-brand-700 group-hover:text-gold-400">
                <CategoryIcon name={cat.icon} />
              </span>
              <span className="text-sm font-semibold leading-snug text-slate-800">{cat.name}</span>
              <span className="text-xs text-slate-500">{cat.trades.length} {cat.trades.length > 1 ? "services" : "service"}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="bg-brand-50">
        <div className="mx-auto max-w-7xl px-4 py-16">
          <h2 className="text-2xl font-bold text-brand-800">{t("home.how")}</h2>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {steps.map((s, i) => (
              <div key={i} className="card p-6">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-700 text-gold-400">
                  <s.icon className="h-6 w-6" aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-semibold text-slate-900">{s.title}</h3>
                <p className="mt-2 text-sm text-slate-600">{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-16">
        <div className="flex flex-col items-start justify-between gap-6 rounded-3xl bg-brand-800 p-8 text-white md:flex-row md:items-center md:p-12">
          <div>
            <h2 className="text-2xl font-bold">{t("home.proCta.t")}</h2>
            <p className="mt-2 max-w-xl text-brand-100">{t("home.proCta.d")}</p>
          </div>
          <Link to={user ? "/pro" : "/inscription?type=pro"} className="btn-gold px-6 py-3 text-base">
            {t("nav.becomePro")}
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </>
  );
}
