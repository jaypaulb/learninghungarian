import { getDb } from '#lib/server/db/index.ts';
import { users, type User } from '#lib/server/db/schema.ts';
import { USER_DATA } from '#lib/server/db/user-data.ts';
import { eq } from 'drizzle-orm';

/**
 * Fetch-or-provision a user by email (the identity the forward-auth gate
 * asserts). Concurrent-safe via ON CONFLICT DO NOTHING + re-select.
 */
export async function getOrCreateUserByEmail(email: string): Promise<User> {
  const db = getDb();
  const inserted = await db
    .insert(users)
    .values({ email })
    .onConflictDoNothing({ target: users.email })
    .returning();
  if (inserted.length > 0) return inserted[0];
  const existing = await db.select().from(users).where(eq(users.email, email));
  if (existing.length === 0) throw new Error(`user upsert failed for ${email}`);
  return existing[0];
}

/** Deletes the account and everything in USER_DATA: by foreign key, or here for rows matched by email address. */
export async function deleteUserById(id: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    // Locked first, so that nothing of the user's can be written between the emptying and the delete.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, id)).for('update');
    for (const entry of USER_DATA) {
      if ('erase' in entry && entry.erase && entry.by) {
        await tx.update(entry.table).set(Object.fromEntries(entry.erase.map((column) => [column, null]))).where(eq(entry.by, id));
      }
    }
    const [user] = await tx.delete(users).where(eq(users.id, id)).returning({ email: users.email });
    if (!user) return;
    for (const entry of USER_DATA) {
      if ('byEmail' in entry && entry.byEmail) await tx.delete(entry.table).where(eq(entry.byEmail, user.email));
    }
  });
}
