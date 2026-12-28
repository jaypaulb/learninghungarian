import type { Cookies } from '@sveltejs/kit';
import { ACCOUNT_COOKIE } from '$lib/account-marker';
import { sign } from './signed-time';

/** The same for every session of an account, so signing out and in again does not make its pages stale. */
export const accountMarker = (userId: string): Promise<string> => sign('account', userId);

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
