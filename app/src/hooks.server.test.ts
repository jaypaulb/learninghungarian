import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveUser } from '#lib/server/auth/resolve-user.ts';
import { STATE_CHANGING } from '../e2e/helpers/state-changing';
import { handle } from './hooks.server';

vi.mock('#lib/server/auth/resolve-user.ts', () => ({ resolveUser: vi.fn(async () => null) }));
vi.mock('#lib/server/settings.ts', () => ({ getSetting: async (_user: string, _key: string, fallback: unknown) => fallback })); // the learners here are in no database

const SITE = 'https://magyarul.example.com';
const JSON_TYPE = 'application/json';
const FORM = 'application/x-www-form-urlencoded';
const MULTIPART = 'multipart/form-data; boundary=x';
const resolve = vi.fn(async () => new Response('reached'));

/** The status the hook answers with; 200 means the endpoint was reached. */
async function send(method: string, routeId: string | null, headers: Record<string, string>, pathname = routeId ?? '/x', address = 'test') {
  const url = new URL(pathname, SITE);
  const event = { getClientAddress: () => address, request: new Request(url, { method, headers }), url, route: { id: routeId }, locals: {}, cookies: { get: () => undefined, set: () => {} } };
  try {
    return (await handle({ event, resolve } as unknown as Parameters<typeof handle>[0])).status;
  } catch (e) {
    return (e as { status: number }).status;
  }
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllEnvs());

describe('state-changing requests', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    it(`${method} needs the site's own origin`, async () => {
      const type = { 'content-type': JSON_TYPE };
      for (const origin of ['https://other.example.com', 'http://magyarul.example.com', `${SITE}:8443`, 'null', '']) {
        expect(await send(method, '/api/attempts', { ...type, origin }), origin).toBe(403);
      }
      expect(await send(method, '/api/attempts', type)).toBe(403);
      // a Host or forwarded header that agrees with the foreign origin changes nothing
      const spoofed = { host: 'other.example.com', 'x-forwarded-host': 'other.example.com', 'x-forwarded-proto': 'https' };
      expect(await send(method, '/api/attempts', { ...type, ...spoofed, origin: 'https://other.example.com' })).toBe(403);
      // refused before anything could look up, create or change a user
      expect(resolveUser).not.toHaveBeenCalled();
      expect(resolve).not.toHaveBeenCalled();

      expect(await send(method, '/api/attempts', { ...type, origin: SITE })).toBe(200);
      expect(resolveUser).toHaveBeenCalledOnce();
    });
  }

  it.each([
    ['/api/attempts', JSON_TYPE, 200],
    ['/api/attempts', 'Application/JSON; charset=utf-8', 200],
    ['/api/attempts', undefined, 415],
    ['/api/attempts', 'application/jsonp', 415],
    ['/api/attempts', 'text/plain', 415],
    ['/api/attempts', MULTIPART, 415],
    ['/api/speech', MULTIPART, 200],
    ['/api/speech', undefined, 415],
    ['/api/speech', JSON_TYPE, 415],
    ['/logout', FORM, 200],
    ['/logout', MULTIPART, 200],
    ['/logout', undefined, 415],
    ['/logout', JSON_TYPE, 415],
    ['/login', FORM, 200],
    ['/login', JSON_TYPE, 415],
    // an endpoint outside /api, beside a page with form actions
    ['/exams/[examId=paper]/run/answer', JSON_TYPE, 200],
    ['/exams/[examId=paper]/run/answer', FORM, 415],
    ['/exams/[examId=paper]/run', FORM, 200],
    ['/exams/[examId=paper]/run', JSON_TYPE, 415],
    ['/about', FORM, 403],
    ['/no-such-route', JSON_TYPE, 403],
    [null, FORM, 404]
  ])('%s with content type %s: %i', async (route, type, status) => {
    expect(await send('POST', route, { origin: SITE, ...(type && { 'content-type': type }) })).toBe(status);
    expect(resolve).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
    expect(resolveUser).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  });

  it('goes by the matched route, not by how the address is spelled', async () => {
    expect(await send('POST', '/api/attempts', { origin: SITE, 'content-type': FORM }, '/%61pi/attempts')).toBe(415);
  });
});

