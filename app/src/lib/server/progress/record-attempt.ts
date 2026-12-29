import { getDb } from '#lib/server/db/index.ts';
import {
  exercises,
  exerciseProgress,
  exerciseTags,
  lessonProgress,
  exerciseSrsItems,
  lessons,
  srsItems
} from '#lib/server/db/schema.ts';
import { eq, and, sql, isNull } from 'drizzle-orm';
import type { AnswerClass } from '#lib/engine/validate.ts';
import { isSwitchedOff, OFFLINE_REVIEWS } from '#lib/features.ts';
import { PRACTISES, ratingFor, type SelfGrade } from '#lib/engine/scheduler.ts';
import { addToDay } from '#lib/server/habit/activity.ts';
import { updateSkills } from './skills';
import { isLogged, logEvent, type EventOptions, type EventSource, type Tx } from './attempt-log';
import { heardAsWritten, notSetAside, scheduleReview } from './schedule-review';

const RANK: Record<AnswerClass, number> = { wrong: 0, accent: 1, correct: 2 };

/**
 * Record one attempt: aggregate exercise progress (first_result immutable),
 * recompute lesson completion, and review the cards of linked SRS items.
 * Returns false, and changes nothing, if this user's `eventId` is already stored, or if the exercise
 * is a story's and the reading area is switched off; 'retired', and changes nothing, if the exercise
 * has left the content (a stored `eventId` sent again is still false).
 */
export async function recordAttempt(
  userId: string,
  exerciseId: string,
  result: AnswerClass,
  options: AttemptOptions = {}
): Promise<boolean | 'retired'> {
  return getDb().transaction(async (tx) => {
    // Checked here, not below: answers given earlier without an account (merge.ts) are still kept.
    // The row is locked so that an import cannot retire it between this check and the write.
    const [ex] = await tx.select({ retiredAt: exercises.retiredAt }).from(exercises).where(eq(exercises.id, exerciseId)).for('share');
    if (ex?.retiredAt) return options.eventId && (await isLogged(tx, userId, options.eventId)) ? false : 'retired';
    return recordAttemptIn(tx, userId, exerciseId, result, options);
  });
}

type AttemptOptions = EventOptions & { source?: EventSource };

/** `recordAttempt` inside a transaction of the caller's, so that many answers are stored together. */
export async function recordAttemptIn(
  tx: Tx,
  userId: string,
  exerciseId: string,
  result: AnswerClass,
  { source, selfGraded, ...event }: AttemptOptions = {}
): Promise<boolean> {
  const ex = (await tx.select().from(exercises).where(eq(exercises.id, exerciseId)))[0];
  if (!ex) throw new Error(`unknown exercise ${exerciseId}`);
  if (ex.storyId && isSwitchedOff('/read')) return false;

  const stored = await logEvent(tx, userId, {
    ...event,
    exerciseId,
    result,
    source: source ?? (ex.lessonId ? 'lesson' : ex.storyId ? 'story' : 'assessment')
  });
  if (!stored) return false;
  const tags = await tx.select({ tag: exerciseTags.tag }).from(exerciseTags).where(eq(exerciseTags.exerciseId, exerciseId));
  await updateSkills(tx, userId, tags.map((t) => t.tag), result, stored.occurredAt);

  // -- exercise aggregate --------------------------------------------------
  const existing = (
    await tx
      .select()
      .from(exerciseProgress)
      .where(and(eq(exerciseProgress.userId, userId), eq(exerciseProgress.exerciseId, exerciseId)))
  )[0];
  if (existing) {
    const best = RANK[result] > RANK[existing.bestResult] ? result : existing.bestResult;
    await tx
      .update(exerciseProgress)
      .set({ bestResult: best, attempts: existing.attempts + 1, lastAttemptAt: new Date() })
      .where(and(eq(exerciseProgress.userId, userId), eq(exerciseProgress.exerciseId, exerciseId)));
  } else {
    await tx.insert(exerciseProgress).values({
      userId,
      exerciseId,
      firstResult: result,
      bestResult: result
    });
  }

  // -- lesson recompute (lesson exercises only; assessments and stories skip) ---
  if (!ex.lessonId) return true;
  const lessonExercises = await tx
    .select({ id: exercises.id })
    .from(exercises)
    .where(and(eq(exercises.lessonId, ex.lessonId!), isNull(exercises.retiredAt)));
  const attempted = await tx
    .select({ id: exerciseProgress.exerciseId, first: exerciseProgress.firstResult })
    .from(exerciseProgress)
    .innerJoin(exercises, eq(exercises.id, exerciseProgress.exerciseId))
    .where(and(eq(exerciseProgress.userId, userId), eq(exercises.lessonId, ex.lessonId!), isNull(exercises.retiredAt)));
  const complete = attempted.length >= lessonExercises.length;
  const firstAccuracy =
    attempted.length > 0 ? attempted.filter((a) => a.first === 'correct').length / attempted.length : null;
  if (complete) {
    const [before] = await tx
      .select({ status: lessonProgress.status })
      .from(lessonProgress)
      .where(and(eq(lessonProgress.userId, userId), eq(lessonProgress.lessonId, ex.lessonId)));
    if (before?.status !== 'completed') await addToDay(tx, userId, stored.occurredAt, { lessons: 1 });
  }

  await tx
    .insert(lessonProgress)
    .values({
      userId,
      lessonId: ex.lessonId!,
      status: complete ? 'completed' : 'in_progress',
      firstAccuracy,
      lastVisitedAt: new Date()
    })
    .onConflictDoUpdate({
      target: [lessonProgress.userId, lessonProgress.lessonId],
      set: {
        status: complete ? 'completed' : 'in_progress',
        firstAccuracy,
        lastVisitedAt: new Date()
      }
    });

  // -- SRS advance -----------------------------------------------------------
  const lesson = (await tx.select().from(lessons).where(eq(lessons.id, ex.lessonId!)))[0];
  const skill = lesson.skillTags[0] ?? 'reading';
  const linked = await tx
    .select({ srsItemId: exerciseSrsItems.srsItemId, payload: srsItems.payload })
    .from(exerciseSrsItems)
    .innerJoin(srsItems, eq(srsItems.id, exerciseSrsItems.srsItemId))
    .where(eq(exerciseSrsItems.exerciseId, exerciseId));

  await reviewItems(tx, userId, linked, skill, ex.type, result, stored, ex.type === 'card_flip' ? selfGraded : undefined);
  return true;
}

