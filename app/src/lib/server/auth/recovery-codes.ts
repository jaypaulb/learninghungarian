import { randomInt } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { and, count, eq, isNull } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { recoveryCodes } from '#lib/server/db/schema.ts';
import { hashPassword, verifyPassword } from './password';
import { withLiveSession } from './session';

const COUNT = 8;
const LENGTH = 10;
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0 O 1 I L

const clean = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, LENGTH + 1);

/** Replaces the user's codes. The only time they exist in clear text. Null if the session has ended. */
export async function createRecoveryCodes(userId: string, cookies: Cookies): Promise<string[] | null> {
  const codes = Array.from({ length: COUNT }, () =>
    Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
  );
  const rows = await Promise.all(codes.map(async (code) => ({ userId, codeHash: await hashPassword(code) })));
  return withLiveSession(userId, cookies, async (tx) => {
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
    await tx.insert(recoveryCodes).values(rows);
    return codes.map((code) => `${code.slice(0, LENGTH / 2)}-${code.slice(LENGTH / 2)}`);
  });
}

export async function unusedRecoveryCodes(userId: string): Promise<number> {
  const [row] = await getDb()
    .select({ n: count() })
    .from(recoveryCodes)
    .where(and(eq(recoveryCodes.userId, userId), isNull(recoveryCodes.usedAt)));
  return row.n;
}

/** True once for each code. Takes as long for an unknown user, so timing does not reveal which emails exist. */
export async function useRecoveryCode(userId: string | undefined, input: string): Promise<boolean> {
  const db = getDb();
  const rows = userId ? await db.select().from(recoveryCodes).where(eq(recoveryCodes.userId, userId)) : [];
  const code = clean(input);
  const matches = await Promise.all(
    Array.from({ length: COUNT }, (_, i) => verifyPassword(code, rows[i]?.codeHash ?? null))
  );
  const match = rows[matches.indexOf(true)];
  if (!match) return false;
  const used = await db
    .update(recoveryCodes)
    .set({ usedAt: new Date() })
    .where(and(eq(recoveryCodes.id, match.id), isNull(recoveryCodes.usedAt)))
    .returning();
  return used.length > 0;
}
