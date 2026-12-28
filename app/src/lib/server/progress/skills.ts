import { and, asc, eq, gte, sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { exerciseTags, userSkillState } from '$lib/server/db/schema';
import type { AnswerClass } from '$lib/engine/validate';

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

const VALUE: Record<AnswerClass, number> = { correct: 1, accent: 0.7, wrong: 0 };
const NEWEST = 0.2; // weight of the newest answer in the score
const MIN_ATTEMPTS = 5;

/**
 * Count one answer for each skill tag of the exercise. The first answer of a tag sets its score.
 * Call it only for a new event, in the transaction that stored it (the user's row is locked there).
 */
export async function updateSkills(
  tx: Tx,
  userId: string,
  exerciseId: string,
  result: AnswerClass,
  occurredAt: Date
): Promise<void> {
  const tags = await tx.select({ tag: exerciseTags.tag }).from(exerciseTags).where(eq(exerciseTags.exerciseId, exerciseId));
  if (tags.length === 0) return;
  const right = result === 'correct' ? 1 : 0;
  const value = VALUE[result];
  await tx
    .insert(userSkillState)
    .values(tags.map(({ tag }) => ({ userId, tag, attempts: 1, correct: right, score: value, updatedAt: occurredAt })))
    .onConflictDoUpdate({
      target: [userSkillState.userId, userSkillState.tag],
      set: {
        attempts: sql`${userSkillState.attempts} + 1`,
        correct: sql`${userSkillState.correct} + ${right}::int`,
        // An answer older than the newest one counted (merged visitor progress) is counted, but
        // does not move the score as if it were recent.
        score: sql`CASE WHEN excluded.updated_at < ${userSkillState.updatedAt} THEN ${userSkillState.score}
          ELSE ${userSkillState.score} * ${1 - NEWEST}::real + ${value * NEWEST}::real END`,
        updatedAt: sql`GREATEST(${userSkillState.updatedAt}, excluded.updated_at)`
      }
    });
}

/**
 * A correction from conversation practice: a wrong answer at half the weight of an exercise, because
 * it is a model's judgement of free speech. A skill with no score yet starts in the middle.
 */
export async function correctSkill(tx: Tx, userId: string, tag: string): Promise<void> {
  await tx
    .insert(userSkillState)
    .values({ userId, tag, attempts: 1, correct: 0, score: 0.5 })
    .onConflictDoUpdate({
      target: [userSkillState.userId, userSkillState.tag],
      set: {
        attempts: sql`${userSkillState.attempts} + 1`,
        score: sql`${userSkillState.score} * ${1 - NEWEST / 2}::real`,
        updatedAt: sql`GREATEST(${userSkillState.updatedAt}, excluded.updated_at)`
      }
    });
}

/** The `n` lowest-scoring tags among those with enough answers to mean something, weakest first. */
export async function weakest(userId: string, n: number): Promise<string[]> {
  const rows = await getDb()
    .select({ tag: userSkillState.tag })
    .from(userSkillState)
    .where(and(eq(userSkillState.userId, userId), gte(userSkillState.attempts, MIN_ATTEMPTS)))
    .orderBy(asc(userSkillState.score), asc(userSkillState.tag))
    .limit(n);
  return rows.map((r) => r.tag);
}

/** The highest level at which the learner completed at least half the published lessons, or null. */
export async function levelEstimate(userId: string): Promise<'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | null> {
  const { rows } = await getDb().execute<{ tier: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' }>(sql`
    SELECT m.tier FROM lessons l
    JOIN modules m ON m.id = l.module_id
    LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = ${userId} AND p.status = 'completed'
    WHERE l.status <> 'draft'
    GROUP BY m.tier
    HAVING count(p.lesson_id) * 2 >= count(*)
    ORDER BY m.tier DESC
    LIMIT 1`);
  return rows[0]?.tier ?? null;
}
