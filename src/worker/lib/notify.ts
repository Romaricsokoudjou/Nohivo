import { sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { text, type Text } from "./lang";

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
  const b = (lang: string) => (body ? text(lang, body) : null);
  await db.execute(sql`
    INSERT INTO notifications (user_id, type, title, body, link)
    SELECT u.id, ${type},
           CASE u.language WHEN 'fr' THEN ${text("fr", title)} WHEN 'es' THEN ${text("es", title)} WHEN 'de' THEN ${text("de", title)}
             WHEN 'pt' THEN ${text("pt", title)} WHEN 'ar' THEN ${text("ar", title)} ELSE ${text("en", title)} END,
           CASE u.language WHEN 'fr' THEN ${b("fr")}::text WHEN 'es' THEN ${b("es")}::text WHEN 'de' THEN ${b("de")}::text
             WHEN 'pt' THEN ${b("pt")}::text WHEN 'ar' THEN ${b("ar")}::text ELSE ${b("en")}::text END,
           ${link}
    FROM users u WHERE u.id = ${userId}`);
}
