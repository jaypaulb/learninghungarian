import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { appMeta } from '#lib/server/db/schema.ts';

const KEY = 'signing_secret';
let known: string | undefined; // it never changes, and every signed-in request needs it

/** Made on first use and kept in the database, so that a restart does not void the forms people have open. */
async function secret(): Promise<string> {
  if (known) return known;
  const db = getDb();
  const read = async () => (await db.select().from(appMeta).where(eq(appMeta.key, KEY)))[0]?.value;
  known = await read();
  if (known) return known;
  await db.insert(appMeta).values({ key: KEY, value: randomBytes(32).toString('base64url') }).onConflictDoNothing();
  return (known = (await read())!);
}

export const sign = async (purpose: string, value: string) =>
  createHmac('sha256', await secret()).update(`${purpose}:${value}`).digest('base64url');

/** The present moment, signed: proof for `signedAge` that this server handed it out, and when. */
export async function signedTime(purpose: string): Promise<string> {
  const time = String(Date.now());
  return `${time}.${await sign(purpose, time)}`;
}

/** Milliseconds since `signedTime(purpose)` made this token, or null if it did not. */
export async function signedAge(purpose: string, token: string | undefined): Promise<number | null> {
  const [time, signature] = (token ?? '').split('.');
  if (!signature) return null;
  const expected = Buffer.from(await sign(purpose, time));
  const actual = Buffer.from(signature);
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? Date.now() - Number(time) : null;
}
