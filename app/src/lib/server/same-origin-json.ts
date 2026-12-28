import { error } from '@sveltejs/kit';

/**
 * For an endpoint that takes JSON and trusts the session cookie. SvelteKit's cross-site check looks
 * at form content types only, and `sameSite: lax` lets another site under the same parent domain
 * send the cookie.
 */
export function requireSameOriginJson(request: Request, url: URL): void {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw error(415, 'Content-Type must be application/json');
  }
  if (request.headers.get('origin') !== url.origin) throw error(403, 'Cross-site request refused');
}
