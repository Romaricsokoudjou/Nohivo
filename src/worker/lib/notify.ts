import { sql } from "drizzle-orm";
import type { Database } from "../db/client";

type Text = { fr: string; en: string };

/**
 * Creates an in-app notification in the recipient's language.
 * Other channels (e-mail, WhatsApp, push) can be plugged here later. NOHIVO sends no SMS.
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
           CASE WHEN u.language = 'en' THEN ${title.en} ELSE ${title.fr} END,
           CASE WHEN u.language = 'en' THEN ${body?.en ?? null}::text ELSE ${body?.fr ?? null}::text END,
           ${link}
    FROM users u WHERE u.id = ${userId}`);
}
