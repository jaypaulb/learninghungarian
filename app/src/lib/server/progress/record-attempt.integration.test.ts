import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { recordAttempt } from './record-attempt';
import { getOrCreateUserByEmail, deleteUserById } from '$lib/server/auth/user-repo';
import { getDb } from '$lib/server/db';
import { sql } from 'drizzle-orm';

// Requires DATABASE_URL pointing at a running, migrated Postgres.
describe.skipIf(!process.env.DATABASE_URL)('recordAttempt', () => {
  let userId: string;

  beforeAll(async () => {
    execFileSync('node', ['scripts/import-content.js'], { env: { ...process.env, CONTENT_DIR: 'content' } });
    const user = await getOrCreateUserByEmail(`progress-${Date.now()}@example.com`);
    userId = user.id;
  });

  it('records first attempt immutably and aggregates best/attempts', async () => {
    await recordAttempt(userId, 'a1-smoke-test-ex1', 'wrong');
    await recordAttempt(userId, 'a1-smoke-test-ex1', 'correct');
    const row = (
      await getDb().execute(
        sql`SELECT first_result, best_result, attempts FROM exercise_progress
            WHERE user_id=${userId} AND exercise_id='a1-smoke-test-ex1'`
      )
    ).rows[0];
    expect(row.first_result).toBe('wrong'); // immutable
    expect(row.best_result).toBe('correct');
    expect(Number(row.attempts)).toBe(2);
  });

  it('marks the lesson completed once every exercise is attempted', async () => {
    for (const ex of ['ex2', 'ex3', 'ex4', 'ex5', 'ex6', 'ex7']) {
      await recordAttempt(userId, `a1-smoke-test-${ex}`, 'correct');
    }
    const row = (
      await getDb().execute(
        sql`SELECT status, first_accuracy FROM lesson_progress
            WHERE user_id=${userId} AND lesson_id='a1-smoke-test'`
      )
    ).rows[0];
    expect(row.status).toBe('completed');
    // 6 of 7 first attempts correct (ex1 was wrong first)
    expect(Number(row.first_accuracy)).toBeCloseTo(6 / 7, 5);
  });

  it('advances SRS state for linked items (production direction)', async () => {
    const rows = (
      await getDb().execute(
        sql`SELECT direction, reps, interval_days FROM user_srs_state
            WHERE user_id=${userId} AND srs_item_id='vocab:szia'`
      )
    ).rows;
    expect(rows.length).toBeGreaterThanOrEqual(2); // production (ex1) + recognition (ex3 card)
    const production = rows.find((r) => r.direction === 'production');
    expect(Number(production!.reps)).toBeGreaterThanOrEqual(1);
  });

  it('GDPR cascade: deleting the user removes all progress', async () => {
    await deleteUserById(userId);
    const counts = (
      await getDb().execute(
        sql`SELECT (SELECT count(*) FROM exercise_progress WHERE user_id=${userId})
              + (SELECT count(*) FROM lesson_progress WHERE user_id=${userId})
              + (SELECT count(*) FROM user_srs_state WHERE user_id=${userId})
              + (SELECT count(*) FROM attempt_log WHERE user_id=${userId}) AS total`
      )
    ).rows[0];
    expect(Number(counts.total)).toBe(0);
  });
});

describe.skipIf(!process.env.DATABASE_URL)('answer events', () => {
  const EX = 'a1-smoke-test-ex1'; // linked to vocab:szia
  const newUser = async () => (await getOrCreateUserByEmail(`events-${randomUUID()}@example.com`)).id;
  const totals = async (userId: string) =>
    (
      await getDb().execute<{ attempts: number; reps: number; lapses: number; events: number }>(
        sql`SELECT (SELECT attempts FROM exercise_progress WHERE user_id=${userId} AND exercise_id=${EX}) AS attempts,
                   (SELECT reps FROM user_srs_state WHERE user_id=${userId}) AS reps,
                   (SELECT lapses FROM user_srs_state WHERE user_id=${userId}) AS lapses,
                   (SELECT count(*)::int FROM attempt_log WHERE user_id=${userId}) AS events`
      )
    ).rows[0];
  const logged = async (userId: string) =>
    (await getDb().execute(sql`SELECT * FROM attempt_log WHERE user_id=${userId} ORDER BY id`)).rows;

  beforeAll(() => {
    execFileSync('node', ['scripts/import-content.js'], { env: { ...process.env, CONTENT_DIR: 'content' } });
  });

  it('counts the same eventId once, whatever the second one says', async () => {
    const userId = await newUser();
    const eventId = randomUUID();
    await recordAttempt(userId, EX, 'correct');
    expect((await totals(userId)).attempts).toBe(1);

    expect(await recordAttempt(userId, EX, 'correct', { eventId })).toBe(true);
    const once = await totals(userId);
    expect(once).toEqual({ attempts: 2, reps: 2, lapses: 0, events: 2 });

    expect(await recordAttempt(userId, EX, 'correct', { eventId })).toBe(false);
    expect(await recordAttempt(userId, EX, 'wrong', { eventId: eventId.toUpperCase() })).toBe(false);
    expect(await totals(userId)).toEqual(once);
  });

  it('counts one event once when copies arrive at the same moment', async () => {
    const userId = await newUser();
    const eventId = randomUUID();
    const isNew = await Promise.all(Array.from({ length: 8 }, () => recordAttempt(userId, EX, 'correct', { eventId })));
    expect(isNew.filter(Boolean)).toHaveLength(1);
    expect(await totals(userId)).toEqual({ attempts: 1, reps: 1, lapses: 0, events: 1 });
  });

  it('counts every different event when they arrive at the same moment', async () => {
    const userId = await newUser();
    await Promise.all(Array.from({ length: 8 }, () => recordAttempt(userId, EX, 'correct', { eventId: randomUUID() })));
    expect(await totals(userId)).toEqual({ attempts: 8, reps: 8, lapses: 0, events: 8 });
  });

  it('keeps users apart: the same eventId counts for each of them', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const eventId = randomUUID();
    expect(await recordAttempt(a, EX, 'correct', { eventId })).toBe(true);
    expect(await recordAttempt(b, EX, 'correct', { eventId })).toBe(true);
  });

  it('stores what was sent: time clamped, answer cut, source from the exercise', async () => {
    const userId = await newUser();
    const eventId = randomUUID();
    const before = Date.now();
    await recordAttempt(userId, EX, 'accent', {
      eventId,
      occurredAt: new Date('2020-01-01'),
      answerText: '\0' + 'x'.repeat(600),
      durationMs: 1500
    });
    await recordAttempt(userId, EX, 'correct', { occurredAt: new Date(before + 864e5), source: 'exam' });
    const [first, second] = await logged(userId);
    expect(first).toMatchObject({
      event_id: eventId,
      exercise_id: EX,
      source: 'lesson',
      result: 'accent',
      ref: null,
      answer_text: 'x'.repeat(500),
      duration_ms: 1500
    });
    const at = (row: Record<string, unknown>) => new Date(row.occurred_at as string).getTime();
    expect(Math.abs(at(first) - (before - 30 * 864e5))).toBeLessThan(10_000);
    expect(second.source).toBe('exam');
    expect(Math.abs(at(second) - before)).toBeLessThan(10_000);
  });

  it('marks an assessment answer as such', async () => {
    const userId = await newUser();
    const { id } = (await getDb().execute(sql`SELECT id FROM exercises WHERE assessment_id IS NOT NULL LIMIT 1`)).rows[0];
    expect(await recordAttempt(userId, id as string, 'correct')).toBe(true);
    expect((await logged(userId))[0].source).toBe('assessment');
  });
});
