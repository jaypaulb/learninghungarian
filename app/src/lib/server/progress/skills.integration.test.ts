import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { recordAttempt } from './record-attempt';
import { levelEstimate, weakest } from './skills';

const newUser = async () => (await getOrCreateUserByEmail(`skills-${randomUUID()}@example.com`)).id;
const state = async (userId: string) =>
  (
    await getDb().execute<{ tag: string; attempts: number; correct: number; score: number }>(
      sql`SELECT tag, attempts, correct, score FROM user_skill_state WHERE user_id = ${userId} ORDER BY tag`
    )
  ).rows;

import { setSetting } from '#lib/server/settings.ts';

describe.skipIf(!process.env.DATABASE_URL)('learner skills', () => {
  it('leaves no published exercise without a tag', async () => {
    const { rows } = await getDb().execute(sql`
      SELECT e.id FROM exercises e
      LEFT JOIN lessons l ON l.id = e.lesson_id
      WHERE coalesce(l.status <> 'draft', true)
        AND e.story_id IS NULL -- questions about a story's meaning train no listed skill
        AND NOT EXISTS (SELECT 1 FROM exercise_tags t WHERE t.exercise_id = e.id)`);
    expect(rows).toEqual([]);
  });

  it('scores each tag of an answered exercise, newest answer weighted 0.2', async () => {
    const userId = await newUser();
    const exercise = 'a1-adjectives-ex2'; // adjectives, plural
    await recordAttempt(userId, exercise, 'correct');
    expect(await state(userId)).toEqual([
      { tag: 'adjectives', attempts: 1, correct: 1, score: 1 },
      { tag: 'plural', attempts: 1, correct: 1, score: 1 }
    ]);
    await recordAttempt(userId, exercise, 'wrong'); // 0.8
    await recordAttempt(userId, exercise, 'accent'); // 0.8 * 0.8 + 0.2 * 0.7
    const [adjectives] = await state(userId);
    expect(adjectives).toMatchObject({ attempts: 3, correct: 1 });
    expect(adjectives.score).toBeCloseTo(0.78, 5);
  });

  it('counts an older answer without scoring it as the newest', async () => {
    const userId = await newUser();
    await recordAttempt(userId, 'a1-accusative-ex1', 'wrong');
    await recordAttempt(userId, 'a1-accusative-ex1', 'correct', { occurredAt: new Date(Date.now() - 864e5) });
    expect(await state(userId)).toEqual([{ tag: 'accusative', attempts: 2, correct: 1, score: 0 }]);
  });

  it('counts a repeated event once', async () => {
    const userId = await newUser();
    const event = { eventId: randomUUID() };
    await recordAttempt(userId, 'a1-accusative-ex1', 'correct', event);
    await recordAttempt(userId, 'a1-accusative-ex1', 'wrong', event);
    expect(await state(userId)).toEqual([{ tag: 'accusative', attempts: 1, correct: 1, score: 1 }]);
  });

  it('lists the weakest tags among those with five answers', async () => {
    const userId = await newUser();
    const answer = async (exercise: string, result: 'correct' | 'wrong', times: number) => {
      for (let i = 0; i < times; i++) await recordAttempt(userId, exercise, result);
    };
    await answer('a1-accusative-ex1', 'correct', 5);
    await answer('a1-vowel-harmony-ex1', 'wrong', 5);
    await answer('a1-greetings-ex1', 'wrong', 4); // too few
    expect(await weakest(userId, 5)).toEqual(['vowel-harmony', 'accusative']);
    expect(await weakest(userId, 1)).toEqual(['vowel-harmony']);
  });

  it('estimates the level from the placement result and the tiers finished in order', async () => {
    const userId = await newUser();
    expect(await levelEstimate(userId)).toBeNull();
    const complete = (tier: string, share: number) =>
      getDb().execute(sql`
        INSERT INTO lesson_progress (user_id, lesson_id, status, last_visited_at)
        SELECT ${userId}::uuid, id, 'completed', now() FROM (
          SELECT l.id, row_number() OVER (ORDER BY l.id) AS n, count(*) OVER () AS total
          FROM lessons l JOIN modules m ON m.id = l.module_id
          WHERE m.tier = ${tier}::cefr_tier AND l.status <> 'draft'
        ) t WHERE n <= ceil(total * ${share}::numeric)`);
    await complete('A1', 0.5);
    await complete('B1', 0.2);
    expect(await levelEstimate(userId)).toBe('A1');
    await getDb().execute(sql`DELETE FROM lesson_progress WHERE user_id = ${userId}`);
    await complete('A2', 1);
    expect(await levelEstimate(userId)).toBeNull(); // A1 is unfinished
    await complete('A1', 0.5);
    expect(await levelEstimate(userId)).toBe('A2');

    await getDb().execute(sql`DELETE FROM lesson_progress WHERE user_id = ${userId}`);
    await setSetting(userId, 'placement', { level: 'B1', date: new Date().toISOString() });
    expect(await levelEstimate(userId)).toBe('B1');
    await complete('B2', 0.5);
    expect(await levelEstimate(userId)).toBe('B2');

    // Every level of the course has its checkpoint, so each one still counts from half its lessons on.
    await getDb().execute(sql`DELETE FROM lesson_progress WHERE user_id = ${userId}`);
    await getDb().execute(sql`DELETE FROM user_settings WHERE user_id = ${userId}`);
    for (const tier of ['A1', 'A2', 'B1', 'B2']) {
      await complete(tier, 0.5);
      expect(await levelEstimate(userId)).toBe(tier);
    }
  });
});
