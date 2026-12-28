import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { actions as signup } from '../../../routes/signup/+page.server';
import { actions as login } from '../../../routes/login/+page.server';
import { createUser, findByEmail } from './credentials';

const form = (fields: Record<string, string>) =>
  ({
    request: new Request('http://localhost', { method: 'POST', body: new URLSearchParams(fields) }),
    getClientAddress: () => `test-${Math.random()}`,
    cookies: { get: () => undefined, set: () => {}, delete: () => {} }
  }) as never;

const setPassword = (email: string) =>
  execFileSync('node', ['scripts/set-password.mjs', email], { input: 'correct horse battery', stdio: 'pipe' });

// Requires DATABASE_URL pointing at a running, migrated Postgres.
describe.skipIf(!process.env.DATABASE_URL)('new and stored addresses', () => {
  const bad = [
    'a@ex<ample.com', 'a(@example.com', '"a"@example.com', 'a b@example.com', 'a\u0007@example.com', 'a,b@example.com',
    'a@b@example.com', 'a@example', 'a@example..com', 'a@example.com.', 'a@exa_mple.com', '@example.com'
  ];

  it('sign-up refuses an address that is not plain local@domain, and says why', async () => {
    for (const email of bad) {
      const result = await signup.default(form({ email, password: 'correct horse battery' }));
      expect(result, email).toMatchObject({ status: 400, data: { error: expect.stringMatching(/@|too long/) } });
      expect(await findByEmail(email), email).toBeUndefined();
    }
  });

  it('accepts ordinary addresses', async () => {
    const { newEmailError } = await import('../../../../scripts/email-address.mjs');
    for (const email of ["o'brien+x@example.co.uk", 'árvíz@példa.hu', 'a.b_c-d@sub.example-1.com']) {
      expect(newEmailError(email), email).toBeNull();
    }
  });

  it('a stored odd address still signs in and can have its password set', async () => {
    const email = `a(${Date.now()}@ex<ample.com`;
    await createUser(email, 'an older password');
    setPassword(email);
    await expect(login.default(form({ email, password: 'correct horse battery' }))).rejects.toMatchObject({ status: 303 });
  }, 20_000);

  it('set-password.mjs does not create an odd address', () => {
    expect(() => setPassword(`b(${Date.now()}@example.com`)).toThrow(/before the @/);
  });
});
