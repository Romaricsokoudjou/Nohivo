import { sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { notify } from "./notify";
import { move, walletId, type Executor } from "./wallet";

/**
 * Restaurant orders paid with the wallet: NOHIVO keeps the amount of the dishes until the order reaches the client,
 * then pays the restaurant (no commission for now). A refused or cancelled order is refunded at once.
 * The delivery is a NOHIVO DELIVERY run of its own, with its own payment.
 */

interface HeldOrder { id: string; number: number; clientId: string; proUserId: string; subtotalMinor: number; deliveryMinor: number; currency: string }

async function lockHeld(tx: Executor, orderId: string, next: "released" | "refunded") {
  const rows = await tx.execute(sql`UPDATE food_orders o SET payment_state = ${next}, updated_at = now()
    FROM pro_profiles pp
    WHERE o.id = ${orderId} AND pp.id = o.pro_id AND o.payment_method = 'wallet' AND o.payment_state = 'held'
    RETURNING o.id, o.number::int AS number, o.client_id AS "clientId", pp.user_id AS "proUserId", o.subtotal_minor::float8 AS "subtotalMinor",
              o.delivery_minor::float8 AS "deliveryMinor", o.currency_code AS currency, o.delivery_held AS "deliveryHeld"`);
  return rows[0] as unknown as (HeldOrder & { deliveryHeld: boolean }) | undefined;
}

/** Pays the dishes to the restaurant. A delivery part still held here (no run was paid) goes back to the client. */
export async function releaseFoodPayment(tx: Executor, orderId: string, actorId: string | null) {
  const o = await lockHeld(tx, orderId, "released");
  if (!o) return null;
  const pro = await walletId(tx, o.proUserId, o.currency);
  await move(tx, pro, Number(o.subtotalMinor), "food_earning", { actorId, counterpartyId: o.clientId, note: `Commande n° ${o.number}` });
  if (Number(o.deliveryMinor) > 0 && o.deliveryHeld) {
    const client = await walletId(tx, o.clientId, o.currency);
    await move(tx, client, Number(o.deliveryMinor), "food_refund", { actorId, note: `Commande n° ${o.number} : livraison` });
  }
  return o;
}

/** Gives back to the client what NOHIVO still holds for the order. */
export async function refundFoodPayment(tx: Executor, orderId: string, actorId: string | null, reason: string) {
  const o = await lockHeld(tx, orderId, "refunded");
  if (!o) return null;
  const amount = Number(o.subtotalMinor) + (o.deliveryHeld ? Number(o.deliveryMinor) : 0);
  const client = await walletId(tx, o.clientId, o.currency);
  await move(tx, client, amount, "food_refund", { actorId, note: `Commande n° ${o.number} : ${reason}` });
  return o;
}

/** Keeps a restaurant order in step with the NOHIVO DELIVERY run that carries it. */
export async function onDeliveryRide(db: Database, rideId: string, event: "released" | "started" | "completed" | "cancelled") {
  const rows = await db.execute(sql`SELECT o.id, o.number::int AS number, o.client_id AS "clientId", pp.user_id AS "proUserId", o.status
    FROM food_orders o JOIN pro_profiles pp ON pp.id = o.pro_id WHERE o.ride_id = ${rideId}`);
  const o = rows[0] as { id: string; number: number; clientId: string; proUserId: string; status: string } | undefined;
  if (!o) return;
  if (event === "started" && o.status === "ready") {
    await db.execute(sql`UPDATE food_orders SET status = 'picked_up', updated_at = now() WHERE id = ${o.id}`);
  } else if (event === "completed" && (o.status === "ready" || o.status === "picked_up")) {
    const done = await db.transaction(async (tx) => {
      const r = await tx.execute(sql`UPDATE food_orders SET status = 'completed', completed_at = now(), updated_at = now()
        WHERE id = ${o.id} AND status IN ('ready', 'picked_up') RETURNING id`);
      if (!r.length) return false;
      await releaseFoodPayment(tx, o.id, null);
      return true;
    });
    if (done) {
      await notify(db, o.proUserId, "food.delivered", { fr: `Commande n° ${o.number} livrée`, en: `Order no. ${o.number} delivered` }, null, "/pro/restaurant");
    }
  } else if (event === "cancelled" && (o.status === "ready" || o.status === "picked_up")) {
    // The run was cancelled: the order waits at the restaurant, which can call a rider again.
    await db.execute(sql`UPDATE food_orders SET status = 'ready', ride_id = NULL, updated_at = now() WHERE id = ${o.id}`);
    await notify(db, o.proUserId, "food.delivery_cancelled", { fr: `Commande n° ${o.number} : livraison annulée`, en: `Order no. ${o.number}: delivery cancelled` },
      { fr: "Vous pouvez appeler un autre livreur.", en: "You can call another rider." }, "/pro/restaurant");
  }
}
