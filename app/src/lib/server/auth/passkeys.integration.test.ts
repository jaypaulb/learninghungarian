import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { eq, sql } from 'drizzle-orm';
import type { Cookies } from '@sveltejs/kit';
import { verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import { getDb } from '#lib/server/db/index.ts';
import { passkeys, passwordResets, recoveryCodes, sessions, users, webauthnChallenges, type User } from '#lib/server/db/schema.ts';
import { assertionOptions, listPasskeys, registrationOptions, removePasskey, useChallenge, userIdForPasskey } from './passkeys';
import { createRecoveryCodes, unusedRecoveryCodes, useRecoveryCode } from './recovery-codes';
import { signedAge, signedTime } from './signed-time';
import { deleteUserById, getOrCreateUserByEmail } from './user-repo';
import { hashPassword, verifyPassword } from './password';
import { createSession, grantProof } from './session';
import { actions } from '../../../routes/login/recovery/+page.server';
import { actions as loginActions } from '../../../routes/login/+page.server';
import { actions as accountActions } from '../../../routes/account/+page.server';
import { actions as newPasswordActions } from '../../../routes/account/password/+page.server';
import { PUT as addPasskeyRoute } from '../../../routes/api/passkeys/+server';
import { PUT as passkeySignInRoute } from '../../../routes/api/passkeys/sign-in/+server';
import { actions as resetActions } from '../../../routes/admin/resets/+page.server';
import { actions as signupActions } from '../../../routes/signup/+page.server';

vi.hoisted(() => (process.env.ADMIN_EMAILS = 'admin@example.com')); // read when the module loads
// Real hashing at a small cost: these tests make and check some 300 hashes, and are about who may come in
// when, not about how strong a hash is (password.test.ts).
const hashing = vi.hoisted(() => ({ cheap: true }));
vi.mock('node:crypto', async (original) => {
  const real = await original<typeof import('node:crypto')>();
  const scrypt = (password: string, salt: Buffer, length: number, done: (e: Error | null, key: Buffer) => void) =>
    real.scrypt(password, salt, length, hashing.cheap ? { N: 16 } : {}, done);
  return { ...real, scrypt };
});
vi.mock('@simplewebauthn/server', async (original) => ({
  ...(await original<typeof import('@simplewebauthn/server')>()),
  verifyAuthenticationResponse: vi.fn(),
  verifyRegistrationResponse: vi.fn()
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

  /** A browser's cookies, signed in as `u` if given. */
  const browser = async (u?: User) => {
    const jar = new Map<string, string>();
    const cookies = {
      get: (name: string) => jar.get(name),
      set: (name: string, value: string) => void jar.set(name, value),
      delete: (name: string) => void jar.delete(name)
    } as unknown as Cookies;
    if (u) await createSession(u.id, cookies, () => true);
    return cookies;
  };
  const newCodes = async (u: User) => (await createRecoveryCodes(u.id, await browser(u)))!;
  const post = (fields: Record<string, string>) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    return new Request('https://learn.example.com/', { method: 'POST', body: form });
  };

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
    const codes = await newCodes(user);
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
    const [old] = await newCodes(user);
    await Promise.all([newCodes(user), newCodes(user)]);
    expect(await useRecoveryCode(user.id, old)).toBe(false);
    expect(await unusedRecoveryCodes(user.id)).toBe(8);
  });

  it('stops after eight tries for one email, from any address', async () => {
    vi.stubEnv('AUTH_RATE_LIMIT', '');
    const [code] = await newCodes(user);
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
    const fill = async (u: User) => {
      await store(u.id);
      await newCodes(u);
      await registrationOptions(u); // a challenge
    };
    const left = async (userId: string) => {
      const counts = [];
      for (const table of [passkeys, recoveryCodes, webauthnChallenges, sessions]) counts.push(await getDb().$count(table, eq(table.userId, userId)));
      return counts;
    };
    const passwordHash = async () => (await getDb().select().from(users).where(eq(users.id, user.id)))[0].passwordHash;

    it('on the resets page', async () => {
      await fill(user);
      for (const table of [passkeys, webauthnChallenges, sessions]) await getDb().delete(table).where(eq(table.userId, other.id));
      await fill(other);
      const [row] = await getDb().insert(passwordResets).values({ email: user.email }).returning();
      const form = new FormData();
      form.set('id', row.id);
      const request = new Request('https://learn.example.com/', { method: 'POST', body: form });
      const result = await resetActions.reset({ locals: { user: { email: 'admin@example.com' } }, request } as never);
      expect(await left(user.id)).toEqual([0, 0, 0, 0]);
      expect(await left(other.id)).toEqual([1, 8, 1, 1]);
      expect(await verifyPassword((result as { password: string }).password, await passwordHash())).toBe(true);
      const [after] = await getDb().select().from(passwordResets).where(eq(passwordResets.id, row.id));
      expect(after.handledAt).not.toBeNull();
    });

    it('from the command line', async () => {
      await fill(user);
      execFileSync(process.execPath, ['scripts/set-password.mjs', user.email], { input: 'set from the shell' });
      expect(await left(user.id)).toEqual([0, 0, 0, 0]);
      expect(await left(other.id)).toEqual([1, 8, 1, 1]);
      hashing.cheap = false; // the script made this hash
      expect(await verifyPassword('set from the shell', await passwordHash()).finally(() => (hashing.cheap = true))).toBe(true);
    });
  });

  describe('a reset at the same moment', () => {
    const OLD = 'the old password';

    /** Waits until `n` transactions queue for the lock on the user's row. */
    const queued = async (n: number) =>
      expect
        .poll(async () => {
          const { rows } = await getDb().execute<{ n: number }>(sql`
            SELECT count(*)::int AS n FROM pg_locks l JOIN users u
              ON l.page = (u.ctid::text::point)[0]::int AND l.tuple = (u.ctid::text::point)[1]::int
            WHERE l.locktype = 'tuple' AND l.relation = 'users'::regclass AND u.id = ${user.id}`);
          return rows[0].n;
        }, { timeout: 4000 })
        .toBe(n);

    /** Runs `request` so that it is authorised before the admin's reset, but writes after it. Returns its outcome. */
    async function overtaken(request: () => unknown): Promise<unknown> {
      const [row] = await getDb().insert(passwordResets).values({ email: user.email }).returning();
      let reset: Promise<unknown> | undefined;
      let outcome: Promise<unknown> | undefined;
      await getDb().transaction(async (tx) => {
        await tx.select().from(users).where(eq(users.id, user.id)).for('update');
        reset = Promise.resolve(resetActions.reset({ locals: { user: { email: 'admin@example.com' } }, request: post({ id: row.id }) } as never));
        await queued(1);
        outcome = (async () => request())().catch((e: unknown) => e);
        await queued(2);
      });
      const { password } = (await reset) as { password: string };
      const result = await outcome;
      const [now] = await getDb().select().from(users).where(eq(users.id, user.id));
      expect(await verifyPassword(password, now.passwordHash)).toBe(true);
      for (const table of [passkeys, recoveryCodes, sessions]) expect(await getDb().$count(table, eq(table.userId, user.id))).toBe(0);
      return result;
    }

    beforeEach(async () => {
      vi.stubEnv('AUTH_RATE_LIMIT', 'off');
      for (const table of [passkeys, recoveryCodes, sessions]) await getDb().delete(table).where(eq(table.userId, user.id));
      [user] = await getDb().update(users).set({ passwordHash: await hashPassword(OLD) }).where(eq(users.id, user.id)).returning();
    });
    const event = { getClientAddress: () => '10.1.1.1' };

    it('beats a new password chosen after a recovery code', async () => {
      const cookies = await browser(user);
      await grantProof('new_password', cookies);
      const request = post({ password: 'chosen by the intruder' });
      const result = await overtaken(() => newPasswordActions.default({ locals: { user }, cookies, request } as never));
      expect(result).toMatchObject({ status: 303, location: '/login' });
    });

    it('beats a passkey being added', async () => {
      const cookies = await browser(user);
      await grantProof('confirmed', cookies);
      vi.mocked(verifyRegistrationResponse).mockResolvedValue({
        verified: true,
        registrationInfo: { credential: { id: randomUUID(), publicKey: new Uint8Array([1]), counter: 0 } }
      } as never);
      const request = new Request('https://learn.example.com/', { method: 'PUT', body: JSON.stringify({ name: 'x', response: {} }) });
      const result = await overtaken(() => addPasskeyRoute({ locals: { user }, cookies, request } as never));
      expect(result).toMatchObject({ status: 400 });
    });

    it('beats recovery codes being made', async () => {
      const cookies = await browser(user);
      await grantProof('confirmed', cookies);
      const result = await overtaken(() => accountActions.recoveryCodes({ locals: { user }, cookies } as never));
      expect(result).toMatchObject({ status: 303, location: '/login' });
    });

    it('beats a sign-in with the old password', async () => {
      const cookies = await browser();
      const request = post({ email: user.email, password: OLD });
      const result = await overtaken(() => loginActions.default({ ...event, cookies, request } as never));
      expect(result).toMatchObject({ status: 400 });
      expect(cookies.get('session')).toBeUndefined();
    });

    it('beats a sign-in with a passkey', async () => {
      const { credentialId } = await store(user.id);
      vi.mocked(verifyAuthenticationResponse).mockImplementation(async () => verified(1));
      const cookies = await browser();
      const body = JSON.stringify({ response: answer(credentialId, handleOf(user)) });
      const request = new Request('https://learn.example.com/', { method: 'PUT', body });
      const result = await overtaken(() => passkeySignInRoute({ ...event, cookies, request } as never));
      expect(result).toMatchObject({ status: 400 });
      expect(cookies.get('session')).toBeUndefined();
    });

    it('beats a sign-in with a recovery code', async () => {
      const [code] = await newCodes(user);
      const cookies = await browser();
      const result = await overtaken(() => actions.default({ ...event, cookies, request: post({ email: user.email, code }) } as never));
      expect(result).toMatchObject({ status: 400 });
      expect(cookies.get('session')).toBeUndefined();
    });
  });

  it('counts a burst of wrong passwords to confirm, for the account and for the address', async () => {
    vi.stubEnv('AUTH_RATE_LIMIT', '');
    const passwordHash = await hashPassword('right');
    const cookies = await browser(user);
    const confirm = async (id: string, address: string, password: string) => {
      const locals = { user: { ...user, id, passwordHash } };
      const result = await accountActions.confirm({ locals, cookies, request: post({ password }), getClientAddress: () => address } as never);
      return (result as { status: number } | undefined)?.status ?? 200;
    };
    const burst = async (who: () => [id: string, address: string]) => {
      const statuses = await Promise.all(Array.from({ length: 20 }, () => confirm(...who(), 'wrong')));
      return statuses.filter((s) => s === 400).length;
    };
    const [id, address] = [randomUUID(), randomUUID()];
    // right ones do not use up the limit
    for (let i = 0; i < 10; i++) expect(await confirm(id, address, 'right')).toBe(200);
    expect(await burst(() => [id, randomUUID()])).toBe(8);
    expect(await confirm(id, randomUUID(), 'right')).toBe(429);
    expect(await burst(() => [randomUUID(), address])).toBe(8);
    expect(await confirm(randomUUID(), address, 'right')).toBe(429);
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
      const attempt = async () => signupActions.default({ request, cookies: { set }, locals: { lang: 'en' }, getClientAddress: () => randomUUID() } as never);
      const result = await attempt().catch((e) => e);
      const made = await getDb().delete(users).where(eq(users.email, email)).returning();
      if (made.length === 1) {
        expect(result).toMatchObject({ status: 303, location: '/learn' });
        expect(set.mock.calls.map(([name]) => name)).toEqual(['session', 'lh_account']);
        return true;
      }
      expect(result).toMatchObject({ status: 400, data: { email, error: 'That did not go through. Please try again.' } });
      expect(set).not.toHaveBeenCalled();
      return false;
    };
    expect(await signUp(1000)).toBe(false);
    expect(await signUp(3000)).toBe(true);
    expect(await signUp(59 * 60_000)).toBe(true);
    expect(await signUp(61 * 60_000)).toBe(false);
  });
});
