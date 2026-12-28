import { randomUUID } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { ACCOUNT_COOKIE } from '$lib/account-marker';
import { accountMarker, syncAccountMarker } from './account-marker';
import { COOKIE, createSession, decoySession, destroySession, endSessionCookie } from './session';
import { deleteUserById, getOrCreateUserByEmail } from './user-repo';

function jar(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const set = vi.fn((name: string, value: string, _options: unknown) => void values.set(name, value));
  const cookies = { get: (name: string) => values.get(name), set, delete: vi.fn((name: string) => void values.delete(name)) };
  return { values, set, cookies: cookies as unknown as Cookies & typeof cookies };
}

describe.skipIf(!process.env.DATABASE_URL)('account marker', () => {
  it('is the same for one account, differs between accounts, and gives nothing away', async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    expect(await accountMarker(a)).toBe(await accountMarker(a));
    expect(await accountMarker(a)).not.toBe(await accountMarker(b));
    expect(await accountMarker(a)).toMatch(/^[\w-]{43}$/);
    expect(await accountMarker(a)).not.toContain(a);
  });

  it('survives a restart', async () => {
    const id = randomUUID();
    const before = await accountMarker(id);
    vi.resetModules();
    expect(await (await import('./account-marker')).accountMarker(id)).toBe(before);
  });

  it('comes and goes with the session cookie, and is readable by scripts', async () => {
    const { id } = await getOrCreateUserByEmail(`marker-${randomUUID()}@example.com`);
    for (const end of [destroySession, endSessionCookie]) {
      const { values, set, cookies } = jar();
      expect(await createSession(id, cookies, () => true)).toBe(true);
      expect(values.get(ACCOUNT_COOKIE)).toBe(await accountMarker(id));
      expect(values.get(ACCOUNT_COOKIE)).not.toBe(values.get(COOKIE));
      expect(set.mock.calls.find(([name]) => name === ACCOUNT_COOKIE)![2]).toMatchObject({ httpOnly: false, path: '/', sameSite: 'lax' });
      expect(set.mock.calls.find(([name]) => name === COOKIE)![2]).toMatchObject({ httpOnly: true });
      await end(cookies);
      expect(values.has(COOKIE)).toBe(false);
      expect(values.has(ACCOUNT_COOKIE)).toBe(false);
    }
    await deleteUserById(id);
  });

  it('does not tell a refused sign-up from a real one, and is not set for a refused sign-in', async () => {
    const decoy = jar();
    decoySession(decoy.cookies);
    expect([...decoy.values.keys()]).toEqual([COOKIE, ACCOUNT_COOKIE]);
    expect(decoy.values.get(ACCOUNT_COOKIE)).toMatch(/^[\w-]{43}$/);

    const refused = jar();
    expect(await createSession(randomUUID(), refused.cookies, () => true)).toBe(false);
    expect(refused.values.size).toBe(0);
  });

  it('is put right on a request, and written only when it is wrong', async () => {
    const id = randomUUID();
    const marker = await accountMarker(id);

    const missing = jar();
    expect(await syncAccountMarker(missing.cookies, id)).toBe(marker);
    expect(missing.values.get(ACCOUNT_COOKIE)).toBe(marker);

    const right = jar({ [ACCOUNT_COOKIE]: marker });
    await syncAccountMarker(right.cookies, id);
    expect(right.set).not.toHaveBeenCalled();

    const ended = jar({ [ACCOUNT_COOKIE]: marker });
    expect(await syncAccountMarker(ended.cookies, undefined)).toBeNull();
    expect(ended.values.has(ACCOUNT_COOKIE)).toBe(false);

    const visitor = jar();
    await syncAccountMarker(visitor.cookies, undefined);
    expect(visitor.cookies.delete).not.toHaveBeenCalled();
  });
});
