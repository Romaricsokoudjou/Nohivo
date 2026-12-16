import { z } from "zod";

/**
 * The phone that carries NOHIVO RIDE or WORKERS (Romaric, 2026-12-16): its IMEI and serial number, typed at registration.
 * Android does not let an ordinary app read either (since Android 10), so the person reads them with *#06# or in Settings.
 */

/** True for a 15-digit IMEI whose last digit is the Luhn check digit. */
export function isImei(value: string): boolean {
  if (!/^\d{15}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let d = Number(value[14 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

export const imeiSchema = z.string().transform((s) => s.replace(/[\s-]/g, "")).refine(isImei, { message: "imei_invalid" });
export const serialSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{4,39}$/, { message: "serial_invalid" });
