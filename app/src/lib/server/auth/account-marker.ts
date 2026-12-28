import { error, type Cookies } from '@sveltejs/kit';
import { ACCOUNT_COOKIE, ACCOUNT_HEADER, CHANGES_ACCOUNT, NOBODY } from '$lib/account-marker';
import { sign } from './signed-time';

/** The same for every session of an account, so signing out and in again does not make its pages stale. */
export const accountMarker = (userId: string): Promise<string> => sign('account', userId);

/** Null when nobody is signed in. `expires` is the session's; without one, when the browser closes. */
export function setAccountMarker(cookies: Cookies, marker: string | null, expires?: Date): void {
  if (!marker) return cookies.delete(ACCOUNT_COOKIE, { path: '/' });
  cookies.set(ACCOUNT_COOKIE, marker, {
    path: '/',
    httpOnly: false, // read by AccountCheck.svelte
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    expires
  });
}

/**
 * Refuses a request that can change something if its page was made for another account than the one
 * signed in now. The page says which in a header, or in a field of a form the browser sends itself.
 * One that says nothing goes through: a page without scripts must keep working.
 */
export async function refuseOtherAccount(request: Request, routeId: string | null, marker: string | null): Promise<void> {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method) || CHANGES_ACCOUNT.includes(routeId ?? '')) return;
  let page: unknown = request.headers.get(ACCOUNT_HEADER);
  if (page === null && !request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    // cloned, because the action reads the body too; one that is not a form is for the action to refuse
    page = (await request.clone().formData().catch(() => null))?.get(ACCOUNT_COOKIE) ?? null;
  }
  if (page !== null && page !== (marker ?? NOBODY)) {
    throw error(409, {
      code: 'wrong_account',
      message: 'This was not saved: the page was opened for another account than the one signed in now. Open it again.'
    });
  }
}