it.each(['GET', 'HEAD', 'OPTIONS'])('%s needs neither header', async (method) => {
  expect(await send(method, '/api/progress/merge', {})).toBe(200);
  expect(await send(method, '/learn', { origin: 'https://other.example.com' })).toBe(200);
});

it('/health does not look up a user', async () => {
  expect(await send('GET', '/health', {})).toBe(200);
  expect(resolveUser).not.toHaveBeenCalled();
});

describe('in production', () => {
  const headers = { origin: SITE, 'content-type': JSON_TYPE };

  it('refuses every change while ORIGIN is not set, and names the setting in the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ORIGIN', undefined);
    expect(await send('POST', '/api/attempts', headers)).toBe(403);
    expect(resolveUser).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('ORIGIN is not set'));
    expect(await send('GET', '/learn', {})).toBe(200);
    log.mockRestore();
  });

  it('takes them when it is set', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ORIGIN', SITE);
    expect(await send('POST', '/api/attempts', headers)).toBe(200);
  });
});

describe('the list of what changes something', () => {
  type Module = Record<string, unknown> & { actions?: object };
  /** From the loaded modules, so that it does not matter how a handler is written or exported. */
  const handlers = (modules: Record<string, Module>) =>
    Object.entries(modules)
      .flatMap(([file, module]) => {
        const route = file.replace(/^.*?\/(routes|origin-check)(?=\/)/, '').replace(/\/[^/]+$/, '') || '/';
        const methods = Object.keys(module).filter((name) => ['POST', 'PUT', 'PATCH', 'DELETE', 'fallback'].includes(name));
        const actions = Object.keys(module.actions ?? {});
        return [
          ...methods.map((method) => (method === 'POST' ? route : `${method} ${route}`)),
          ...actions.map((name) => (name === 'default' ? route : `${route}?/${name}`))
        ];
      })
      .sort();

  it('has every action and method that the routes export', () => {
    const routes = import.meta.glob<Module>(['./routes/**/+server.{js,ts}', './routes/**/+page.server.{js,ts}'], { eager: true });
    expect(handlers(routes)).toEqual([...STATE_CHANGING].sort());
  });

  it('would find an endpoint in JavaScript and a re-exported handler', () => {
    const fixtures = import.meta.glob<Module>('../e2e/fixtures/origin-check/**/+server.{js,ts}', { eager: true });
    expect(handlers(fixtures)).toEqual(['/fixture-js', 'PATCH /fixture-re-export']);
  });
});

describe('API limits by route, and by account or address', () => {
  const ordinary = ['attempts', 'can-do', 'dictionary', 'offline', 'passkeys', 'passkeys/confirm', 'placement',
    'progress/merge', 'review', 'words/deck', 'words/exposure', 'words/known', 'words/reveal'];
  const helpers = ['conversation', 'conversation/transcribe', 'feedback', 'read/analyze', 'speak', 'speech', 'tutor', 'tutor/explain', 'writing'];
  for (const name of [...ordinary, ...helpers]) {
    const limit = ordinary.includes(name) ? 120 : 30;
    it(`${name} refuses request ${limit + 1} before dispatch`, async () => {
      vi.stubEnv('AUTH_RATE_LIMIT', '');
      const route = '/api/' + name;
      const method = ['dictionary', 'offline'].includes(name) ? 'GET' : 'POST';
      const headers = { origin: SITE, 'content-type': ['speech', 'conversation/transcribe'].includes(name) ? MULTIPART : JSON_TYPE };
      for (let i = 0; i < limit; i++) expect(await send(method, route, headers, route, name)).toBe(200);
      expect(await send(method, route, headers, '/%61pi/' + name, name)).toBe(429);
      expect(resolve).toHaveBeenCalledTimes(limit);
      expect(await send(method, route, headers, route, name + '-other')).toBe(200);
      vi.stubEnv('AUTH_RATE_LIMIT', 'off');
      expect(await send(method, route, headers, route, name)).toBe(200);
    });
  }

  it('counts a signed-in learner by account: a class on one address is not one learner', async () => {
    vi.stubEnv('AUTH_RATE_LIMIT', '');
    const headers = { origin: SITE, 'content-type': JSON_TYPE };
    const as = (id: string | null) => vi.mocked(resolveUser).mockResolvedValue((id && { id, email: `${id}@example.com` }) as never);
    const answer = (address: string) => send('POST', '/api/attempts', headers, '/api/attempts', address);
    try {
      as('one');
      for (let i = 0; i < 120; i++) expect(await answer('school')).toBe(200);
      expect(await answer('home')).toBe(429); // the same learner from another address
      as('two');
      expect(await answer('school')).toBe(200); // a classmate on the same address
      as(null);
      expect(await answer('school')).toBe(200); // and a visitor there has the address's own count
    } finally {
      as(null);
    }
  });
});

