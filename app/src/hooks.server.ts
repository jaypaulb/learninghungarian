import { error, type Handle, type RequestEvent } from '@sveltejs/kit';
import { resolveUser } from '$lib/server/auth/resolve-user';

const MULTIPART = 'multipart/form-data';
const FORM = ['application/x-www-form-urlencoded', MULTIPART];

/** The route id of every `+server.ts`. They take JSON, except those below; a page's actions take a form. */
const ENDPOINTS = new Set(
  Object.keys(import.meta.glob('./routes/**/+server.ts')).map((file) => file.slice('./routes'.length, -'/+server.ts'.length))
);
const NOT_JSON: Record<string, string[]> = { '/logout': FORM, '/api/speech': [MULTIPART] };

/**
 * The one cross-site check, for every request that can change something. SvelteKit's own looks at
 * form content types only, and `sameSite: lax` lets another site under the same parent domain send
 * the session cookie. `url.origin` is the ORIGIN setting in the built app, as in SvelteKit's check.
 */
function refuseCrossSite({ request, url, route }: RequestEvent): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
  if (request.headers.get('origin') !== url.origin) throw error(403, 'Cross-site request refused');

  // By route id: the address can be spelled in more than one way (/%61pi/attempts).
  const id = route.id ?? '';
  const types = NOT_JSON[id] ?? (ENDPOINTS.has(id) ? ['application/json'] : FORM);
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!type || !types.includes(type)) throw error(415, `Content-Type must be ${types.join(' or ')}`);
}

export const handle: Handle = async ({ event, resolve }) => {
  // Before the user lookup, which can create an account in test mode: a refused request changes nothing.
  refuseCrossSite(event);
  // /health must stay dependency-free (no user lookup, no DB write).
  if (event.url.pathname !== '/health') {
    event.locals.user = await resolveUser(event);
  } else {
    event.locals.user = null;
  }
  return resolve(event);
};
