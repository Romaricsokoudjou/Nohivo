import { Hono } from "hono";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requireUser } from "../lib/session";
import { audit } from "../lib/audit";
import { applyRefund, bookingEvent, bookingRef, cancelBooking, loadBooking, refundBp, stayState, tell } from "../lib/place";

/**
 * NOHIVO PLACE, the owners' space (/me/place/owner): dashboard, clients and bookings, stays in progress and earnings.
 * Everything is limited to the establishments the signed-in person owns. The owner only withdraws earnings
 * (POST /me/wallet/withdrawals with source "place"): no top-up, no transfer, no payment with them.
 */
export const placeOwnerRoutes = new Hono<AppEnv>();

const uuid = z.string().uuid();

/** Optional establishment filter, always inside the owner's own establishments. */
function ownScope(userId: string, establishment?: string) {
  return establishment ? sql`e.owner_id = ${userId} AND e.id = ${establishment}` : sql`e.owner_id = ${userId}`;
}

placeOwnerRoutes.get("/overview", async (c) => {
  const user = requireUser(c);
  const q = parseQuery(c, z.object({ establishment: uuid.optional() }));
  const db = c.var.db;
  const scope = ownScope(user.id, q.establishment);
  const [establishments, counts, money, occupancy, wallet, arrivals, departures, inStay] = await Promise.all([
    db.execute(sql`SELECT e.id, e.code, e.trade_name AS name, e.status, e.currency_code AS currency, ci.name AS city FROM lodging_establishments e
      JOIN cities ci ON ci.id = e.city_id WHERE e.owner_id = ${user.id} ORDER BY e.created_at`),
    db.execute(sql`SELECT count(*)::int AS bookings, count(DISTINCT b.client_id)::int AS clients,
        count(*) FILTER (WHERE b.status IN ('confirmed', 'checked_in') AND b.checkin_at <= now() AND b.checkout_at > now() AND (b.status = 'checked_in' OR b.checkin_at <= now()))::int AS present,
        count(*) FILTER (WHERE b.status = 'confirmed' AND b.checkin_at > now())::int AS upcoming
      FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id WHERE ${scope}`),
    db.execute(sql`SELECT b.currency_code AS currency, coalesce(sum(b.total_minor - b.refunded_minor), 0)::float8 AS "revenueMinor",
        coalesce(sum(b.commission_minor), 0)::float8 AS "commissionMinor", coalesce(sum(b.owner_minor), 0)::float8 AS "netMinor",
        coalesce(sum(b.owner_minor) FILTER (WHERE b.payout_state = 'held'), 0)::float8 AS "heldMinor"
      FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id WHERE ${scope} GROUP BY b.currency_code`),
    // Rooms sold over rooms open, on the last 30 nights and the next 30.
    db.execute(sql`SELECT p.label,
        coalesce(sum((SELECT count(*) FROM lodging_bookings bk WHERE bk.unit_id = u.id AND bk.status IN ('confirmed', 'checked_in', 'completed')
          AND bk.checkin_date <= d.day::date AND bk.checkout_date > d.day::date)), 0)::float8 AS sold,
        coalesce(sum(u.quantity), 0)::float8 AS open
      FROM (VALUES ('past', current_date - 30, current_date - 1), ('next', current_date, current_date + 29)) AS p(label, a, z)
      CROSS JOIN LATERAL generate_series(p.a, p.z, interval '1 day') AS d(day)
      CROSS JOIN lodging_units u JOIN lodging_establishments e ON e.id = u.establishment_id
      WHERE ${scope} AND u.active GROUP BY p.label`),
    db.execute(sql`SELECT currency_code AS currency, place_minor::float8 AS "availableMinor",
        (SELECT coalesce(sum(w.amount_minor), 0)::float8 FROM withdrawals w WHERE w.wallet_id = wallets.id AND w.source = 'place' AND w.status = 'paid') AS "withdrawnMinor",
        (SELECT coalesce(sum(w.amount_minor), 0)::float8 FROM withdrawals w WHERE w.wallet_id = wallets.id AND w.source = 'place' AND w.status = 'pending') AS "pendingWithdrawalMinor"
      FROM wallets WHERE user_id = ${user.id} AND owner = 'user'`),
    db.execute(sql`SELECT b.id, b.number, b.guest_name AS "guestName", b.unit_name AS "unitName", b.guests, b.status, b.checkin_at AS "checkinAt", e.trade_name AS "establishmentName"
      FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id
      WHERE ${scope} AND b.status = 'confirmed' AND b.checkin_date = (now() AT TIME ZONE 'UTC')::date ORDER BY b.checkin_at`),
    db.execute(sql`SELECT b.id, b.number, b.guest_name AS "guestName", b.unit_name AS "unitName", b.guests, b.status, b.checkout_at AS "checkoutAt", e.trade_name AS "establishmentName"
      FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id
      WHERE ${scope} AND b.status IN ('confirmed', 'checked_in') AND b.checkout_date = (now() AT TIME ZONE 'UTC')::date ORDER BY b.checkout_at`),
    db.execute(sql`SELECT b.id, b.number, b.guest_name AS "guestName", b.unit_name AS "unitName", b.guests, b.status, b.checkin_at AS "checkinAt",
        b.checkout_at AS "checkoutAt", to_char(b.checkout_date, 'YYYY-MM-DD') AS checkout, e.trade_name AS "establishmentName"
      FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id
      WHERE ${scope} AND b.status IN ('confirmed', 'checked_in') AND b.checkin_at <= now() + interval '24 hours' AND b.checkout_at > now() ORDER BY b.checkout_at`),
  ]);
  const occ = Object.fromEntries((occupancy as unknown as { label: string; sold: number; open: number }[]).map((o) => [o.label, o.open ? Number(o.sold) / Number(o.open) : 0]));
  const withState = (rows: unknown) => (rows as { number: string; status: string; checkinAt: string; checkoutAt: string }[])
    .map((r) => ({ ...r, reference: bookingRef(r.number), ...(r.checkinAt && r.checkoutAt ? stayState(r.status, r.checkinAt, r.checkoutAt) : {}) }));
  return c.json({ establishments, counts: counts[0], money, occupancy: { past30: occ.past ?? 0, next30: occ.next ?? 0 }, wallet,
    arrivals: withState(arrivals), departures: withState(departures), inStay: withState(inStay) });
});

