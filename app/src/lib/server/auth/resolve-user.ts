import type { RequestEvent } from '@sveltejs/kit';
import type { User } from '#lib/server/db/schema.ts';
import { getOrCreateUserByEmail } from './user-repo';
import { COOKIE, userForSession } from './session';

/**
 * Identity seam: callers only ever see locals.user.
 *
 * Production: the session cookie only. The X-Forwarded-User header is NOT trusted
 * there (anyone could forge it once the gateway is gone).
 * Dev and tests (NODE_ENV != production): X-Forwarded-User, then DEV_USER_EMAIL,
 * provision a user by email so specs need no sign-in dance.
 */
export async function resolveUser(event: RequestEvent): Promise<User | null> {
  const fromSession = await userForSession(event.cookies.get(COOKIE));
  if (fromSession) return fromSession;
  if (process.env.NODE_ENV === 'production') return null;
  const email = event.request.headers.get('x-forwarded-user') ?? process.env.DEV_USER_EMAIL ?? null;
  return email ? getOrCreateUserByEmail(email.toLowerCase()) : null;
}
