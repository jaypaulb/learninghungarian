import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getOrCreateUserByEmail } from '$lib/server/auth/user-repo';
import { getDb } from '$lib/server/db';
import { attemptLog, lessonProgress } from '$lib/server/db/schema';
import { recordDictation } from './listening';

// Reads the imported fixture story; writes only rows of its own learner.
describe.skipIf(!process.env.DATABASE_URL)('a dictated sentence', () => {
  it('is stored once as a story event and nothing else; an unknown sentence is refused', async () => {
    const { id } = await getOrCreateUserByEmail(`dictation-${randomUUID()}@example.com`);
    const ref = 'story:story-reader-test:s1';
    const event = { eventId: randomUUID(), answerText: 'jó napot' };
    expect(await recordDictation(id, ref, 'accent', event)).toBe(true);
    expect(await recordDictation(id, ref, 'accent', event)).toBe(true);
    for (const bad of ['story:story-reader-test:s99', 'story:none:s1', `${ref}:x`, 'drill:story-reader-test:s1'])
      expect(await recordDictation(id, bad, 'correct'), bad).toBe(false);
    const rows = await getDb().select().from(attemptLog).where(eq(attemptLog.userId, id));
    expect(rows).toEqual([expect.objectContaining({ source: 'story', ref, result: 'accent', exerciseId: null, answerText: 'jó napot' })]);
    expect(await getDb().select().from(lessonProgress).where(eq(lessonProgress.userId, id))).toEqual([]);
  });
});
