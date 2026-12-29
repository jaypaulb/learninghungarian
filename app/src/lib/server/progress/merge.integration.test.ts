import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { hasProgress, mergeEvents, type MergeEvent } from './merge';
import { GUEST_BATCH, GUEST_CAP } from '#lib/guest-progress.ts';
import { getOrCreateUserByEmail, deleteUserById } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { assessments, exercises, stories } from '#lib/server/db/schema.ts';
import { eq, sql } from 'drizzle-orm';

const event = (exercise: string, result: MergeEvent['result'], minutesAgo: number): MergeEvent => ({
  exerciseId: `a1-smoke-test-${exercise}`,
  result,
  eventId: randomUUID(),
  occurredAt: new Date(Date.now() - minutesAgo * 60_000)
});

// Requires DATABASE_URL pointing at a running, migrated Postgres.
describe.skipIf(!process.env.DATABASE_URL)('mergeEvents', () => {
  const users: string[] = [];
  const newUser = async (name: string) => {
    const { id } = await getOrCreateUserByEmail(`merge-${name}-${Date.now()}@example.com`);
    users.push(id);
    return id;
  };
  const state = async (userId: string) =>
    (
      await getDb().execute(sql`
        SELECT (SELECT json_agg(p ORDER BY exercise_id) FROM exercise_progress p WHERE user_id = ${userId}) AS exercises,
               (SELECT json_agg(l) FROM lesson_progress l WHERE user_id = ${userId}) AS lessons,
               (SELECT json_agg(s ORDER BY tag) FROM user_skill_state s WHERE user_id = ${userId}) AS skills,
               (SELECT json_agg(r ORDER BY srs_item_id, direction) FROM user_srs_state r WHERE user_id = ${userId}) AS srs,
               (SELECT count(*)::int FROM attempt_log WHERE user_id = ${userId}) AS events`)
    ).rows[0];

  afterAll(async () => {
    for (const id of users) await deleteUserById(id);
  });

  it('records oldest first, and the same request again changes nothing', async () => {
    const userId = await newUser('twice');
    expect(await hasProgress(userId)).toBe(false);
    const events = [
      event('ex1', 'correct', 1),
      event('ex1', 'wrong', 9), // older: this was the first answer
      event('ex2', 'correct', 5),
      { ...event('ex2', 'correct', 4), exerciseId: 'gone-since' }
    ];

    expect(await mergeEvents(userId, events)).toBe(3);
    const first = await state(userId);
    expect(first.events).toBe(3);
    expect(first.exercises).toEqual([
      expect.objectContaining({ exercise_id: 'a1-smoke-test-ex1', first_result: 'wrong', best_result: 'correct', attempts: 2 }),
      expect.objectContaining({ exercise_id: 'a1-smoke-test-ex2', attempts: 1 })
    ]);
    expect(await hasProgress(userId)).toBe(true);

    expect(await mergeEvents(userId, events)).toBe(0);
    expect(await state(userId)).toEqual(first);
  });

  it.each(['lesson', 'assessment', 'story'] as const)('keeps an answer given before the exercise of a %s was retired, and drops a later one', async (owner) => {
    const userId = await newUser(`retired-${owner}`);
    const id = `merge-retired-${randomUUID()}`;
    const db = getDb();
    const value = { id, position: 99, type: 'mcq', payload: {}, retiredAt: new Date(Date.now() - 5 * 60_000) };
    if (owner === 'story')
      await db.insert(stories).values({ id, title: 'T', titleEn: 'T', level: 'A1', series: 'single', position: 0, status: 'draft', contentVersion: 1, minutes: 1, newWords: [], phrases: [], provenance: {} });
    const [assessment] = await db.select({ id: assessments.id }).from(assessments).limit(1);
    const owners = { lesson: { lessonId: 'a1-smoke-test' }, assessment: { assessmentId: assessment.id }, story: { storyId: id } };
    await db.insert(exercises).values({ ...value, ...owners[owner] });
    try {
      const [before, after] = [9, 1].map((minutesAgo) => ({ ...event('', 'correct', minutesAgo), exerciseId: id }));
      expect(await mergeEvents(userId, [after])).toBe(0);
      expect(await state(userId)).toMatchObject({ exercises: null, events: 0 });
      expect(await mergeEvents(userId, [after, before])).toBe(1);
      expect(await state(userId)).toMatchObject({ exercises: [{ exercise_id: id, attempts: 1 }], events: 1 });
    } finally {
      await deleteUserById(userId);
      await db.delete(exercises).where(eq(exercises.id, id));
      await db.delete(stories).where(eq(stories.id, id));
    }
  });

  it('refuses a second merge into an account while one is running', async () => {
    const userId = await newUser('busy');
    const events = [event('ex1', 'correct', 1)];
    await getDb().transaction(async (tx) => {
      // what a running merge holds
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`merge:${userId}`}, 0))`);
      expect(await mergeEvents(userId, events)).toBeNull();
    });
    expect(await mergeEvents(userId, events)).toBe(1);
  });

  it('takes a full store, a batch at a time, in reasonable time', async () => {
    const userId = await newUser('full');
    const events = Array.from({ length: GUEST_CAP }, (_, i) => event(`ex${(i % 7) + 1}`, 'correct', GUEST_CAP - i));
    const times: number[] = [];
    for (let i = 0; i < events.length; i += GUEST_BATCH) {
      const start = Date.now();
      expect(await mergeEvents(userId, events.slice(i, i + GUEST_BATCH))).toBe(GUEST_BATCH);
      times.push(Date.now() - start);
    }
    console.log(`merged ${GUEST_CAP} answers in ${times.reduce((a, b) => a + b)} ms, longest batch ${Math.max(...times)} ms`);
    expect((await state(userId)).events).toBe(GUEST_CAP);
    expect(await mergeEvents(userId, events.slice(0, GUEST_BATCH))).toBe(0);
  }, 180_000); // 30 to over 60 s when several worktrees test at once
});