describe('caching', () => {
  const cacheOf = async (user: unknown, headers: Record<string, string>) => {
    vi.mocked(resolveUser).mockResolvedValueOnce(user as never);
    resolve.mockResolvedValueOnce(new Response('x', { headers }));
    const url = new URL('/x', SITE);
    const event = { request: new Request(url), url, route: { id: '/x' }, locals: {}, cookies: { get: () => undefined, set: () => {} } };
    return (await handle({ event, resolve } as unknown as Parameters<typeof handle>[0])).headers.get('cache-control');
  };
  const me = { id: '00000000-0000-4000-8000-000000000000', email: 'a@example.com' };

  it('lets nothing keep a page of a signed-in learner, even if the route allows it', async () => {
    const html = { 'content-type': 'text/html; charset=utf-8' };
    expect(await cacheOf(me, html)).toBe('private, no-store');
    expect(await cacheOf(me, { ...html, 'cache-control': 'max-age=5' })).toBe('private, no-store');
    expect(await cacheOf(me, { 'content-type': 'image/svg+xml' })).toBe('private, no-store');
    expect(await cacheOf(null, html)).toBeNull();
  });
});

describe('compression', () => {
  const PAGE = '<p>Szia!</p>'.repeat(200);
  type Options = { method?: string; accept?: string; range?: string; status?: number; extra?: Record<string, string>; body?: BodyInit | null };
  async function get(type: string, { method, accept, range, status = 200, extra = {}, body = PAGE }: Options = {}) {
    const url = new URL('/learn', SITE);
    const request = new Request(url, { method, headers: { ...(accept !== undefined && { 'accept-encoding': accept }), ...(range && { range }) } });
    const event = { request, url, route: { id: '/learn' }, locals: {}, cookies: { get: () => undefined } };
    const headers = { 'content-type': type, 'content-length': String(PAGE.length), etag: '"x"', ...extra };
    if (!headers['content-length']) delete (headers as Partial<typeof headers>)['content-length'];
    resolve.mockResolvedValueOnce(new Response(body, { status, headers }));
    return handle({ event, resolve } as unknown as Parameters<typeof handle>[0]);
  }

  it('sends pages and data gzipped, under a tag of their own', async () => {
    for (const type of ['text/html', 'application/json; charset=utf-8', 'application/xml']) {
      const res = await get(type, { accept: 'gzip, deflate, br' });
      expect(res.headers.get('content-encoding'), type).toBe('gzip');
      expect(res.headers.get('vary')).toBe(type === 'text/html' ? 'Cookie, Accept-Encoding' : 'Accept-Encoding');
      expect(res.headers.get('etag')).toBe('"x-gzip"');
      const sent = Buffer.from(await res.arrayBuffer());
      expect(res.headers.get('content-length')).toBe(String(sent.length));
      expect(sent.length).toBeLessThan(PAGE.length / 10);
      expect(gunzipSync(sent).toString()).toBe(PAGE);
    }
  });

  it.each([
    ['gzip', true],
    ['GZIP;q=0.5', true],
    ['br;q=1.0, gzip; q=0.8, *;q=0.1', true],
    ['*', true],
    ['gzip;q=0', false],
    ['gzip;q=0.000, *;q=1', false],
    ['br, *;q=0', false],
    ['identity, gzip;q=0.5', false],
    ['gzip;q=nonsense', false],
    ['br', false],
    ['', false],
    [undefined, false]
  ])('Accept-Encoding "%s": gzip %s', async (accept, gzipped) => {
    const res = await get('text/html', { accept });
    expect(res.headers.get('content-encoding')).toBe(gzipped ? 'gzip' : null);
    expect(res.headers.get('etag')).toBe(gzipped ? '"x-gzip"' : '"x"');
    expect(res.headers.get('vary')).toBe('Cookie, Accept-Encoding');
    if (!gzipped) expect(await res.text()).toBe(PAGE);
  });

  it('never compresses a part, or a full answer to a request for one', async () => {
    const part = { status: 206, extra: { 'content-range': 'bytes 0-11/2400', 'content-length': '12' }, body: PAGE.slice(0, 12) };
    for (const options of [{ ...part, range: 'bytes=0-11' }, part, { range: 'bytes=0-11' }]) {
      const res = await get('application/json', { accept: 'gzip', ...options });
      expect(res.headers.get('content-encoding')).toBeNull();
      expect(res.headers.get('etag')).toBe('"x"');
      expect(Number(res.headers.get('content-length'))).toBe((await res.text()).length);
    }
  });

  it('leaves alone what is not text, is encoded already or has no body', async () => {
    const accept = 'gzip';
    expect((await get('audio/mpeg', { accept })).headers.get('content-encoding')).toBeNull();
    expect((await get('text/html', { accept, extra: { 'content-encoding': 'br' } })).headers.get('content-encoding')).toBe('br');
    expect((await get('text/html', { accept, body: null })).headers.get('content-encoding')).toBeNull();
  });

  it('compresses up to 4 MiB, and sends anything larger as it is', async () => {
    const limit = 4 * 1024 * 1024;
    for (const [size, encoding] of [[limit, 'gzip'], [limit + 1, null]] as const) {
      const res = await get('application/json', { accept: 'gzip', body: 'x'.repeat(size), extra: { 'content-length': String(size) } });
      expect(res.headers.get('content-encoding')).toBe(encoding);
      expect(res.headers.get('etag')).toBe(encoding ? '"x-gzip"' : '"x"');
      if (!encoding) expect((await res.arrayBuffer()).byteLength).toBe(size);
    }
  });

  it('does not compress for HEAD', async () => {
    const res = await get('text/html', { method: 'HEAD', accept: 'gzip' });
    expect(res.headers.get('content-encoding')).toBeNull();
    expect(res.headers.get('content-length')).toBe(String(PAGE.length));
  });

  it('passes a response whose body was read already through untouched', async () => {
    const headers = { 'content-type': 'text/html', 'content-length': String(PAGE.length) };
    const read = new Response(PAGE, { headers });
    await read.text();
    const locked = new Response(PAGE, { headers });
    locked.body!.getReader();
    for (const response of [read, locked]) {
      const request = new Request(SITE, { headers: { 'accept-encoding': 'gzip' } });
      const event = { request, url: new URL(SITE), route: { id: '/' }, locals: {}, cookies: { get: () => undefined } };
      resolve.mockResolvedValueOnce(response);
      expect(await handle({ event, resolve } as unknown as Parameters<typeof handle>[0])).toBe(response);
      expect(Object.fromEntries(response.headers)).toEqual(headers);
    }
  });

  it('passes a page that comes in parts on, part by part', async () => {
    const parts = new ReadableStream({ pull: (page) => page.enqueue(new TextEncoder().encode('<p>first part')) }); // never ends
    const res = await get('text/html', { accept: 'gzip', body: parts, extra: { 'content-length': '' } });
    expect(res.headers.get('content-encoding')).toBeNull();
    const reader = res.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('<p>first part');
    await reader.cancel();
  });
});
