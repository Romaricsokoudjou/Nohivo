import { sql } from "drizzle-orm";
import type { Database } from "../db/client";

/**
 * Partnership of NOHIVO users (Romaric, 2026-12-16): 90 days from the first order, +30 days per paid order.
 * The days themselves are counted in the database (nohivo_partner_days, migration 0056). This job, run every
 * 10 minutes, sends the two notices that depend on time only, once per end date:
 * - a reminder 7 days before the end;
 * - a notice when it has ended: commissions stop until a new order brings the partnership back.
 */
export async function sendPartnerNotices(db: Database) {
  const reminded = await db.execute(sql`
    WITH due AS (
      UPDATE users SET partner_reminded_for = partner_until
      WHERE partner_until > now() AND partner_until <= now() + interval '7 days'
        AND partner_reminded_for IS DISTINCT FROM partner_until AND status = 'active' AND NOT nohivo_partner_exempt(id)
      RETURNING id, language, partner_until
    )
    INSERT INTO notifications (user_id, type, title, body, link)
    SELECT id, 'partner.reminder',
      CASE WHEN language = 'en' THEN 'Your partnership ends in 7 days' ELSE 'Votre partenariat se termine dans 7 jours' END,
      CASE WHEN language = 'en'
        THEN 'It runs until ' || to_char(partner_until, 'DD/MM/YYYY') || '. A ride, a purchase or an order adds 30 days.'
        ELSE 'Il court jusqu''au ' || to_char(partner_until, 'DD/MM/YYYY') || '. Une course, un achat ou une commande ajoute 30 jours.' END,
      '/compte'
    FROM due RETURNING id`);
  const ended = await db.execute(sql`
    WITH due AS (
      UPDATE users SET partner_ended_for = partner_until
      WHERE partner_until <= now() AND partner_ended_for IS DISTINCT FROM partner_until AND status = 'active' AND NOT nohivo_partner_exempt(id)
      RETURNING id, language
    )
    INSERT INTO notifications (user_id, type, title, body, link)
    SELECT id, 'partner.ended',
      CASE WHEN language = 'en' THEN 'Your partnership is on hold' ELSE 'Votre partenariat est en pause' END,
      CASE WHEN language = 'en'
        THEN 'You keep your team, but your 3.5 % are paused. Your next ride, purchase or order brings it back.'
        ELSE 'Vous gardez votre équipe, mais vos 3,5 % sont en pause. Votre prochaine course, achat ou commande le relance.' END,
      '/compte'
    FROM due RETURNING id`);
  return { reminded: reminded.length, ended: ended.length };
}
