import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { eq } from 'drizzle-orm';
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { getDb } from '$lib/server/db';
import { passkeys, passwordResets, recoveryCodes, sessions, users, webauthnChallenges, type User } from '$lib/server/db/schema';
import { assertionOptions, listPasskeys, registrationOptions, removePasskey, useChallenge, userIdForPasskey } from './passkeys';
import { createRecoveryCodes, unusedRecoveryCodes, useRecoveryCode } from './recovery-codes';
import { signedAge, signedTime } from './signed-time';
import { deleteUserById, getOrCreateUserByEmail } from './user-repo';
import { verifyPassword } from './password';
import { actions } from '../../../routes/login/recovery/+page.server';
import { actions as resetActions } from '../../../routes/admin/resets/+page.server';
import { actions as signupActions } from '../../../routes/signup/+page.server';

vi.hoisted(() => (process.env.ADMIN_EMAILS = 'admin@example.com')); // read when the module loads
vi.mock('@simplewebauthn/server', async (original) => ({
  ...(await original<typeof import('@simplewebauthn/server')>()),
  verifyAuthenticationResponse: vi.fn()
}));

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
    expect((await assertionOptions(null)).rpId).toBe('learn.example.com');
    expect((await registrationOptions(user)).rp.id).toBe('learn.example.com');
  });

  it('accepts a challenge once, for the person and the ceremony it was made for', async () => {
    const { challenge } = await registrationOptions(user);
    expect(await useChallenge(challenge, null)).toBe(false);
    expect(await useChallenge(challenge, other.id)).toBe(false);
    expect(await useChallenge(challenge, user.id)).toBe(true);
    expect(await useChallenge(challenge, user.id)).toBe(false);

    const signIn = await assertionOptions(null);
    expect(await useChallenge(signIn.challenge, user.id)).toBe(false);
    expect(await useChallenge(signIn.challenge, null)).toBe(true);
  });

  it('refuses a challenge after five minutes, and clears it away', async () => {
    const { challenge } = await assertionOptions(null);
    const mine = eq(webauthnChallenges.challenge, challenge);
    const [row] = await getDb().select().from(webauthnChallenges).where(mine);
    const left = row.expiresAt.getTime() - Date.now();
    expect(left).toBeGreaterThan(4 * 60_000);
    expect(left).toBeLessThanOrEqual(5 * 60_000);
    await getDb().update(webauthnChallenges).set({ expiresAt: new Date(Date.now() - 1) }).where(mine);
    expect(await useChallenge(challenge, null)).toBe(false);
    await assertionOptions(null);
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

  const verified = (newCounter: number) => ({ verified: true, authenticationInfo: { newCounter } }) as never;
  const answer = (credentialId: string, userHandle?: string) => ({ id: credentialId, response: { userHandle } }) as never;
  const handleOf = (u: User) => Buffer.from(u.id).toString('base64url');

  it('lets only one of two sign-ins at once through on the same counter, and never lowers it', async () => {
    const { id, credentialId } = await store(user.id);
    // both have read the counter before either is verified
    let ready = 0;
    let go = () => {};
    const both = new Promise<void>((resolve) => (go = resolve));
    vi.mocked(verifyAuthenticationResponse).mockImplementation(async () => {
      const mine = ++ready;
      if (ready === 2) go();
      await both;
      return verified(mine);
    });
    const response = answer(credentialId, handleOf(user));
    const results = await Promise.all([userIdForPasskey(response, null), userIdForPasskey(response, null)]);
    expect(results.filter((r) => r === user.id)).toHaveLength(1);
    expect(results.filter((r) => r === null)).toHaveLength(1);
    const [{ counter }] = await getDb().select().from(passkeys).where(eq(passkeys.id, id));
    expect(counter).toBeGreaterThan(0);
  });

  it('refuses a passkey that is removed while it is being verified', async () => {
    const { id, credentialId } = await store(user.id);
    vi.mocked(verifyAuthenticationResponse).mockImplementation(async () => {
      await getDb().delete(passkeys).where(eq(passkeys.id, id));
      return verified(1);
    });
    expect(await userIdForPasskey(answer(credentialId, handleOf(user)), null)).toBeNull();
  });

  it('checks the account the device names, and whose passkey confirms', async () => {
    const { credentialId } = await store(user.id);
    vi.mocked(verifyAuthenticationResponse).mockImplementation(async () => verified(0));
    expect(await userIdForPasskey(answer(credentialId, handleOf(other)), null)).toBeNull();
    expect(await userIdForPasskey(answer(credentialId), null)).toBeNull(); // nobody was named beforehand
    expect(await userIdForPasskey(answer(credentialId, handleOf(user)), null)).toBe(user.id);

    expect(await userIdForPasskey(answer(credentialId, handleOf(user)), other)).toBeNull();
    expect(await userIdForPasskey(answer(credentialId, handleOf(other)), user)).toBeNull();
    expect(await userIdForPasskey(answer(credentialId), user)).toBe(user.id);
  });

  describe('a password set by the admin removes every other way in', () => {
    const fill = async (userId: string) => {
      await store(userId);
      await createRecoveryCodes(userId);
      await getDb().insert(sessions).values({ id: randomUUID(), userId, expiresAt: new Date(Date.now() + 60_000) });
    };
    const left = async (userId: string) => {
      const counts = [];
      for (const table of [passkeys, recoveryCodes, sessions]) counts.push(await getDb().$count(table, eq(table.userId, userId)));
      return counts;
    };
    const passwordHash = async () => (await getDb().select().from(users).where(eq(users.id, user.id)))[0].passwordHash;

    it('on the resets page', async () => {
      await fill(user.id);
      await getDb().delete(passkeys).where(eq(passkeys.userId, other.id));
      await fill(other.id);
      const [row] = await getDb().insert(passwordResets).values({ email: user.email }).returning();
      const form = new FormData();
      form.set('id', row.id);
      const request = new Request('https://learn.example.com/', { method: 'POST', body: form });
      const result = await resetActions.reset({ locals: { user: { email: 'admin@example.com' } }, request } as never);
      expect(await left(user.id)).toEqual([0, 0, 0]);
      expect(await left(other.id)).toEqual([1, 8, 1]);
      expect(await verifyPassword((result as { password: string }).password, await passwordHash())).toBe(true);
      const [after] = await getDb().select().from(passwordResets).where(eq(passwordResets.id, row.id));
      expect(after.handledAt).not.toBeNull();
    });

    it('from the command line', async () => {
      await fill(user.id);
      execFileSync(process.execPath, ['scripts/set-password.mjs', user.email], { input: 'set from the shell' });
      expect(await left(user.id)).toEqual([0, 0, 0]);
      expect(await left(other.id)).toEqual([1, 8, 1]);
      expect(await verifyPassword('set from the shell', await passwordHash())).toBe(true);
    });
  });

  it('takes a sign-up form between two seconds and an hour old, and refuses others alike', async () => {
    const signUp = async (age: number) => {
      const email = `signup-age-${randomUUID()}@example.com`;
      const now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now - age);
      const token = await signedTime('signup');
      clock.mockRestore();
      const form = new FormData();
      for (const [k, v] of Object.entries({ email, password: 'correct horse', subject: '', shown_at: token })) form.set(k, v);
      const request = new Request('https://learn.example.com/', { method: 'POST', body: form });
      const set = vi.fn();
      const attempt = async () => signupActions.default({ request, cookies: { set }, getClientAddress: () => randomUUID() } as never);
      await expect(attempt()).rejects.toMatchObject({ status: 303, location: '/learn' });
      expect(set).toHaveBeenCalledOnce();
      expect(set).toHaveBeenCalledWith('session', expect.stringMatching(/^[\w-]{43}$/), expect.anything());
      const made = await getDb().delete(users).where(eq(users.email, email)).returning();
      return made.length === 1;
    };
    expect(await signUp(1000)).toBe(false);
    expect(await signUp(3000)).toBe(true);
    expect(await signUp(59 * 60_000)).toBe(true);
    expect(await signUp(61 * 60_000)).toBe(false);
  });
});
