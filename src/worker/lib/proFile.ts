import { sql } from "drizzle-orm";
import type { Database as Db } from "../db/client";

/**
 * What a professional's file must contain before it can be sent for verification.
 * Required items block the request; recommended items only improve the profile.
 */
export type ProFileItemKey =
  | "profile"
  | "personal"
  | "trades"
  | "location"
  | "hours"
  | "avatar"
  | "identity"
  | "business_registration"
  | "recommendation"
  | "trade_documents"
  | "work_photos"
  | "prices";

export interface ProFileItem {
  key: ProFileItemKey;
  required: boolean;
  done: boolean;
}

export interface ProFileStatus {
  items: ProFileItem[];
  /** Every required item is done: the file can be sent for verification. */
  complete: boolean;
  missing: ProFileItemKey[];
}

const MIN_BIO = 30;

/** Business models that publish listings or a menu instead of trades. Like a company, they show a business registration. */
export const BUSINESS_KINDS: string[] = ["car_rental", "real_estate", "restaurant"];
const needsRegistration = (kind: string) => kind === "company" || BUSINESS_KINDS.includes(kind);

/** Computes the checklist for one professional profile. */
export async function proFileStatus(db: Db, proId: string): Promise<ProFileStatus> {
  const [row] = (await db.execute(sql`
    SELECT pp.kind, pp.headline, pp.bio, pp.years_experience AS "yearsExperience",
           pp.offers_home_service AS "home", pp.offers_workshop_service AS "workshop", pp.workshop_address AS "workshopAddress",
           u.avatar_key AS "avatarKey", u.birth_date IS NOT NULL AS "birthDate", u.phone_verified_at IS NOT NULL AS "phoneVerified",
           pp.neighborhood, cardinality(pp.spoken_languages) AS languages,
           (pp.device_imei IS NOT NULL AND pp.device_serial IS NOT NULL) AS device,
           (SELECT count(*) FROM pro_trades t WHERE t.pro_id = pp.id)::int AS trades,
           (SELECT count(*) FROM teacher_offers o WHERE o.pro_id = pp.id)::int AS offers,
           (SELECT count(*) FROM trade_proposals tp WHERE tp.pro_id = pp.id AND tp.status = 'pending')::int AS proposals,
           (SELECT count(*) FROM pro_availability a WHERE a.pro_id = pp.id)::int AS slots,
           (SELECT count(*) FROM pro_photos p WHERE p.pro_id = pp.id)::int AS photos,
           (SELECT count(*) FROM pro_prices pr WHERE pr.pro_id = pp.id)::int AS prices,
           -- Identity (Romaric, 2026-12-16): ID card front and back, each photographed beside a paper with the day's date and NOHIVO,
           -- and a photo of the person holding the card.
           (EXISTS (SELECT 1 FROM pro_documents d WHERE d.pro_id = pp.id AND d.kind = 'identity' AND d.status <> 'rejected')
            AND EXISTS (SELECT 1 FROM pro_documents d WHERE d.pro_id = pp.id AND d.kind = 'identity_back' AND d.status <> 'rejected')
            AND EXISTS (SELECT 1 FROM pro_documents d WHERE d.pro_id = pp.id AND d.kind = 'identity_selfie' AND d.status <> 'rejected')) AS identity,
           (EXISTS (SELECT 1 FROM pro_documents d WHERE d.pro_id = pp.id AND d.kind = 'recommendation' AND d.status <> 'rejected')
            AND coalesce(pp.referee_name, '') <> '' AND (coalesce(pp.referee_phone, '') <> '' OR coalesce(pp.referee_email, '') <> '')) AS recommendation,
           EXISTS (SELECT 1 FROM pro_documents d WHERE d.pro_id = pp.id AND d.kind = 'business_registration' AND d.status <> 'rejected') AS registration,
           -- Documents the administrator asks for the pro's trades (ADMIN › Catégories et métiers), still missing.
           coalesce((SELECT json_agg(DISTINCT rd.kind) FROM pro_trades x JOIN trades t ON t.id = x.trade_id,
               jsonb_array_elements_text(t.required_documents) AS rd(kind)
             WHERE x.pro_id = pp.id
               AND NOT EXISTS (SELECT 1 FROM pro_documents d WHERE d.pro_id = pp.id AND d.kind::text = rd.kind AND d.status <> 'rejected')), '[]'::json) AS "tradeDocsMissing"
    FROM pro_profiles pp JOIN users u ON u.id = pp.user_id
    WHERE pp.id = ${proId}`)) as unknown as {
    kind: string; headline: string | null; bio: string | null; yearsExperience: number | null;
    home: boolean; workshop: boolean; workshopAddress: string | null; avatarKey: string | null;
    birthDate: boolean; phoneVerified: boolean; neighborhood: string | null; languages: number; device: boolean;
    trades: number; offers: number; proposals: number; slots: number; photos: number; prices: number; identity: boolean; registration: boolean; recommendation: boolean;
    tradeDocsMissing: string[];
  }[];
  if (!row) return { items: [], complete: false, missing: [] };

  const items: ProFileItem[] = [
    { key: "profile", required: true, done: !!row.headline?.trim() && (row.bio?.trim().length ?? 0) >= MIN_BIO && row.yearsExperience != null },
    // Date of birth of the account holder, the languages spoken with clients, and the IMEI and serial number of the phone.
    { key: "personal", required: true, done: row.birthDate && row.languages > 0 && row.device },
    { key: "trades", required: !BUSINESS_KINDS.includes(row.kind), done: row.trades + row.offers + row.proposals > 0 || BUSINESS_KINDS.includes(row.kind) },
    { key: "location", required: true, done: !!row.neighborhood?.trim() && (row.home || (row.workshop && !!row.workshopAddress?.trim())) },
    { key: "hours", required: true, done: row.slots > 0 },
    { key: "avatar", required: true, done: !!row.avatarKey },
    { key: "identity", required: true, done: row.identity },
  ];
  if (needsRegistration(row.kind)) items.push({ key: "business_registration", required: true, done: row.registration });
  // A professional working on their own shows a proof of work or a letter of recommendation, with a reachable contact.
  else items.push({ key: "recommendation", required: true, done: row.recommendation });
  // Papers the administrator asks for the pro's trades (diploma, insurance…), set in ADMIN › Catégories et métiers.
  if ((row.tradeDocsMissing ?? []).length) items.push({ key: "trade_documents", required: true, done: false });
  items.push({ key: "work_photos", required: false, done: row.photos > 0 });
  items.push({ key: "prices", required: false, done: row.prices > 0 });

  const missing = items.filter((i) => i.required && !i.done).map((i) => i.key);
  return { items, complete: missing.length === 0, missing };
}

/** Documents an administrator must approve before granting the badge. */
export async function missingApprovedDocuments(db: Db, proId: string): Promise<string[]> {
  const [row] = (await db.execute(sql`
    SELECT pp.kind,
           EXISTS (SELECT 1 FROM pro_documents d WHERE d.pro_id = pp.id AND d.kind = 'identity' AND d.status = 'approved') AS identity,
           EXISTS (SELECT 1 FROM pro_documents d WHERE d.pro_id = pp.id AND d.kind = 'business_registration' AND d.status = 'approved') AS registration
    FROM pro_profiles pp WHERE pp.id = ${proId}`)) as unknown as { kind: string; identity: boolean; registration: boolean }[];
  if (!row) return [];
  const missing: string[] = [];
  if (!row.identity) missing.push("identity");
  if (needsRegistration(row.kind) && !row.registration) missing.push("business_registration");
  return missing;
}
