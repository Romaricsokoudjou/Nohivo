/** IMEI and serial number of the phone that carries NOHIVO RIDE or WORKERS (Romaric, 2026-12-16). */

export const cleanImei = (v: string) => v.replace(/[\s-]/g, "");

/** True for a 15-digit IMEI whose last digit is the Luhn check digit. */
export function isImei(value: string): boolean {
  const v = cleanImei(value);
  if (!/^\d{15}$/.test(v)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let d = Number(v[14 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

export const cleanSerial = (v: string) => v.trim().toUpperCase();
export const isSerial = (v: string) => /^[A-Z0-9][A-Z0-9-]{4,39}$/.test(cleanSerial(v));
