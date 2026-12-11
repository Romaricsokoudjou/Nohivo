import { sql } from "drizzle-orm";
import type { Database } from "../db/client";

type Text = { fr: string; en: string };

/**
 * Creates an in-app notification in the recipient's language.
 * Other channels (e-mail, SMS, WhatsApp, push) can be plugged here later.
 */
export async function notify(
  db: Database,
  userId: string,
  type: string,
  title: Text,
  body: Text | null,
  link: string | null,
) {
  await db.execute(sql`
    INSERT INTO notifications (user_id, type, title, body, link)
    SELECT u.id, ${type},
           CASE WHEN u.language = 'fr' THEN ${title.fr} ELSE ${title.en} END,
           CASE WHEN u.language = 'fr' THEN ${body?.fr ?? null}::text ELSE ${body?.en ?? null}::text END,
           ${link}
    FROM users u WHERE u.id = ${userId}`);
}
