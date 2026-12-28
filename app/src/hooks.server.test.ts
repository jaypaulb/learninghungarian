import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveUser } from '$lib/server/auth/resolve-user';
import { handle } from './hooks.server';

vi.mock('$lib/server/auth/resolve-user', () => ({ resolveUser: vi.fn(async () => null) }));

const SITE = 'https://magyarul.example.com';
const JSON_TYPE = 'application/json';
const FORM = 'application/x-www-form-urlencoded';
const MULTIPART = 'multipart/form-data; boundary=x';
const resolve = vi.fn(async () => new Response('reached'));

/** The status the hook answers with; 200 means the endpoint was reached. */
async function send(method: string, routeId: string | null, headers: Record<string, string>, pathname = routeId ?? '/x') {
  const url = new URL(pathname, SITE);
  const event = { request: new Request(url, { method, headers }), url, route: { id: routeId }, locals: {} };
  try {
    return (await handle({ event, resolve } as unknown as Parameters<typeof handle>[0])).status;
  } catch (e) {
    return (e as { status: number }).status;
  }
}

beforeEach(() => vi.clearAllMocks());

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
    ['/exams/[examId]/run/answer', JSON_TYPE, 200],
    ['/exams/[examId]/run/answer', FORM, 415],
    ['/exams/[examId]/run', FORM, 200],
    ['/exams/[examId]/run', JSON_TYPE, 415],
    [null, undefined, 415]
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
