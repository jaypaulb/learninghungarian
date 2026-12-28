import { createHash, randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { eq, and, gt } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { sessions, users, type User } from '$lib/server/db/schema';
import { SIGNED_OUT_COOKIE } from '$lib/guest-progress';
import { accountMarker, setAccountMarker } from './account-marker';

export const COOKIE = 'session';
const DAYS = 30;
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export async function createSession(userId: string, cookies: Cookies): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + DAYS * 864e5);
  await getDb().insert(sessions).values({ id: hashToken(token), userId, expiresAt });
  cookies.set(COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    expires: expiresAt
  });
  setAccountMarker(cookies, await accountMarker(userId));
}

export async function userForSession(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const rows = await getDb()
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, new Date())));
  return rows[0]?.user ?? null;
}

export async function destroySession(cookies: Cookies): Promise<void> {
  const token = cookies.get(COOKIE);
  if (token) await getDb().delete(sessions).where(eq(sessions.id, hashToken(token)));
  endSessionCookie(cookies);
}

/**
 * Drops the session cookie and leaves a note that the browser must clear its visitor progress. A
 * note rather than a script on the page that signs out, which may not have loaded.
 */
export function endSessionCookie(cookies: Cookies): void {
  cookies.delete(COOKIE, { path: '/' });
  setAccountMarker(cookies, null);
  cookies.set(SIGNED_OUT_COOKIE, '1', {
    path: '/',
    httpOnly: false, // the page reads it and removes it
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 30 * 86400
  });
}
