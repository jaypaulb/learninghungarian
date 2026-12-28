import { createHash, randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { eq, and, gt } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { sessions, users, type User } from '$lib/server/db/schema';
import { SIGNED_OUT_COOKIE } from '$lib/guest-progress';
import { signedAge, signedTime } from './signed-time';

export const COOKIE = 'session';
const DAYS = 30;
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export async function createSession(userId: string, cookies: Cookies): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + DAYS * 864e5);
  await getDb().insert(sessions).values({ id: hashToken(token), userId, expiresAt });
  setSessionCookie(cookies, token, expiresAt);
}

/** A cookie like the one above that signs nobody in, for a refused sign-up. */
export function decoySession(cookies: Cookies): void {
  setSessionCookie(cookies, randomBytes(32).toString('base64url'), new Date(Date.now() + DAYS * 864e5));
}

function setSessionCookie(cookies: Cookies, token: string, expiresAt: Date): void {
  cookies.set(COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    expires: expiresAt
  });
}

export async function userForSession(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const rows = await getDb()
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, new Date())));
  return rows[0]?.user ?? null;
}

export async function destroySession(cookies: Cookies): Promise<void> {
  const token = cookies.get(COOKIE);
  if (token) await getDb().delete(sessions).where(eq(sessions.id, hashToken(token)));
  endSessionCookie(cookies);
}

/**
 * Drops the session cookie and leaves a note that the browser must clear its visitor progress. A
 * note rather than a script on the page that signs out, which may not have loaded.
 */
export function endSessionCookie(cookies: Cookies): void {
  cookies.delete(COOKIE, { path: '/' });
  for (const proof of Object.keys(PROOF_MINUTES) as Proof[]) endProof(proof, cookies);
  cookies.set(SIGNED_OUT_COOKIE, '1', {
    path: '/',
    httpOnly: false, // the page reads it and removes it
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 30 * 86400
  });
}

/**
 * What a session has proved, and for how many minutes that lasts. A session alone must not be enough
 * to change how an account signs in: a stolen one would then take over the account for good.
 */
const PROOF_MINUTES = {
  /** a recovery code was used: may choose a new password without knowing the old one */
  new_password: 15,
  /** the password was typed or a passkey used again: may change passkeys and recovery codes */
  confirmed: 10
};
type Proof = keyof typeof PROOF_MINUTES;

/** Bound to the session, not the account: it is worth nothing in the next session. */
const purpose = (proof: Proof, token: string) => `${proof}:${token}`;

export async function grantProof(proof: Proof, cookies: Cookies): Promise<void> {
  const token = cookies.get(COOKIE);
  if (!token) return; // signed in by a header (tests and development)
  cookies.set(proof, await signedTime(purpose(proof, token)), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: PROOF_MINUTES[proof] * 60
  });
}

export async function hasProof(proof: Proof, cookies: Cookies): Promise<boolean> {
  const token = cookies.get(COOKIE);
  if (!token) return false;
  const age = await signedAge(purpose(proof, token), cookies.get(proof));
  return age !== null && age < PROOF_MINUTES[proof] * 60_000;
}

export const endProof = (proof: Proof, cookies: Cookies) => cookies.delete(proof, { path: '/' });