placeOwnerRoutes.get("/bookings", async (c) => {
  const user = requireUser(c);
  const q = parseQuery(c, z.object({
    establishment: uuid.optional(),
    view: z.enum(["all", "upcoming", "in_stay", "arrivals", "departures", "finished", "cancelled"]).default("all"),
    q: z.string().trim().max(60).optional(),
  }));
  const where: SQL[] = [ownScope(user.id, q.establishment)];
  if (q.view === "upcoming") where.push(sql`b.status = 'confirmed' AND b.checkin_at > now()`);
  if (q.view === "in_stay") where.push(sql`b.status IN ('confirmed', 'checked_in') AND b.checkin_at <= now() + interval '24 hours' AND b.checkout_at > now()`);
  if (q.view === "arrivals") where.push(sql`b.status = 'confirmed' AND b.checkin_date BETWEEN current_date AND current_date + 1`);
  if (q.view === "departures") where.push(sql`b.status IN ('confirmed', 'checked_in') AND b.checkout_date BETWEEN current_date AND current_date + 1`);
  if (q.view === "finished") where.push(sql`b.status IN ('completed', 'no_show')`);
  if (q.view === "cancelled") where.push(sql`b.status = 'cancelled'`);
  if (q.q) where.push(sql`(b.number::text = ${q.q.replace(/^NP-?/i, "")} OR b.guest_name ILIKE ${"%" + q.q + "%"})`);
  const rows = (await c.var.db.execute(sql`
    SELECT b.id, b.number, b.status, b.payout_state AS "payoutState", b.guest_name AS "guestName", b.guest_phone AS "guestPhone", b.unit_name AS "unitName",
      to_char(b.checkin_date, 'YYYY-MM-DD') AS checkin, to_char(b.checkout_date, 'YYYY-MM-DD') AS checkout, b.nights, b.guests,
      b.total_minor::float8 AS "totalMinor", b.refunded_minor::float8 AS "refundedMinor", b.commission_minor::float8 AS "commissionMinor",
      b.owner_minor::float8 AS "ownerMinor", b.currency_code AS currency, b.checkin_at AS "checkinAt", b.checkout_at AS "checkoutAt",
      e.id AS "establishmentId", e.trade_name AS "establishmentName"
    FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id
    WHERE ${sql.join(where, sql` AND `)}
    ORDER BY ${q.view === "finished" || q.view === "cancelled" ? sql`b.checkout_date DESC` : sql`b.checkin_date ASC`}, b.created_at LIMIT 300`)) as unknown as
    { number: string; status: string; checkinAt: string; checkoutAt: string }[];
  return c.json({ bookings: rows.map((r) => ({ ...r, reference: bookingRef(r.number), ...stayState(r.status, r.checkinAt, r.checkoutAt) })) });
});

