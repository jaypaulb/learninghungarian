import { expect, it, vi } from 'vitest';

vi.hoisted(() => delete process.env.ADMIN_EMAILS); // read when the module loads

it('makes nobody an administrator when ADMIN_EMAILS is not set', async () => {
  const { isAdminEmail } = await import('./admin');
  expect(isAdminEmail('admin@example.com')).toBe(false);
  expect(isAdminEmail('')).toBe(false);
});
