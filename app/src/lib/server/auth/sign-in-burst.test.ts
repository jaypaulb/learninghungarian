// A burst of guesses sent at once must not get past the attempt limit (issue #226).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const check = vi.hoisted(() => vi.fn());
// every check takes a moment, as the real hash and database do, so the burst overlaps
const slow = async (right: unknown) => {
  await new Promise((r) => setTimeout(r, 5));
  return check(right);
};
vi.mock('#lib/server/auth/credentials.ts', () => ({
  cleanEmail: (v: unknown) => String(v),
  findByEmail: async () => ({ id: 'u1', passwordHash: 'hash' })
}));
vi.mock('#lib/server/auth/password.ts', () => ({ verifyPassword: (password: string) => slow(password === 'right') }));
vi.mock('#lib/server/auth/passkeys.ts', () => ({
  userIdForPasskey: async (response: { id: string }) => ((await slow(response.id === 'right')) ? 'u1' : null),
  assertionOptions: vi.fn(),
  hasPasskey: vi.fn()
}));
vi.mock('#lib/server/auth/session.ts', () => ({ createSession: async () => true }));

import { actions } from '../../../routes/login/+page.server';
import { PUT } from '../../../routes/api/passkeys/sign-in/+server';

/** 303 for signed in, otherwise the status of the refusal. */
const password = async (ip: string, email: string, secret: string) => {
  const request = new Request('http://x/login', { method: 'POST', body: new URLSearchParams({ email, password: secret }) });
  try {
    const result = await actions.default({ request, cookies: {}, getClientAddress: () => ip } as never);
    return (result as { status: number }).status;
  } catch (e) {
    return (e as { status: number }).status;
  }
};
const passkey = async (ip: string, id: string) => {
  const request = new Request('http://x/', { method: 'PUT', body: JSON.stringify({ response: { id } }) });
  try {
    return (await PUT({ request, cookies: {}, getClientAddress: () => ip } as never)).status;
  } catch (e) {
    return (e as { status: number }).status;
  }
};
const burst = (one: (i: number) => Promise<number>) => Promise.all(Array.from({ length: 30 }, (_, i) => one(i)));

beforeEach(() => {
  delete process.env.AUTH_RATE_LIMIT;
  check.mockReset().mockImplementation((right) => right);
});

describe('a burst of wrong sign-ins', () => {
  it('checks only 8 passwords for one account, whatever the addresses', async () => {
    const statuses = await burst((i) => password(`10.0.0.${i}`, 'a@example.com', 'wrong'));
    expect(check).toHaveBeenCalledTimes(8);
    expect(statuses.filter((s) => s === 429)).toHaveLength(22);
  });

  it('checks only 8 passwords from one address, whatever the accounts', async () => {
    await burst((i) => password('10.1.0.1', `b${i}@example.com`, 'wrong'));
    expect(check).toHaveBeenCalledTimes(8);
  });

  it('checks only 8 passkeys from one address', async () => {
    await burst(() => passkey('10.2.0.1', 'wrong'));
    expect(check).toHaveBeenCalledTimes(8);
  });
});

it('does not count a right password or passkey, so people sharing an address keep their attempts', async () => {
  for (let i = 0; i < 7; i++) expect(await password('10.3.0.1', 'guessed@example.com', 'wrong')).toBe(400);
  for (let i = 0; i < 10; i++) {
    expect(await password('10.3.0.1', 'learner@example.com', 'right')).toBe(303);
    expect(await passkey('10.3.0.1', 'right')).toBe(200);
  }
});
