import { eq } from 'drizzle-orm';
import { english } from '#lib/i18n.ts';
import { getDb } from '#lib/server/db/index.ts';
import { users, type User } from '#lib/server/db/schema.ts';
import { hashPassword, PASSWORD_MAX, PASSWORD_MIN } from './password';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const cleanEmail = (v: FormDataEntryValue | null) => String(v ?? '').trim().toLowerCase();

export function emailError(email: string): string | null {
  return email.length <= 254 && EMAIL.test(email) ? null : /* i18n */ 'Enter a valid email address.';
}
export function passwordError(pw: string, t = english): string | null {
  if (pw.length < PASSWORD_MIN) return t('Use at least {n} characters.', { n: PASSWORD_MIN });
  if (pw.length > PASSWORD_MAX) return t('Use at most {n} characters.', { n: PASSWORD_MAX });
  return null;
}

export async function findByEmail(email: string): Promise<User | undefined> {
  return (await getDb().select().from(users).where(eq(users.email, email)))[0];
}

/** Creates a user, or returns null if the email is taken (unique constraint, race-safe). */
export async function createUser(email: string, password: string): Promise<User | null> {
  const passwordHash = await hashPassword(password);
  const rows = await getDb()
    .insert(users)
    .values({ email, passwordHash })
    .onConflictDoNothing({ target: users.email })
    .returning();
  return rows[0] ?? null;
}
