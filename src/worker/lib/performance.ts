import { sql } from "drizzle-orm";
import { getSetting } from "./money";
import type { Executor } from "./wallet";

/**
 * Performance of NOHIVO professionals: passengers carried, rides completed, regularity, satisfaction and upheld complaints.
 *
 * Only services really performed and confirmed count: a completed ride paid in cash, or a completed ride paid with the
 * wallet whose payment the client confirmed. Passengers are the number of people of each GO ride (1 when not given);
 * a delivery counts as a ride but carries no passenger, so passengers and rides are never confused.
 * Days are counted in the local time of the ride's city.
 */

export type Period = "day" | "week" | "month";

export interface PerformanceSettings {
  /** Passengers a vehicle must carry in a day for that day to count towards NOHIVO rewards. */
  dailyPassengerGoal: number;
}
export const DEFAULT_PERFORMANCE: PerformanceSettings = { dailyPassengerGoal: 10 };
export const getPerformanceSettings = (db: Executor) => getSetting<PerformanceSettings>(db, "performance", DEFAULT_PERFORMANCE);

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** First and last day (inclusive) of the day, ISO week (Monday to Sunday) or month containing the date. */
export function periodBounds(period: Period, date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  if (period === "day") return { from: iso(d), to: iso(d) };
  if (period === "week") {
    const monday = new Date(d);
    monday.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);
    return { from: iso(monday), to: iso(sunday) };
  }
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  return { from: iso(first), to: iso(last) };
}

/** Today's date in a time zone (YYYY-MM-DD). */
export function todayIn(timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export interface CourierPerformance {
  courierId: string;
  name: string;
  plate: string;
  vehicleType: string;
  city: string;
  rides: number;
  passengers: number;
  deliveries: number;
  activeDays: number;
  qualifyingDays: number;
  bestDay: number;
  avgRating: number | null;
  ratingCount: number;
  confirmedComplaints: number;
  rank: number;
}

/**
 * Ranking of the professionals of a country (or one professional) between two local dates, inclusive:
 * most passengers first, then most rides, then best average rating.
 */
export async function performanceRanking(db: Executor, opts: { from: string; to: string; countryCode?: string; courierId?: string; goal: number }) {
  const rows = (await db.execute(sql`
    WITH counted AS (
      SELECT r.courier_id, (r.completed_at AT TIME ZONE ci.timezone)::date AS day,
             CASE WHEN r.service = 'go' THEN coalesce(r.passengers, 1) ELSE 0 END AS pax,
             (r.service = 'flash') AS delivery, r.rating
      FROM rides r JOIN cities ci ON ci.id = r.city_id
      WHERE r.status = 'completed' AND r.courier_id IS NOT NULL
        AND (r.payment_method = 'cash' OR r.payment_state = 'paid')
        AND (r.completed_at AT TIME ZONE ci.timezone)::date BETWEEN ${opts.from}::date AND ${opts.to}::date
        ${opts.countryCode ? sql`AND ci.country_code = ${opts.countryCode}` : sql``}
    ),
    days AS (SELECT courier_id, day, sum(pax)::int AS pax, count(*)::int AS rides, count(*) FILTER (WHERE delivery)::int AS deliveries
             FROM counted GROUP BY courier_id, day),
    totals AS (
      SELECT d.courier_id, sum(d.rides)::int AS rides, sum(d.pax)::int AS passengers, sum(d.deliveries)::int AS deliveries,
             count(*)::int AS "activeDays", count(*) FILTER (WHERE d.pax >= ${opts.goal})::int AS "qualifyingDays", max(d.pax)::int AS "bestDay"
      FROM days d GROUP BY d.courier_id
    )
    SELECT t.*, co.id AS "courierId", u.first_name || ' ' || u.last_name AS name, co.plate, co.vehicle_type AS "vehicleType", ci.name AS city,
           (SELECT round(avg(c.rating), 2)::float8 FROM counted c WHERE c.courier_id = t.courier_id AND c.rating IS NOT NULL) AS "avgRating",
           (SELECT count(*)::int FROM counted c WHERE c.courier_id = t.courier_id AND c.rating IS NOT NULL) AS "ratingCount",
           (SELECT count(*)::int FROM pro_complaints p WHERE p.courier_id = t.courier_id AND p.status = 'resolved'
              AND p.created_at::date BETWEEN ${opts.from}::date AND ${opts.to}::date) AS "confirmedComplaints",
           rank() OVER (ORDER BY t.passengers DESC, t.rides DESC,
             (SELECT avg(c.rating) FROM counted c WHERE c.courier_id = t.courier_id AND c.rating IS NOT NULL) DESC NULLS LAST)::int AS rank
    FROM totals t JOIN couriers co ON co.id = t.courier_id JOIN users u ON u.id = co.user_id JOIN cities ci ON ci.id = co.city_id
    ORDER BY rank, name`)) as unknown as (CourierPerformance & { courier_id: string })[];
  const out = rows.map(({ courier_id: _ignored, ...r }) => r as CourierPerformance);
  return opts.courierId ? out.filter((r) => r.courierId === opts.courierId) : out;
}

export interface RewardCriteria {
  /** Days of the month on which the professional carried at least the daily passenger goal. */
  minQualifyingDays?: number;
  minPassengers?: number;
  minRides?: number;
  /** Days of the month with at least one ride (regularity). */
  minActiveDays?: number;
  minRating?: number;
  minRatingCount?: number;
  maxConfirmedComplaints?: number;
}

/** Whether a professional meets the conditions of a reward programme, and which ones fail. */
export function checkCriteria(p: CourierPerformance, c: RewardCriteria) {
  const failed: string[] = [];
  if (c.minQualifyingDays != null && p.qualifyingDays < c.minQualifyingDays) failed.push("minQualifyingDays");
  if (c.minPassengers != null && p.passengers < c.minPassengers) failed.push("minPassengers");
  if (c.minRides != null && p.rides < c.minRides) failed.push("minRides");
  if (c.minActiveDays != null && p.activeDays < c.minActiveDays) failed.push("minActiveDays");
  if (c.minRating != null && (p.avgRating ?? 0) < c.minRating) failed.push("minRating");
  if (c.minRatingCount != null && p.ratingCount < c.minRatingCount) failed.push("minRatingCount");
  if (c.maxConfirmedComplaints != null && p.confirmedComplaints > c.maxConfirmedComplaints) failed.push("maxConfirmedComplaints");
  return { eligible: failed.length === 0, failed };
}
