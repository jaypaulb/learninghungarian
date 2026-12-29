import { randomUUID } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { getOrCreateUserByEmail } from '$lib/server/auth/user-repo';
import { POST } from '../../routes/language/+server';
import { chosenLanguage, syncShownLanguage } from './i18n';

vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_FEATURES: 'languages' } }));

describe.skipIf(!process.env.DATABASE_URL)('POST /language', () => {
  let user: { id: string };
  beforeAll(async () => void (user = await getOrCreateUserByEmail(`language-${randomUUID()}@example.com`)));

  async function choose(lang: string, who: { id: string } | null, back = '/learn?x=1') {
    const jar = new Map<string, string>();
    const cookies = { get: (name: string) => jar.get(name), set: (name: string, value: string) => void jar.set(name, value), delete: (name: string) => void jar.delete(name) } as unknown as Cookies;
    const url = new URL('https://magyarul.example.com/language');
    const request = new Request(url, { method: 'POST', body: new URLSearchParams({ lang, back }) });
    const outcome = await Promise.resolve(POST({ request, url, locals: { user: who }, cookies } as unknown as Parameters<typeof POST>[0])).catch((e) => e);
    return { outcome, cookies };
  }
  const empty = { get: () => undefined } as unknown as Cookies;

  it('keeps the choice of a visitor in the browser, and goes back to the page', async () => {
    const { outcome, cookies } = await choose('de', null);
    expect(outcome).toMatchObject({ status: 303, location: '/learn?x=1' });
    expect(await chosenLanguage(undefined, cookies)).toBe('de');
  });

  it('keeps that of a learner in the account too, where it comes before the browser’s', async () => {
    const visitor = await choose('de', null);
    expect(await chosenLanguage(user.id, visitor.cookies)).toBe('de'); // never chose
    await choose('de', user);
    expect(await chosenLanguage(user.id, empty)).toBe('de');
    await choose('en', user);
    expect(await chosenLanguage(user.id, visitor.cookies)).toBe('en');
  });

  it('tells scripts and the service worker which language is shown, and English by its absence', async () => {
    const { cookies } = await choose('de', null);
    expect(cookies.get('lh_lang')).toBe('de');
    syncShownLanguage(cookies, 'en');
    expect(cookies.get('lh_lang')).toBeUndefined();
  });

  it('refuses a language there is none of, and never leads to another site', async () => {
    const wrong = await choose('../en', user);
    expect(wrong.outcome.status).toBe(400);
    expect(wrong.cookies.get('lang')).toBeUndefined();
    for (const back of ['https://other.example.com/x', '//other.example.com/x', 'javascript:alert(1)', 'https://magyarul.example.com//other.example.com/x', '/.//other.example.com', '/a/..//other.example.com', '/\\other.example.com']) {
      expect((await choose('de', null, back)).outcome.location, back).toBe('/');
    }
  });
});
