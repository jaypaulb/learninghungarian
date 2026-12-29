import { describe, it, expect, beforeAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { getSetting, setSetting } from './settings';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';

describe.skipIf(!process.env.DATABASE_URL)('settings', () => {
  let userId: string;
  beforeAll(async () => {
    userId = (await getOrCreateUserByEmail(`settings-${randomUUID()}@example.com`)).id;
  });

  it('gives the fallback until a value is set', async () => {
    expect(await getSetting(userId, 'reviewCap', 30)).toBe(30);
    await setSetting(userId, 'reviewCap', 12);
    expect(await getSetting(userId, 'reviewCap', 30)).toBe(12);
    expect(await getSetting(userId, 'toString', 'none')).toBe('none');
  });

  it('keeps a falsy value, and replaces an old one', async () => {
    await setSetting(userId, 'reviewCap', 0);
    expect(await getSetting(userId, 'reviewCap', 30)).toBe(0);
  });

  it('does not lose a key when several are set at the same moment', async () => {
    const keys = ['a', 'b', 'c', 'd', 'e'];
    await Promise.all(keys.map((key) => setSetting(userId, key, { key })));
    for (const key of keys) expect(await getSetting(userId, key, null)).toEqual({ key });
    expect(await getSetting(userId, 'reviewCap', 30)).toBe(0);
  });
});
