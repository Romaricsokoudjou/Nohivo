import { useEffect, useState } from "react";
import { BadgeCheck } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { proAccountLabel, proAccountTone, type ProAccountStatus } from "../lib/proAccount";
import { rideAccountLabel, rideAccountTone, type RideAccountStatus } from "../lib/rideAccount";

interface Identity {
  memberId: string | null;
  pro: { displayName: string | null; accountStatus: ProAccountStatus } | null;
  ride: { plate: string | null; accountStatus: RideAccountStatus } | null;
}

/**
 * Band under the header of NOHIVO PRO and NOHIVO RIDE, as in NOHIVO STORE: the signed-in worker is identified on every
 * screen with their name, their NOHIVO identifier and the status of their account.
 */
export function IdentityBand({ app }: { app: "pro" | "ride" }) {
  const { user } = useAuth();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [data, setData] = useState<Identity | null>(null);
  useEffect(() => {
    if (!user) { setData(null); return; }
    api.get<Identity>("/me/identity").then(setData).catch(() => setData(null));
  }, [user]);
  if (!user) return null;
  const owner = [user.firstName, user.lastName].filter(Boolean).join(" ");
  const pro = data?.pro;
  const ride = data?.ride;
  const name = app === "pro"
    ? pro?.displayName || (data ? l("Pas encore de profil pro", "No pro profile yet") : owner)
    : owner;
  const chip = app === "pro"
    ? pro && <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${proAccountTone(pro.accountStatus)}`}>{proAccountLabel(pro.accountStatus, lang)}</span>
    : ride && <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${rideAccountTone(ride.accountStatus)}`}>{rideAccountLabel(ride.accountStatus, lang)}</span>;
  return (
    <div className="border-t border-white/10">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
        <BadgeCheck className={`h-4 w-4 shrink-0 ${app === "ride" ? "text-ride-300" : "text-gold-300"}`} aria-hidden="true" />
        <span className="font-semibold text-white">{name}</span>
        {data?.memberId && <span className="text-white/60">{data.memberId}</span>}
        {app === "pro" && pro?.displayName && <span className="text-white/60">{owner}</span>}
        {app === "ride" && ride?.plate && <span className="text-white/60">{ride.plate}</span>}
        {app === "ride" && data && !ride && <span className="text-white/60">{l("Inscription chauffeur à terminer", "Driver sign-up to finish")}</span>}
        {chip}
      </div>
    </div>
  );
}
