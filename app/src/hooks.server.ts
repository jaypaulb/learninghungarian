import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { error, json, type RequestEvent } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { record, tooMany } from '#lib/server/auth/rate-limit.ts';
import { resolveUser } from '#lib/server/auth/resolve-user.ts';
import { refuseOtherAccount } from '#lib/server/auth/account-marker.ts';
import { syncAccountMarker } from '#lib/server/auth/session.ts';
import { chosenLanguage, syncShownLanguage } from '#lib/server/i18n.ts';
import { sweepRecordings } from '#lib/server/speech/audio.ts';
import { linkCourseWords } from '#lib/server/words/link.ts';

const MULTIPART = 'multipart/form-data';
const FORM = ['application/x-www-form-urlencoded', MULTIPART];

const routeIds = (files: Record<string, unknown>) =>
  new Set(Object.keys(files).map((file) => file.slice('./routes'.length, file.lastIndexOf('/')) || '/'));
/** Endpoints take JSON, except those in NOT_JSON. */
const ENDPOINTS = routeIds(import.meta.glob('./routes/**/+server.{js,ts}'));
const NOT_JSON: Record<string, string[]> = {
  '/logout': FORM,
  '/language': FORM,
  '/api/speech': [MULTIPART],
  '/api/pronounce': [MULTIPART],
  '/api/conversation/transcribe': [MULTIPART],
  '/exams/[examId=paper]/run/transcribe': [MULTIPART]
};
/** The only files that can hold form actions. */
const PAGES_WITH_SERVER = routeIds(import.meta.glob('./routes/**/+page.server.{js,ts}'));

function contentTypes(id: string): string[] | undefined {
  if (ENDPOINTS.has(id)) return NOT_JSON[id] ?? ['application/json'];
  if (PAGES_WITH_SERVER.has(id)) return FORM;
}

/**
 * The one cross-site check, for every request that can change something. SvelteKit's own looks at
 * form content types only, and `sameSite: lax` lets another site under the same parent domain send
 * the session cookie. `url.origin` is the ORIGIN setting in the built app, as in SvelteKit's check.
 */
function refuseCrossSite({ request, url, route }: RequestEvent): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
  // Without the setting, `url.origin` is made from the Host header, which the sender chooses.
  if (process.env.NODE_ENV === 'production' && !process.env.ORIGIN) {
    console.error(`${request.method} refused: ORIGIN is not set. Set it to the public address of the site.`);
    throw error(403, 'This site is not set up to take requests');
  }
  if (request.headers.get('origin') !== url.origin) throw error(403, 'Cross-site request refused');

  // By route id: the address can be spelled in more than one way (/%61pi/attempts).
  if (route.id === null) throw error(404, 'Not found');
  const types = contentTypes(route.id);
  if (!types) {
    console.error(`${request.method} refused: route ${route.id} has no +server or +page.server file that hooks.server.ts knows`);
    throw error(403, 'This address takes no such request');
  }
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!type || !types.includes(type)) throw error(415, `Content-Type must be ${types.join(' or ')}`);
}

const HELPERS = new Set([
  '/api/conversation', '/api/conversation/transcribe', '/api/feedback', '/api/pronounce', '/api/read/analyze',
  '/api/speak', '/api/speech', '/api/tutor', '/api/tutor/explain', '/api/writing'
]);

function apiLimited({ route: { id }, getClientAddress, locals }: RequestEvent): boolean {
  // Word look-ups also count actual NLP calls. Passkey sign-in counts failures with password sign-in.
  if (!id?.startsWith('/api/') || id === '/api/word' || id === '/api/passkeys/sign-in' || process.env.AUTH_RATE_LIMIT === 'off') return false;
  // A signed-in learner has a count of their own: a class, or a whole mobile network, shares one address.
  const key = `api:${id}:${locals.user ? `user:${locals.user.id}` : getClientAddress()}`;
  if (tooMany(key, HELPERS.has(id) ? 30 : 120, 60_000)) return true;
  record(key);
  return false;
}

const PUBLIC_PAGES = new Set([
  '/data', '/data/anki',
  '/learn', '/learn/[lessonId]', '/read', '/read/[storyId]',
  '/dictionary', '/dictionary/[lemma]', '/grammar', '/grammar/[slug]'
]);

