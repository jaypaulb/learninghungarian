import { createHash, randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { eq, and, gt } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { sessions, users, type User } from '$lib/server/db/schema';
import { SIGNED_OUT_COOKIE } from '$lib/guest-progress';
import { ACCOUNT_COOKIE } from '$lib/account-marker';
import { accountMarker, setAccountMarker } from './account-marker';
import type { Tx } from '$lib/server/progress/attempt-log';
import { signedAge, signedTime } from './signed-time';

export const COOKIE = 'session';
const DAYS = 30;
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

/**
 * Every change to who can sign in holds this lock: a password reset comes wholly before or wholly
 * after it. What was read before the lock may be out of date, so check it again on what this returns.
 */
async function lockUser(tx: Tx, userId: string): Promise<User | undefined> {
  return (await tx.select().from(users).where(eq(users.id, userId)).for('update'))[0];
}

/**
 * Signs in. `stillValid` looks again, under the lock, at what was verified, so that a sign-in under
 * way during a reset gets no session. False if it no longer holds.
 */
export async function createSession(
  userId: string,
  cookies: Cookies,
  stillValid: (user: User, tx: Tx) => boolean | Promise<boolean>
): Promise<boolean> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + DAYS * 864e5);
  const created = await getDb().transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    if (!user || !(await stillValid(user, tx))) return false;
    await tx.insert(sessions).values({ id: hashToken(token), userId, expiresAt });
    return true;
  });
  if (created) setSessionCookie(cookies, token, expiresAt, await accountMarker(userId));
  return created;
}

/** Runs `write` only if the session that authorised it still exists; a reset ends every session. Null if not. */
export async function withLiveSession<T>(userId: string, cookies: Cookies, write: (tx: Tx) => Promise<T>): Promise<T | null> {
  const token = cookies.get(COOKIE);
  if (!token) return null;
  return getDb().transaction(async (tx) => {
    await lockUser(tx, userId);
    const live = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.id, hashToken(token)), eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())));
    return live.length > 0 ? write(tx) : null;
  });
}

/** Cookies like the ones above that sign nobody in, for a refused sign-up. */
export function decoySession(cookies: Cookies): void {
  const random = () => randomBytes(32).toString('base64url');
  setSessionCookie(cookies, random(), new Date(Date.now() + DAYS * 864e5), random());
}

function setSessionCookie(cookies: Cookies, token: string, expiresAt: Date, marker: string): void {
  cookies.set(COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    expires: expiresAt
  });
  setAccountMarker(cookies, marker, expiresAt);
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

/**
 * On every request, for what changes who is signed in without a sign-in or sign-out in this browser:
 * a session that expired or was ended by the admin, and the header that signs tests in. Writes only
 * when the cookie is wrong. A slow answer can still put an old marker back: the cookie only lets a
 * page notice early, and `refuseOtherAccount` decides.
 */
export async function syncAccountMarker(cookies: Cookies, userId: string | undefined): Promise<string | null> {
  const marker = userId ? await accountMarker(userId) : null;
  if ((cookies.get(ACCOUNT_COOKIE) || null) === marker) return marker;
  const token = cookies.get(COOKIE);
  const [session] =
    marker && token
      ? await getDb().select({ expiresAt: sessions.expiresAt }).from(sessions).where(eq(sessions.id, hashToken(token)))
      : [];
  setAccountMarker(cookies, marker, session?.expiresAt);
  return marker;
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
  setAccountMarker(cookies, null);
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