async function ownBooking(c: Parameters<typeof requireUser>[0], id: string) {
  const user = requireUser(c);
  if (!uuid.safeParse(id).success) throw new ApiError(404, "place_booking_not_found");
  const b = await loadBooking(c.var.db, id);
  if (b.ownerId !== user.id) throw new ApiError(404, "place_booking_not_found");
  return { user, b };
}

placeOwnerRoutes.get("/bookings/:id", async (c) => {
  const { b } = await ownBooking(c, c.req.param("id"));
  const db = c.var.db;
  const [row] = (await db.execute(sql`SELECT b.id, b.number, b.status, b.payout_state AS "payoutState", b.guest_name AS "guestName", b.guest_phone AS "guestPhone",
      b.note, b.unit_name AS "unitName", to_char(b.checkin_date, 'YYYY-MM-DD') AS checkin, to_char(b.checkout_date, 'YYYY-MM-DD') AS checkout, b.nights, b.guests,
      b.nightly, b.nights_minor::float8 AS "nightsMinor", b.stay_fee_minor::float8 AS "stayFeeMinor", b.total_minor::float8 AS "totalMinor",
      b.refunded_minor::float8 AS "refundedMinor", b.commission_bp AS "commissionBp", b.commission_minor::float8 AS "commissionMinor", b.owner_minor::float8 AS "ownerMinor",
      b.currency_code AS currency, b.cancellation_policy AS "cancellationPolicy", b.checkin_at AS "checkinAt", b.checkout_at AS "checkoutAt", b.release_at AS "releaseAt",
      b.released_at AS "releasedAt", b.checked_in_at AS "checkedInAt", b.checked_out_at AS "checkedOutAt", b.cancelled_at AS "cancelledAt", b.cancelled_by AS "cancelledBy",
      b.cancel_reason AS "cancelReason", b.created_at AS "createdAt", e.trade_name AS "establishmentName", e.id AS "establishmentId"
    FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id WHERE b.id = ${b.id}`)) as unknown as { number: string; status: string; checkinAt: string; checkoutAt: string }[];
  const events = await db.execute(sql`SELECT event, note, created_at AS "createdAt" FROM lodging_booking_events WHERE booking_id = ${b.id} ORDER BY created_at`);
  return c.json({ booking: { ...row, reference: bookingRef(row.number), ...stayState(row.status, row.checkinAt, row.checkoutAt) }, events });
});

/** The guest has arrived. Possible from the day before the arrival date. */
placeOwnerRoutes.post("/bookings/:id/arrived", async (c) => {
  const { user, b } = await ownBooking(c, c.req.param("id"));
  const rows = await c.var.db.execute(sql`UPDATE lodging_bookings SET status = 'checked_in', checked_in_at = now(), updated_at = now()
    WHERE id = ${b.id} AND status = 'confirmed' AND checkin_at <= now() + interval '24 hours' RETURNING id`);
  if (!rows.length) throw new ApiError(409, "place_status_conflict");
  await bookingEvent(c.var.db, b.id, "checked_in", user.id);
  await tell(c.env, c.var.db, b.clientId, "place.stay.welcome", { fr: "Bienvenue chez NOHIVO PLACE !", en: "Welcome to NOHIVO PLACE!" },
    { fr: `${b.establishmentName} a confirmé votre arrivée. Bon séjour.`, en: `${b.establishmentName} confirmed your arrival. Enjoy your stay.` }, `/hebergement/sejours/${b.id}`);
  return c.json({ ok: true });
});

/** The guest has left (early departures included: the remaining nights become free again). */
placeOwnerRoutes.post("/bookings/:id/left", async (c) => {
  const { user, b } = await ownBooking(c, c.req.param("id"));
  const rows = await c.var.db.execute(sql`UPDATE lodging_bookings SET status = 'completed', checked_out_at = now(), updated_at = now()
    WHERE id = ${b.id} AND status IN ('confirmed', 'checked_in') AND checkin_at <= now() RETURNING id`);
  if (!rows.length) throw new ApiError(409, "place_status_conflict");
  await bookingEvent(c.var.db, b.id, "checked_out", user.id);
  return c.json({ ok: true });
});

/**
 * The guest never came. Possible once the check-in time has passed. The guest gets back what the policy gives on a
 * late cancellation; the owner's share is paid 24 hours later, so the guest can still report a problem.
 */
