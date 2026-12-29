import { and, asc, eq, gte, sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { userSkillState } from '#lib/server/db/schema.ts';
import type { AnswerClass } from '#lib/engine/validate.ts';
import { getPlacement } from '#lib/server/placement.ts';

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

type Tier = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
const VALUE: Record<AnswerClass, number> = { correct: 1, accent: 0.7, wrong: 0 };
const NEWEST = 0.2; // weight of the newest answer in the score
const MIN_ATTEMPTS = 5;

/**
 * Count one answer for each of these skill tags. The first answer of a tag sets its score.
 * Call it only for a new event, in the transaction that stored it (the user's row is locked there).
 * `weight` below 1 moves the score less: a correction of free writing counts half (0.5), and a
 * first answer then starts the score that far from the middle.
 */
export async function updateSkills(
  tx: Tx,
  userId: string,
  tags: string[],
  result: AnswerClass,
  occurredAt: Date,
  weight = 1
): Promise<void> {
  if (tags.length === 0) return;
  const right = result === 'correct' ? 1 : 0;
  const value = VALUE[result];
  const step = NEWEST * weight;
  const first = 0.5 + (value - 0.5) * weight;
  await tx
    .insert(userSkillState)
    .values(tags.map((tag) => ({ userId, tag, attempts: 1, correct: right, score: first, updatedAt: occurredAt })))
    .onConflictDoUpdate({
      target: [userSkillState.userId, userSkillState.tag],
      set: {
        attempts: sql`${userSkillState.attempts} + 1`,
        correct: sql`${userSkillState.correct} + ${right}::int`,
        // An answer older than the newest one counted (merged visitor progress) is counted, but
        // does not move the score as if it were recent.
        score: sql`CASE WHEN excluded.updated_at < ${userSkillState.updatedAt} THEN ${userSkillState.score}
          ELSE ${userSkillState.score} * ${1 - step}::real + ${value * step}::real END`,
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

/**
 * The level of the learner's placement result, raised by each following tier of which they completed
 * at least half the published lessons. Without a result it starts at the first tier. A tier does not
 * count while an earlier one is unfinished, or before it has a checkpoint: until then its lessons are
 * only the first ones of a level still being written. Null when there is neither.
 */
export async function levelEstimate(userId: string): Promise<Tier | null> {
  const { rows } = await getDb().execute<{ tier: Tier; done: boolean }>(sql`
    SELECT m.tier, count(p.lesson_id) * 2 >= count(*) AND m.tier IN (SELECT tier FROM assessments) AS done FROM lessons l
    JOIN modules m ON m.id = l.module_id
    LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = ${userId} AND p.status = 'completed'
    WHERE l.status <> 'draft'
    GROUP BY m.tier
    ORDER BY m.tier`);
  const placed = (await getPlacement(userId))?.level;
  let level: Tier | null = placed ?? null;
  for (const { tier, done } of rows) {
    if (placed && tier <= placed) continue; // tier names sort in course order
    if (!done) break;
    level = tier;
  }
  return level;
}