/** Review the cards that one stored answer practised. `type` is the exercise type it was asked with. */
export async function reviewItems(
  tx: Tx,
  userId: string,
  items: { srsItemId: string; payload: unknown }[],
  skill: string,
  type: string,
  result: AnswerClass,
  stored: { eventId: string; occurredAt: Date },
  selfGraded?: SelfGrade
): Promise<void> {
  const { modality, direction } = PRACTISES[type] ?? { modality: 'text', direction: 'production' };
  const rating = ratingFor(result, selfGraded);
  for (const { srsItemId, payload } of items) {
    // Grammar items have nothing to play in review, so they stay text cards.
    const audible = heardAsWritten(payload);
    const key = { skill, modality: audible ? modality : 'text', direction };
    await scheduleReview(tx, userId, srsItemId, key, rating, stored.eventId, stored.occurredAt);
  }
}

/** Touch last-visited (lesson page load). */
export async function touchLesson(userId: string, lessonId: string) {
  const db = getDb();
  await db
    .insert(lessonProgress)
    .values({ userId, lessonId, lastVisitedAt: new Date() })
    .onConflictDoUpdate({
      target: [lessonProgress.userId, lessonProgress.lessonId],
      set: { lastVisitedAt: new Date() }
    });
}

/** The learner's due cards, the most overdue first. Set-aside items are not among them. */
export async function dueSrsItems(userId: string) {
  const db = getDb();
  const due = await db.execute(sql`
    SELECT s.user_id, s.srs_item_id, s.skill, s.modality, s.direction, i.payload, i.kind, i.entry_id
      ${OFFLINE_REVIEWS ? sql`, s.ease, s.interval_days AS "intervalDays", s.reps, s.lapses, s.due_at AS "dueAt",
        s.stability, s.difficulty, s.fsrs_state AS "fsrsState", s.last_review_at AS "lastReviewAt", s.scheduler` : sql``}
    FROM user_srs_state s JOIN srs_items i ON i.id = s.srs_item_id
    WHERE s.user_id = ${userId} AND s.due_at <= now() AND ${notSetAside(userId, sql`s.srs_item_id`)}
    ORDER BY s.due_at ASC, s.srs_item_id, s.modality, s.direction`);
  // A card by ear whose recording says more than the card cannot be asked. Not SQL: Postgres has no sha1.
  return { rows: due.rows.filter((r) => r.modality !== 'audio' || !(r.payload as { audioUrl?: string }).audioUrl || heardAsWritten(r.payload)) };
}