function cachePolicy({ locals, request, route }: RequestEvent, { headers, status }: Response): void {
  if (locals.user || locals.lang !== 'en' || headers.has('set-cookie')) {
    headers.set('cache-control', 'private, no-store');
  } else if (status === 200 && ['GET', 'HEAD'].includes(request.method) && PUBLIC_PAGES.has(route.id ?? '')
    && /^text\/html\b/.test(headers.get('content-type') ?? '') && !headers.has('cache-control')) {
    headers.set('cache-control', 'public, max-age=300, s-maxage=3600');
    headers.append('vary', 'Cookie');
  }
}

/** Accept-Encoding, with its quality values: `gzip;q=0` is a refusal, and `*` stands for what is not named. */
function takesGzip(header: string | null): boolean {
  const quality = new Map(
    (header ?? '').toLowerCase().split(',').map((part) => {
      const [name, ...parameters] = part.split(';').map((s) => s.trim());
      return [name, Number(parameters.find((p) => p.startsWith('q='))?.slice(2) ?? 1)];
    })
  );
  const gzip = quality.get('gzip') ?? quality.get('*') ?? 0;
  return gzip > 0 && gzip >= (quality.get('identity') ?? 0);
}

/** Larger answers go out as they are: compressing holds the whole answer in memory a second time. */
const MAX_COMPRESSED = 4 * 1024 * 1024;

/**
 * Pages and data go out compressed: neither the Node adapter (which only has its static files ready
 * compressed) nor the production proxy does it. Audio is left alone, and so is any answer to a range
 * request, whose byte positions would no longer be true. An answer without a length may come in parts (a
 * page with streamed data does) and also goes out as it is: compressing it would hold the parts back.
 */
async function compress(request: Request, response: Response): Promise<Response> {
  const { headers } = response;
  if (response.bodyUsed || response.body?.locked) return response; // read already: there is nothing to compress
  if (!/^(text\/html|application\/(json|xml))\b/.test(headers.get('content-type') ?? '')) return response;
  headers.append('vary', 'Accept-Encoding');
  const partial = request.headers.has('range') || response.status === 206 || headers.has('content-range');
  const inParts = !headers.has('content-length');
  const tooLarge = Number(headers.get('content-length')) > MAX_COMPRESSED;
  if (request.method === 'HEAD' || !response.body || partial || inParts || tooLarge || headers.has('content-encoding') || !takesGzip(request.headers.get('accept-encoding'))) return response;
  const body = await promisify(gzip)(await response.arrayBuffer());
  headers.set('content-encoding', 'gzip');
  headers.set('content-length', String(body.length));
  // Other bytes, so another tag. Not a weak one: SvelteKit takes the W/ off before it compares, and would never answer 304.
  const etag = headers.get('etag');
  if (etag) headers.set('etag', etag.replace(/"$/, '-gzip"'));
  return new Response(body, response);
}

// The content is imported before the app starts (docker-entrypoint.sh). Not awaited: pages do not wait.
export const init: ServerInit = () => {
  linkCourseWords().catch((err) => console.error('linking course words to the dictionary failed:', err));
  sweepRecordings().catch((err) => console.error('removing old recordings failed:', err.code ?? err.name));
};

export const handle: Handle = async ({ event, resolve }) => {
  // Before the user lookup, which can create an account in test mode: a refused request changes nothing.
  refuseCrossSite(event);
  // /health must stay dependency-free (no user lookup, no DB write).
  if (event.url.pathname !== '/health') {
    event.locals.user = await resolveUser(event);
    event.locals.accountMarker = await syncAccountMarker(event.cookies, event.locals.user?.id);
    event.locals.lang = await chosenLanguage(event.locals.user?.id, event.cookies);
    syncShownLanguage(event.cookies, event.locals.lang);
    await refuseOtherAccount(event.request, event.route.id, event.locals.accountMarker);
  } else {
    event.locals.user = null;
    event.locals.accountMarker = null;
    event.locals.lang = 'en';
  }
  if (apiLimited(event)) {
    return json({ message: 'Too many requests. Try again in a minute.' }, {
      status: 429, headers: { 'Retry-After': '60', 'Cache-Control': 'private, no-store' }
    });
  }
  const { lang } = event.locals;
  const response = await resolve(event, lang === 'en' ? {} : { transformPageChunk: ({ html }) => html.replace('<html lang="en"', `<html lang="${lang}"`) });
  cachePolicy(event, response);
  return compress(event.request, response);
};
