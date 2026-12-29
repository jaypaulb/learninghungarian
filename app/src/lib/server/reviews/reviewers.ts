import { asc, eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';

export const listReviewers = async () =>
  (await getDb().select({ email: users.email }).from(users).where(eq(users.role, 'reviewer')).orderBy(asc(users.email))).map(
    (u) => u.email
  );

/** False if no account has this address: the role is given to accounts, not to addresses. */
export async function setRole(email: string, role: 'learner' | 'reviewer'): Promise<boolean> {
  const changed = await getDb()
    .update(users)
    .set({ role })
    .where(eq(users.email, email.trim().toLowerCase()))
    .returning({ id: users.id });
  return changed.length > 0;
}
