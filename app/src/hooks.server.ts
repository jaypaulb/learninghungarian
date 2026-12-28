import type { Handle } from '@sveltejs/kit';
import { resolveUser } from '$lib/server/auth/resolve-user';
import { syncAccountMarker } from '$lib/server/auth/account-marker';

export const handle: Handle = async ({ event, resolve }) => {
  // /health must stay dependency-free (no user lookup, no DB write).
  if (event.url.pathname !== '/health') {
    event.locals.user = await resolveUser(event);
    event.locals.accountMarker = await syncAccountMarker(event.cookies, event.locals.user?.id);
  } else {
    event.locals.user = null;
    event.locals.accountMarker = null;
  }
  return resolve(event);
};
