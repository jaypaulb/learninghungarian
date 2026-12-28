import { createHmac, randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { ACCOUNT_COOKIE } from '$lib/account-marker';
import { getDb } from '$lib/server/db';
import { appMeta } from '$lib/server/db/schema';

const KEY = 'account_marker_secret';
let known: string | undefined; // it never changes, and every signed-in request needs it

/** Made on first use and kept in the database, so that a restart does not make open pages look stale. */
async function secret(): Promise<string> {
  if (known) return known;
  const db = getDb();
  await db.insert(appMeta).values({ key: KEY, value: randomBytes(32).toString('base64url') }).onConflictDoNothing();
  return (known = (await db.select().from(appMeta).where(eq(appMeta.key, KEY)))[0].value);
}

/** The same for every session of an account, so signing out and in again does not make its pages stale. */
export async function accountMarker(userId: string): Promise<string> {
  return createHmac('sha256', await secret()).update(`account:${userId}`).digest('base64url');
}

/** Null when nobody is signed in. */
export function setAccountMarker(cookies: Cookies, marker: string | null): void {
  if (!marker) return cookies.delete(ACCOUNT_COOKIE, { path: '/' });
  cookies.set(ACCOUNT_COOKIE, marker, {
    path: '/',
    httpOnly: false, // read by AccountCheck.svelte
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 30 * 86400
  });
}

/**
 * On every request, for what changes who is signed in without a sign-in or sign-out in this browser:
 * a session that expired or was ended by the admin, and the header that signs tests in. Writes only
 * when the cookie is wrong, so a slow answer cannot put back the marker from before a sign-in.
 */
export async function syncAccountMarker(cookies: Cookies, userId: string | undefined): Promise<string | null> {
  const marker = userId ? await accountMarker(userId) : null;
  if ((cookies.get(ACCOUNT_COOKIE) || null) !== marker) setAccountMarker(cookies, marker);
  return marker;
}
