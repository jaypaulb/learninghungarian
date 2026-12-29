import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON
} from '@simplewebauthn/server';
import type { Cookies } from '@sveltejs/kit';
import { and, asc, eq, gt, isNull, lt } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { passkeys, users, webauthnChallenges, type User } from '#lib/server/db/schema.ts';
import type { Tx } from '#lib/server/progress/attempt-log.ts';
import { withLiveSession } from './session';

const CHALLENGE_MS = 5 * 60_000;
// EdDSA, ES256, RS256. The library's own list starts with one that Node still calls experimental.
const supportedAlgorithmIDs = [-8, -7, -257];

/** From the ORIGIN setting, never from a request: whoever sends a request chooses its headers. */
function relyingParty() {
  const origin = process.env.ORIGIN;
  if (!origin) throw new Error('ORIGIN is not set');
  const url = new URL(origin);
  return { origin: url.origin, rpID: url.hostname };
}

async function storeChallenge(challenge: string, userId: string | null): Promise<void> {
  const db = getDb();
  await db.delete(webauthnChallenges).where(lt(webauthnChallenges.expiresAt, new Date()));
  await db.insert(webauthnChallenges).values({ challenge, userId, expiresAt: new Date(Date.now() + CHALLENGE_MS) });
}

/** Single use: the row is gone after the first try, whatever the outcome. */
export async function useChallenge(challenge: string, userId: string | null): Promise<boolean> {
  const rows = await getDb()
    .delete(webauthnChallenges)
    .where(
      and(
        eq(webauthnChallenges.challenge, challenge),
        userId ? eq(webauthnChallenges.userId, userId) : isNull(webauthnChallenges.userId),
        gt(webauthnChallenges.expiresAt, new Date())
      )
    )
    .returning();
  return rows.length > 0;
}

export async function registrationOptions(user: User) {
  const mine = await getDb().select().from(passkeys).where(eq(passkeys.userId, user.id));
  const options = await generateRegistrationOptions({
    rpName: 'Magyarul',
    rpID: relyingParty().rpID,
    userName: user.email,
    userDisplayName: user.email,
    userID: new TextEncoder().encode(user.id),
    excludeCredentials: mine.map((p) => ({ id: p.credentialId, transports: p.transports })),
    supportedAlgorithmIDs,
    // The passkey is the whole sign-in, so it must be found without an email and check who holds it.
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
  });
  await storeChallenge(options.challenge, user.id);
  return options;
}

/** False if the browser's answer does not hold up, the passkey is already registered or the session has ended. */
export async function addPasskey(user: User, cookies: Cookies, name: string, response: RegistrationResponseJSON): Promise<boolean> {
  const { origin, rpID } = relyingParty();
  const result = await verifyRegistrationResponse({
    response,
    expectedChallenge: (challenge) => useChallenge(challenge, user.id),
    expectedOrigin: origin,
    expectedRPID: rpID,
    supportedAlgorithmIDs
  }).catch(refused);
  if (!result?.verified) return false;
  const { id, publicKey, counter, transports } = result.registrationInfo.credential;
  const added = await withLiveSession(user.id, cookies, (tx) =>
    tx
      .insert(passkeys)
      .values({ userId: user.id, name, credentialId: id, publicKey, counter, transports: transports ?? [] })
      .onConflictDoNothing({ target: passkeys.credentialId })
      .returning()
  );
  return !!added?.length;
}

/** For signing in, or for `user` to confirm that it is them. */
export async function assertionOptions(user: User | null) {
  const mine = user ? await getDb().select().from(passkeys).where(eq(passkeys.userId, user.id)) : [];
  const options = await generateAuthenticationOptions({
    rpID: relyingParty().rpID,
    userVerification: 'required',
    allowCredentials: mine.map((p) => ({ id: p.credentialId, transports: p.transports }))
  });
  await storeChallenge(options.challenge, user?.id ?? null);
  return options;
}

/**
 * The id of the user whose passkey answered, or null. `user` must be the one the options were made
 * for: then only a passkey of theirs will do.
 */
export async function userIdForPasskey(response: AuthenticationResponseJSON, user: User | null): Promise<string | null> {
  if (!/^[\w-]+$/.test(response?.id)) return null;
  const db = getDb();
  const [passkey] = await db.select().from(passkeys).where(eq(passkeys.credentialId, response.id));
  if (!passkey || (user && passkey.userId !== user.id)) return null;
  // The account the device says this is for (WebAuthn 7.2, step 6). Only optional when we named the user first.
  const handle = response.response?.userHandle;
  if (handle ? handle !== Buffer.from(passkey.userId).toString('base64url') : !user) return null;
  const { origin, rpID } = relyingParty();
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: (challenge) => useChallenge(challenge, user?.id ?? null),
    expectedOrigin: origin,
    expectedRPID: rpID,
    credential: {
      id: passkey.credentialId,
      publicKey: passkey.publicKey,
      counter: passkey.counter,
      transports: passkey.transports
    }
  }).catch(refused);
  if (!result?.verified) return null;
  // No row if the passkey was removed, or used with a newer counter, since it was read above.
  const accepted = await db
    .update(passkeys)
    .set({ counter: result.authenticationInfo.newCounter, lastUsedAt: new Date() })
    .where(and(eq(passkeys.id, passkey.id), eq(passkeys.counter, passkey.counter)))
    .returning();
  return accepted.length > 0 ? passkey.userId : null;
}

/** The library throws on anything it does not accept. Logged, so that a wrong ORIGIN can be found. */
function refused(e: unknown): null {
  console.warn('passkey refused:', e instanceof Error ? e.message : e);
  return null;
}

export async function hasPasskey(tx: Tx, userId: string, credentialId: string): Promise<boolean> {
  return (await tx.$count(passkeys, and(eq(passkeys.userId, userId), eq(passkeys.credentialId, credentialId)))) > 0;
}

export async function listPasskeys(userId: string) {
  return getDb()
    .select({ id: passkeys.id, name: passkeys.name, createdAt: passkeys.createdAt, lastUsedAt: passkeys.lastUsedAt })
    .from(passkeys)
    .where(eq(passkeys.userId, userId))
    .orderBy(asc(passkeys.createdAt));
}

/** False if it is the last way into an account that has no password. */
export async function removePasskey(userId: string, id: string): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    // locked, so that two removals at once cannot each leave the other one's passkey as the last
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
    const mine = await tx.select({ id: passkeys.id }).from(passkeys).where(eq(passkeys.userId, userId));
    if (!mine.some((p) => p.id === id)) return true; // already gone
    if (mine.length === 1 && !user.passwordHash) return false;
    await tx.delete(passkeys).where(and(eq(passkeys.id, id), eq(passkeys.userId, userId)));
    return true;
  });
}
