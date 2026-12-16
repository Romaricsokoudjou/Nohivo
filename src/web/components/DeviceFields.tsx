import { useI18n } from "../lib/i18n";
import { cleanImei, isImei, isSerial } from "../lib/device";

/**
 * IMEI and serial number of the phone that carries the app, typed by the person: Android does not let an app read them.
 * The IMEI shows when *#06# is dialled.
 */
export function DeviceFields({ imei, serial, onChange }: { imei: string; serial: string; onChange: (v: { imei: string; serial: string }) => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const badImei = imei.trim() !== "" && !isImei(imei);
  const badSerial = serial.trim() !== "" && !isSerial(serial);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="flex flex-col gap-1">
        <span className="label">{l("IMEI du téléphone", "Phone IMEI")}</span>
        <input className="input font-mono" inputMode="numeric" autoComplete="off" maxLength={19} placeholder="*#06#"
          value={imei} onChange={(e) => onChange({ imei: cleanImei(e.target.value), serial })} aria-invalid={badImei} />
        {badImei && <span className="text-xs text-red-700">{l("IMEI incorrect : 15 chiffres.", "Wrong IMEI: 15 digits.")}</span>}
      </label>
      <label className="flex flex-col gap-1">
        <span className="label">{l("Numéro de série du téléphone", "Phone serial number")}</span>
        <input className="input font-mono uppercase" autoComplete="off" maxLength={40}
          value={serial} onChange={(e) => onChange({ imei, serial: e.target.value.toUpperCase() })} aria-invalid={badSerial} />
        {badSerial && <span className="text-xs text-red-700">{l("Numéro de série incorrect.", "Wrong serial number.")}</span>}
      </label>
    </div>
  );
}

export const deviceComplete = (imei: string, serial: string) => isImei(imei) && isSerial(serial);
