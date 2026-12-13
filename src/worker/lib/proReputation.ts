import { sql } from "drizzle-orm";
import type { Database } from "../db/client";

/** Below this number of appointments, rates are shown but no reliability score is given. */
export const RELIABILITY_MIN_JOBS = 3;

export interface ProReputation {
  periodMonths: number;
  rating: { avg: number; count: number; distribution: Record<"1" | "2" | "3" | "4" | "5", number> };
  requests: { received: number; answered: number; accepted: number; declined: number; medianResponseMinutes: number | null };
  jobs: { total: number; completed: number; cancelledByPro: number; cancelledByClient: number; withArrival: number; onTime: number };
  disputes: { total: number; open: number };
  rates: { response: number | null; acceptance: number | null; cancellation: number | null; completion: number | null; punctuality: number | null };
  reliability: number | null;
}

const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

/**
 * Reputation of a professional over the last 12 months, computed from the shared requests, quotes, bookings,
 * status history, disputes and reviews. Nothing here can be edited by the professional: reviews stay as clients wrote
 * them (the professional may only reply), and every rate comes from what actually happened.
 */
export async function proReputation(db: Database, proId: string): Promise<ProReputation> {
  const months = 12;
  const since = sql`now() - make_interval(months => ${months})`;
  const [row] = (await db.execute(sql`
    WITH req AS (
      SELECT r.id, r.created_at, r.status, r.declined_at,
        (SELECT min(q.created_at) FROM quotes q WHERE q.request_id = r.id) AS quoted_at,
        (SELECT min(b.created_at) FROM bookings b WHERE b.request_id = r.id) AS booked_at
      FROM service_requests r WHERE r.pro_id = ${proId} AND r.created_at > ${since}
    ), req2 AS (
      SELECT *, least(quoted_at, booked_at, declined_at) AS answered_at FROM req
    ), bk AS (
      SELECT b.id, b.status, b.scheduled_at, b.arrived_at, b.client_id,
        (SELECT h.actor_id FROM booking_status_history h WHERE h.booking_id = b.id AND h.to_status = 'cancelled'
          ORDER BY h.created_at DESC LIMIT 1) AS cancelled_by
      FROM bookings b WHERE b.pro_id = ${proId} AND b.created_at > ${since}
    )
    SELECT
      (SELECT count(*) FROM req2 WHERE answered_at IS NOT NULL OR status NOT IN ('cancelled', 'expired'))::int AS received,
      (SELECT count(*) FROM req2 WHERE answered_at IS NOT NULL)::int AS answered,
      (SELECT count(*) FROM req2 WHERE quoted_at IS NOT NULL OR booked_at IS NOT NULL)::int AS accepted,
      (SELECT count(*) FROM req2 WHERE declined_at IS NOT NULL AND quoted_at IS NULL AND booked_at IS NULL)::int AS declined,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM answered_at - created_at) / 60)
         FROM req2 WHERE answered_at IS NOT NULL)::float8 AS "medianResponseMinutes",
      (SELECT count(*) FROM bk WHERE status <> 'pending')::int AS "jobsTotal",
      (SELECT count(*) FROM bk WHERE status IN ('completed', 'confirmed'))::int AS completed,
      (SELECT count(*) FROM bk WHERE status = 'cancelled' AND cancelled_by IS DISTINCT FROM client_id)::int AS "cancelledByPro",
      (SELECT count(*) FROM bk WHERE status = 'cancelled' AND cancelled_by = client_id)::int AS "cancelledByClient",
      (SELECT count(*) FROM bk WHERE arrived_at IS NOT NULL)::int AS "withArrival",
      (SELECT count(*) FROM bk WHERE arrived_at IS NOT NULL AND arrived_at <= scheduled_at + interval '15 minutes')::int AS "onTime",
      (SELECT count(*) FROM disputes d JOIN bookings b ON b.id = d.booking_id WHERE b.pro_id = ${proId} AND d.created_at > ${since})::int AS "disputesTotal",
      (SELECT count(*) FROM disputes d JOIN bookings b ON b.id = d.booking_id WHERE b.pro_id = ${proId} AND d.status IN ('open', 'investigating'))::int AS "disputesOpen",
      (SELECT json_build_object('avg', coalesce(round(avg(rating)::numeric, 2), 0)::float8, 'count', count(*),
         '1', count(*) FILTER (WHERE rating = 1), '2', count(*) FILTER (WHERE rating = 2), '3', count(*) FILTER (WHERE rating = 3),
         '4', count(*) FILTER (WHERE rating = 4), '5', count(*) FILTER (WHERE rating = 5))
       FROM reviews WHERE pro_id = ${proId} AND NOT hidden) AS rating`)) as unknown as {
    received: number; answered: number; accepted: number; declined: number; medianResponseMinutes: number | null;
    jobsTotal: number; completed: number; cancelledByPro: number; cancelledByClient: number; withArrival: number; onTime: number;
    disputesTotal: number; disputesOpen: number;
    rating: { avg: number; count: number; "1": number; "2": number; "3": number; "4": number; "5": number };
  }[];
  const r = row;
  const rates = {
    response: ratio(r.answered, r.received),
    acceptance: ratio(r.accepted, r.accepted + r.declined),
    cancellation: ratio(r.cancelledByPro, r.jobsTotal),
    completion: ratio(r.completed, r.completed + r.cancelledByPro),
    punctuality: ratio(r.onTime, r.withArrival),
  };
  // Reliability out of 100: kept promises weigh most, then client ratings, answers to requests and punctuality.
  // A missing measure (no arrival recorded, no review yet) is left out and the others are weighted up.
  let reliability: number | null = null;
  if (r.jobsTotal >= RELIABILITY_MIN_JOBS) {
    const parts: [number | null, number][] = [
      [rates.cancellation == null ? null : 100 - rates.cancellation, 35],
      [r.rating.count ? (r.rating.avg / 5) * 100 : null, 30],
      [rates.response, 20],
      [rates.punctuality, 15],
    ];
    const used = parts.filter((p): p is [number, number] => p[0] != null);
    const weight = used.reduce((n, [, w]) => n + w, 0);
    reliability = weight ? Math.round(used.reduce((n, [v, w]) => n + v * w, 0) / weight) : null;
  }
  return {
    periodMonths: months,
    rating: {
      avg: Number(r.rating.avg), count: Number(r.rating.count),
      distribution: { "1": r.rating["1"], "2": r.rating["2"], "3": r.rating["3"], "4": r.rating["4"], "5": r.rating["5"] },
    },
    requests: {
      received: r.received, answered: r.answered, accepted: r.accepted, declined: r.declined,
      medianResponseMinutes: r.medianResponseMinutes == null ? null : Math.round(r.medianResponseMinutes),
    },
    jobs: {
      total: r.jobsTotal, completed: r.completed, cancelledByPro: r.cancelledByPro, cancelledByClient: r.cancelledByClient,
      withArrival: r.withArrival, onTime: r.onTime,
    },
    disputes: { total: r.disputesTotal, open: r.disputesOpen },
    rates,
    reliability,
  };
}