placeOwnerRoutes.post("/bookings/:id/no-show", async (c) => {
  const { user, b } = await ownBooking(c, c.req.param("id"));
  const db = c.var.db;
  const refund = await db.transaction(async (tx) => {
    const cur = await loadBooking(tx, b.id, true);
    if (cur.status !== "confirmed" || cur.hoursBefore > 0) throw new ApiError(409, "place_status_conflict");
    const firstNightBp = cur.totalMinor ? Math.round((cur.firstNightMinor * 10000) / cur.totalMinor) : 0;
    const amount = Math.floor(((cur.totalMinor - cur.refundedMinor) * refundBp(cur.policy, 0, firstNightBp)) / 10000);
    if (amount > 0) await applyRefund(tx, cur, cur.refundedMinor + amount, user.id, "Client non venu");
    await tx.execute(sql`UPDATE lodging_bookings SET status = 'no_show', release_at = greatest(release_at, now() + interval '24 hours'), updated_at = now() WHERE id = ${b.id}`);
    await bookingEvent(tx, b.id, "no_show", user.id);
    return amount;
  });
  await tell(c.env, db, b.clientId, "place.booking.no_show", { fr: `Séjour non honoré ${bookingRef(b.number)}`, en: `Stay not used ${bookingRef(b.number)}` },
    { fr: "L'établissement indique que vous n'êtes pas venu. Si c'est une erreur, signalez-le depuis votre séjour.", en: "The property says you did not come. If this is a mistake, report it from your stay." },
    `/hebergement/sejours/${b.id}`, { email: true });
  return c.json({ ok: true, refundMinor: refund });
});

/** The owner cancels (overbooking, closure...): the guest gets everything back, NOHIVO keeps no commission. */
placeOwnerRoutes.post("/bookings/:id/cancel", async (c) => {
  const { user, b } = await ownBooking(c, c.req.param("id"));
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(500) }));
  const db = c.var.db;
  await cancelBooking(db, b.id, "owner", user.id, reason);
  await audit(c, "place.booking.owner_cancelled", "lodging_booking", b.id, { reason });
  await tell(c.env, db, b.clientId, "place.booking.cancelled", { fr: `Réservation annulée par l'établissement ${bookingRef(b.number)}`, en: `Booking cancelled by the property ${bookingRef(b.number)}` },
    { fr: `${reason} · Vous êtes remboursé en entier sur votre portefeuille NOHIVO.`, en: `${reason} · You are fully refunded to your NOHIVO wallet.` }, `/hebergement/sejours/${b.id}`, { email: true });
  return c.json({ ok: true });
});

/** Earnings: available (withdrawable), waiting, withdrawn, and the history of PLACE movements and withdrawals. */
placeOwnerRoutes.get("/finance", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const [totals, history, withdrawals] = await Promise.all([
    db.execute(sql`SELECT b.currency_code AS currency, count(*)::int AS bookings, coalesce(sum(b.total_minor), 0)::float8 AS "grossMinor",
        coalesce(sum(b.refunded_minor), 0)::float8 AS "refundedMinor", coalesce(sum(b.commission_minor), 0)::float8 AS "commissionMinor",
        coalesce(sum(b.owner_minor), 0)::float8 AS "netMinor", coalesce(sum(b.owner_minor) FILTER (WHERE b.payout_state = 'held'), 0)::float8 AS "heldMinor",
        (SELECT place_minor::float8 FROM wallets w WHERE w.user_id = ${user.id} AND w.currency_code = b.currency_code AND w.owner = 'user') AS "availableMinor",
        (SELECT coalesce(sum(wd.amount_minor), 0)::float8 FROM withdrawals wd WHERE wd.user_id = ${user.id} AND wd.source = 'place' AND wd.status = 'paid' AND wd.currency_code = b.currency_code) AS "withdrawnMinor",
        (SELECT coalesce(sum(wd.amount_minor), 0)::float8 FROM withdrawals wd WHERE wd.user_id = ${user.id} AND wd.source = 'place' AND wd.status = 'pending' AND wd.currency_code = b.currency_code) AS "pendingWithdrawalMinor"
      FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id WHERE e.owner_id = ${user.id} GROUP BY b.currency_code`),
    db.execute(sql`SELECT t.id, t.kind, t.amount_minor::float8 AS "amountMinor", t.balance_after_minor::float8 AS "balanceAfterMinor", w.currency_code AS currency,
        t.note, t.created_at AS "createdAt"
      FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id WHERE w.user_id = ${user.id} AND t.bucket = 'place' ORDER BY t.created_at DESC LIMIT 100`),
    db.execute(sql`SELECT id, amount_minor::float8 AS "amountMinor", fee_minor::float8 AS "feeMinor", net_minor::float8 AS "netMinor", currency_code AS currency,
        method, account_number AS "accountNumber", status, reference, note, created_at AS "createdAt", processed_at AS "processedAt"
      FROM withdrawals WHERE user_id = ${user.id} AND source = 'place' ORDER BY created_at DESC LIMIT 50`),
  ]);
  return c.json({ totals, history, withdrawals });
});
