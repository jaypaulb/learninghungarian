import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('./user-repo', () => ({
  getOrCreateUserByEmail: vi.fn(async (email: string) => ({
    id: 'uuid-1',
    email,
    displayName: null,
    createdAt: new Date()
  }))
}));

import { getOrCreateUserByEmail } from './user-repo';
import { resolveUser } from './resolve-user';
import type { RequestEvent } from '@sveltejs/kit';

vi.mock('./session', () => ({ COOKIE: 'session', userForSession: vi.fn(async () => null) }));

function eventWithHeaders(headers: Record<string, string>): RequestEvent {
  return {
    request: new Request('https://magyarul.nyolc.cc/', { headers }),
    cookies: { get: () => undefined }
  } as unknown as RequestEvent;
}

const originalEnv = { ...process.env };
// scripts/dev-env.sh exports DEV_USER_EMAIL.
beforeEach(() => {
  delete process.env.DEV_USER_EMAIL;
});
afterEach(() => {
  process.env.NODE_ENV = originalEnv.NODE_ENV;
  delete process.env.DEV_USER_EMAIL;
  vi.clearAllMocks();
});

describe('resolveUser', () => {
  it('provisions from X-Forwarded-User, lowercased', async () => {
    const user = await resolveUser(eventWithHeaders({ 'X-Forwarded-User': 'Jay@Example.COM' }));
    expect(user?.email).toBe('jay@example.com');
    expect(getOrCreateUserByEmail).toHaveBeenCalledWith('jay@example.com');
  });

  it('ignores a forged X-Forwarded-User in production', async () => {
    process.env.NODE_ENV = 'production';
    const user = await resolveUser(eventWithHeaders({ 'X-Forwarded-User': 'admin@example.com' }));
    expect(user).toBeNull();
    expect(getOrCreateUserByEmail).not.toHaveBeenCalled();
  });

  it('returns null without header in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.DEV_USER_EMAIL = 'dev@localhost';
    const user = await resolveUser(eventWithHeaders({}));
    expect(user).toBeNull();
    expect(getOrCreateUserByEmail).not.toHaveBeenCalled();
  });

  it('falls back to DEV_USER_EMAIL outside production', async () => {
    process.env.NODE_ENV = 'development';
    process.env.DEV_USER_EMAIL = 'dev@localhost';
    const user = await resolveUser(eventWithHeaders({}));
    expect(user?.email).toBe('dev@localhost');
  });

  it('returns null with neither header nor fallback', async () => {
    process.env.NODE_ENV = 'development';
    const user = await resolveUser(eventWithHeaders({}));
    expect(user).toBeNull();
  });
});
