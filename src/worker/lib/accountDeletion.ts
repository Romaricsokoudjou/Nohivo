import { eq, sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { schema } from "../db/client";

/**
 * Empties an account of its personal data (name, e-mail, phone, WhatsApp, photo, password) and disables it,
 * closes its sessions and removes its public profile. Payments, rides and reviews stay, without a name.
 * The person can sign up again later with the same e-mail.
 */
export async function eraseAccount(db: Database, userId: string, deletedBy: string) {
  const unusable = `deleted:${crypto.randomUUID()}`;
  await db.transaction(async (tx) => {
    await tx
      .update(schema.users)
      .set({
        status: "disabled",
        firstName: "Compte",
        lastName: "supprimé",
        email: null,
        phone: null,
        whatsapp: null,
        avatarKey: null,
        passwordHash: unusable,
        adminRoleId: null,
        blueBadgeAt: null,
        blueBadgeBy: null,
        meritCrownAt: null,
        meritCrownBy: null,
        deletedAt: new Date(),
        deletedBy,
        updatedAt: new Date(),
      })
      .where(eq(schema.users.id, userId));
    await tx.delete(schema.sessions).where(eq(schema.sessions.userId, userId));
    await tx.delete(schema.passkeys).where(eq(schema.passkeys.userId, userId));
    await tx.execute(sql`UPDATE pro_profiles SET published = false, public_phone = NULL, banner_key = NULL WHERE user_id = ${userId}`);
    await tx.execute(sql`UPDATE couriers SET available = false WHERE user_id = ${userId}`);
  });
}
