import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON
} from '@simplewebauthn/server';
import { and, asc, eq, gt, isNull, lt } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { passkeys, users, webauthnChallenges, type User } from '$lib/server/db/schema';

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

/** False if the browser's answer does not hold up, or the passkey is already registered. */
export async function addPasskey(user: User, name: string, response: RegistrationResponseJSON): Promise<boolean> {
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
  const added = await getDb()
    .insert(passkeys)
    .values({ userId: user.id, name, credentialId: id, publicKey, counter, transports: transports ?? [] })
    .onConflictDoNothing({ target: passkeys.credentialId })
    .returning();
  return added.length > 0;
}

export async function signInOptions() {
  const options = await generateAuthenticationOptions({ rpID: relyingParty().rpID, userVerification: 'required' });
  await storeChallenge(options.challenge, null);
  return options;
}

/** The id of the user this passkey signs in, or null. */
export async function userIdForPasskey(response: AuthenticationResponseJSON): Promise<string | null> {
  const db = getDb();
  const [passkey] = await db.select().from(passkeys).where(eq(passkeys.credentialId, response.id));
  if (!passkey) return null;
  const { origin, rpID } = relyingParty();
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: (challenge) => useChallenge(challenge, null),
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
  await db
    .update(passkeys)
    .set({ counter: result.authenticationInfo.newCounter, lastUsedAt: new Date() })
    .where(eq(passkeys.id, passkey.id));
  return passkey.userId;
}

/** The library throws on anything it does not accept. Logged, so that a wrong ORIGIN can be found. */
function refused(e: unknown): null {
  console.warn('passkey refused:', e instanceof Error ? e.message : e);
  return null;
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
