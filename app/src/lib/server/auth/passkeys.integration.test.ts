import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { passkeys, recoveryCodes, users, webauthnChallenges, type User } from '$lib/server/db/schema';
import { listPasskeys, registrationOptions, removePasskey, signInOptions, useChallenge } from './passkeys';
import { createRecoveryCodes, unusedRecoveryCodes, useRecoveryCode } from './recovery-codes';
import { signedAge, signedTime } from './signed-time';
import { deleteUserById, getOrCreateUserByEmail } from './user-repo';
import { actions } from '../../../routes/login/recovery/+page.server';

// The ceremonies themselves need an authenticator: see e2e/passkeys.spec.ts.
describe.skipIf(!process.env.DATABASE_URL)('passkeys and recovery codes', () => {
  let user: User;
  let other: User;
  beforeAll(async () => {
    vi.stubEnv('ORIGIN', 'https://learn.example.com:8443');
    user = await getOrCreateUserByEmail(`passkey-${randomUUID()}@example.com`);
    other = await getOrCreateUserByEmail(`passkey-other-${randomUUID()}@example.com`);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await deleteUserById(user.id);
    await deleteUserById(other.id);
  });

  const store = async (userId: string) =>
    (
      await getDb()
        .insert(passkeys)
        .values({ userId, name: 'Test', credentialId: randomUUID(), publicKey: new Uint8Array([1, 2, 255]), counter: 0, transports: ['internal'] })
        .returning()
    )[0];

  it('takes the relying party from ORIGIN', async () => {
    expect((await signInOptions()).rpId).toBe('learn.example.com');
    expect((await registrationOptions(user)).rp.id).toBe('learn.example.com');
  });

  it('accepts a challenge once, for the person and the ceremony it was made for', async () => {
    const { challenge } = await registrationOptions(user);
    expect(await useChallenge(challenge, null)).toBe(false);
    expect(await useChallenge(challenge, other.id)).toBe(false);
    expect(await useChallenge(challenge, user.id)).toBe(true);
    expect(await useChallenge(challenge, user.id)).toBe(false);

    const signIn = await signInOptions();
    expect(await useChallenge(signIn.challenge, user.id)).toBe(false);
    expect(await useChallenge(signIn.challenge, null)).toBe(true);
  });

  it('refuses a challenge after five minutes, and clears it away', async () => {
    const { challenge } = await signInOptions();
    const mine = eq(webauthnChallenges.challenge, challenge);
    const [row] = await getDb().select().from(webauthnChallenges).where(mine);
    const left = row.expiresAt.getTime() - Date.now();
    expect(left).toBeGreaterThan(4 * 60_000);
    expect(left).toBeLessThanOrEqual(5 * 60_000);
    await getDb().update(webauthnChallenges).set({ expiresAt: new Date(Date.now() - 1) }).where(mine);
    expect(await useChallenge(challenge, null)).toBe(false);
    await signInOptions();
    expect(await getDb().select().from(webauthnChallenges).where(mine)).toEqual([]);
  });

  it('keeps the last passkey of an account without a password, also when two are removed at once', async () => {
    const [a, b] = [await store(user.id), await store(user.id)];
    expect(a.publicKey).toEqual(new Uint8Array([1, 2, 255]));
    const removed = await Promise.all([removePasskey(user.id, a.id), removePasskey(user.id, b.id)]);
    expect(removed.sort()).toEqual([false, true]);
    const [last] = await listPasskeys(user.id);

    await removePasskey(other.id, last.id); // someone else's
    expect(await listPasskeys(user.id)).toHaveLength(1);

    await getDb().update(users).set({ passwordHash: 'x' }).where(eq(users.id, user.id));
    expect(await removePasskey(user.id, last.id)).toBe(true);
    expect(await listPasskeys(user.id)).toEqual([]);
  });

  it('makes eight codes, stores only hashes, and takes each once', async () => {
    const codes = await createRecoveryCodes(user.id);
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) expect(code).toMatch(/^[2-9A-HJKMNP-Z]{5}-[2-9A-HJKMNP-Z]{5}$/);
    const rows = await getDb().select().from(recoveryCodes).where(eq(recoveryCodes.userId, user.id));
    expect(rows.every((r) => r.codeHash.startsWith('scrypt$'))).toBe(true);

    expect(await useRecoveryCode(other.id, codes[0])).toBe(false);
    expect(await useRecoveryCode(undefined, codes[0])).toBe(false);
    expect(await useRecoveryCode(user.id, '')).toBe(false);
    const twice = await Promise.all([useRecoveryCode(user.id, codes[0]), useRecoveryCode(user.id, codes[0])]);
    expect(twice.sort()).toEqual([false, true]);
    expect(await useRecoveryCode(user.id, ` ${codes[7].toLowerCase().replace('-', ' ')} `)).toBe(true);
    expect(await unusedRecoveryCodes(user.id)).toBe(6);
  });

  it('drops the old codes when new ones are made', async () => {
    const [old] = await createRecoveryCodes(user.id);
    await Promise.all([createRecoveryCodes(user.id), createRecoveryCodes(user.id)]);
    expect(await useRecoveryCode(user.id, old)).toBe(false);
    expect(await unusedRecoveryCodes(user.id)).toBe(8);
  });

  it('stops after eight tries for one email, from any address', async () => {
    vi.stubEnv('AUTH_RATE_LIMIT', '');
    const [code] = await createRecoveryCodes(user.id);
    const attempt = (value: string, address: string) => {
      const form = new FormData();
      form.set('email', user.email);
      form.set('code', value);
      const request = new Request('https://learn.example.com/', { method: 'POST', body: form });
      return actions.default({ request, cookies: {}, getClientAddress: () => address } as never);
    };
    for (let i = 0; i < 8; i++) expect(await attempt('WRONG-WRONG', `10.0.0.${i}`)).toMatchObject({ status: 400 });
    expect(await attempt(code, '10.0.0.99')).toMatchObject({ status: 429 });
    expect(await unusedRecoveryCodes(user.id)).toBe(8);
  });

  it('signs the time for one purpose only', async () => {
    const token = await signedTime('signup');
    expect(await signedAge('signup', token)).toBeLessThan(2000);
    expect(await signedAge('other', token)).toBeNull();
    expect(await signedAge('signup', `1${token.slice(1).replace(/^\d/, '0')}`)).toBeNull();
    for (const bad of [undefined, '', '1', '1.', '.x', `${Date.now()}.x`]) expect(await signedAge('signup', bad)).toBeNull();
  });
});
