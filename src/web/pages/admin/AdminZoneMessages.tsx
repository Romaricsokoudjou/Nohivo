import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { formatDateTime, useAction } from "../../lib/jobs";
import { flag, useCities, useCountries } from "../../lib/ref";
import type { Country } from "../../lib/types";

interface Zone { country: string; cityId: string | null; cityName: string | null }
interface Sent { id: string; title: string; message: string; link: string | null; targets: { country: string; city: string | null; cityName: string | null }[]; recipients: number; createdAt: string; sender: string }
interface Data { superAdmin: boolean; zones: Zone[]; limit: number | null; sentToday: number; history: Sent[] }

const countryName = (code: string, countries: Country[]) => countries.find((c) => c.code === code)?.name ?? code;
const zoneLabel = (z: Zone, countries: Country[]) => `${flag(z.country)} ${z.cityName ?? countryName(z.country, countries)}${z.cityName ? "" : " · tout le pays"}`;

/**
 * ADMIN › Notifier ma zone (Romaric, 2026-12-22) : « Un administrateur délégué peut envoyer une notification, comme un lien de
 * conférence, à sa ville, ou à son pays, ou aux villes ou pays sur lesquels il a le pouvoir. »
 */
export function AdminZoneMessages() {
  const countries = useCountries();
  const [data, setData] = useState<Data | null>(null);
  const [targets, setTargets] = useState<Zone[]>([]);
  const [country, setCountry] = useState("");
  const [city, setCity] = useState("");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const action = useAction();
  const load = useCallback(() => { api.get<Data>("/admin/zone-messages").then(setData); }, []);
  useEffect(load, [load]);
  const cities = useCities(country || null);

  useEffect(() => {
    setConfirming(false);
    if (!targets.length) return setCount(null);
    let live = true;
    api.post<{ recipients: number }>("/admin/zone-messages/count", { targets: targets.map((t) => ({ country: t.country, city: t.cityId })) })
      .then((r) => live && setCount(r.recipients)).catch(() => live && setCount(null));
    return () => { live = false; };
  }, [targets]);

  if (!data) return <Spinner />;
  // A delegate picks among his own zones; a whole-country zone lets him narrow to one of its cities.
  const ownCountries = data.zones.length ? [...new Set(data.zones.map((z) => z.country))] : null;
  const countryList = ownCountries ? countries.filter((c) => ownCountries.includes(c.code)) : countries;
  const wholeCountry = !ownCountries || data.zones.some((z) => z.country === country && !z.cityId);
  const cityList = wholeCountry ? cities : cities.filter((ci) => data.zones.some((z) => z.country === country && z.cityId === ci.id));
  const add = (z: Zone) => { if (!targets.some((t) => t.country === z.country && t.cityId === z.cityId)) setTargets([...targets, z]); };
  const addPicked = () => {
    if (!country) return;
    const ci = cityList.find((x) => x.id === city);
    if (!ci && !wholeCountry) return;
    add({ country, cityId: ci?.id ?? null, cityName: ci?.name ?? null });
    setCity("");
  };
  const linkOk = !link.trim() || /^https:\/\/\S+$/.test(link.trim());
  const left = data.limit === null ? null : Math.max(0, data.limit - data.sentToday);
  const ready = targets.length > 0 && title.trim().length >= 3 && message.trim().length >= 3 && linkOk && left !== 0 && (count ?? 0) > 0;
  const send = () => action.run(() => api.post("/admin/zone-messages", {
    targets: targets.map((t) => ({ country: t.country, city: t.cityId })), title: title.trim(), message: message.trim(), link: link.trim() || null,
  }).then(() => { setTitle(""); setMessage(""); setLink(""); setTargets([]); setConfirming(false); load(); }), `Notification envoyée à ${count ?? 0} personne${(count ?? 0) > 1 ? "s" : ""}.`);

  return (
    <>
      <PageTitle>{data.superAdmin ? "Notifier une zone" : "Notifier ma zone"}</PageTitle>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <div className="card space-y-4 p-5">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink">À qui</p>
          {data.zones.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {data.zones.map((z) => {
                const on = targets.some((t) => t.country === z.country && t.cityId === z.cityId);
                return (
                  <button key={`${z.country}-${z.cityId}`} type="button" aria-pressed={on}
                    className={`badge ${on ? "bg-brand-700 text-white" : "bg-brand-50 text-brand-800"}`}
                    onClick={() => (on ? setTargets(targets.filter((t) => !(t.country === z.country && t.cityId === z.cityId))) : add(z))}>
                    {zoneLabel(z, countries)}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <select className="input w-auto" aria-label="Pays" value={country} onChange={(e) => { setCountry(e.target.value); setCity(""); }}>
              <option value="">Pays</option>
              {countryList.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
            </select>
            <select className="input w-auto" aria-label="Ville" value={city} disabled={!country} onChange={(e) => setCity(e.target.value)}>
              <option value="">{wholeCountry ? "Tout le pays" : "Ville"}</option>
              {cityList.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <button type="button" className="btn-outline" disabled={!country || (!wholeCountry && !city)} onClick={addPicked}>Ajouter</button>
          </div>
          {targets.some((t) => !data.zones.some((z) => z.country === t.country && z.cityId === t.cityId)) && (
            <div className="flex flex-wrap gap-1.5">
              {targets.filter((t) => !data.zones.some((z) => z.country === t.country && z.cityId === t.cityId)).map((t) => (
                <span key={`${t.country}-${t.cityId}`} className="badge bg-brand-700 text-white">
                  {zoneLabel(t, countries)}
                  <button type="button" className="ml-1 font-bold" aria-label="Retirer" onClick={() => setTargets(targets.filter((x) => x !== t))}>×</button>
                </span>
              ))}
            </div>
          )}
          {count !== null && <p className="text-sm font-semibold text-brand-800">{count} personne{count > 1 ? "s" : ""}</p>}
        </div>
        <input className="input" placeholder="Titre" aria-label="Titre" maxLength={120} value={title} onChange={(e) => { setTitle(e.target.value); setConfirming(false); }} />
        <textarea className="input min-h-28" placeholder="Message" aria-label="Message" maxLength={1000} value={message} onChange={(e) => { setMessage(e.target.value); setConfirming(false); }} />
        <input className="input" placeholder="Lien (https://…), facultatif" aria-label="Lien" inputMode="url" maxLength={255} value={link}
          onChange={(e) => { setLink(e.target.value); setConfirming(false); }} />
        {!linkOk && <p className="text-sm text-red-700">Le lien doit commencer par https://</p>}
        <div className="flex flex-wrap items-center gap-3">
          {confirming ? (
            <>
              <button className="btn-primary" disabled={action.busy || !ready} onClick={send}>Confirmer l'envoi à {count} personne{(count ?? 0) > 1 ? "s" : ""}</button>
              <button className="btn-outline" onClick={() => setConfirming(false)}>Annuler</button>
            </>
          ) : (
            <button className="btn-primary" disabled={!ready} onClick={() => setConfirming(true)}>Envoyer</button>
          )}
          {left !== null && <span className="text-xs text-slate-500">{left} sur {data.limit} aujourd'hui</span>}
        </div>
      </div>

      {data.history.length > 0 && (
        <ul className="card mt-6 divide-y divide-slate-100">
          {data.history.map((h) => (
            <li key={h.id} className="space-y-1 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-semibold text-ink">{h.title}</span>
                <span className="text-xs text-slate-500">{formatDateTime(h.createdAt, "fr")}</span>
              </div>
              <p className="whitespace-pre-line text-sm text-slate-700">{h.message}</p>
              {h.link && <a href={h.link} target="_blank" rel="noopener noreferrer" className="block break-all text-sm text-brand-700 underline">{h.link}</a>}
              <p className="text-xs text-slate-500">
                {h.targets.map((t) => (t.cityName ?? countryName(t.country, countries))).join(", ")} · {h.recipients} personne{h.recipients > 1 ? "s" : ""}
                {data.superAdmin && h.sender ? ` · ${h.sender}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
