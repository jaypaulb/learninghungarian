import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { hasProgress, mergeEvents, type MergeEvent } from './merge';
import { GUEST_CAP } from '$lib/guest-progress';
import { getOrCreateUserByEmail, deleteUserById } from '$lib/server/auth/user-repo';
import { getDb } from '$lib/server/db';
import { sql } from 'drizzle-orm';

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

  beforeAll(() => {
    execFileSync('node', ['scripts/import-content.js'], { env: { ...process.env, CONTENT_DIR: 'content' } });
  });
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

  it('takes a full store in reasonable time', async () => {
    const userId = await newUser('full');
    const events = Array.from({ length: GUEST_CAP }, (_, i) => event(`ex${(i % 7) + 1}`, 'correct', GUEST_CAP - i));
    const start = Date.now();
    expect(await mergeEvents(userId, events)).toBe(GUEST_CAP);
    console.log(`merged ${GUEST_CAP} answers in ${Date.now() - start} ms`);
    expect((await state(userId)).events).toBe(GUEST_CAP);
  }, 60_000);
});
