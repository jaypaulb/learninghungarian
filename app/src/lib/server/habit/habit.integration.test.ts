import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { getOrCreateUserByEmail } from '$lib/server/auth/user-repo';
import { getDb } from '$lib/server/db';
import { srsItems, stories, userDaily } from '$lib/server/db/schema';
import { logEvent } from '$lib/server/progress/attempt-log';
import { recordAttempt } from '$lib/server/progress/record-attempt';
import { recordDrillAnswer } from '$lib/server/drills/record';
import { drillItems } from '$lib/server/drills/items';
import { saveReading } from '$lib/server/stories/stories';
import { addCard } from '$lib/server/words/state';
import { setTick } from '$lib/server/placement';
import { addDays } from './test-days';
import { grammarPoints, habitToday, progressOf, weekCard } from './progress';

describe.skipIf(!process.env.DATABASE_URL)('activity and progress', () => {
  let me: { id: string };
  beforeEach(async () => {
    me = await getOrCreateUserByEmail(`habit-${randomUUID()}@example.com`);
  });
  const days = () => getDb().select().from(userDaily).where(eq(userDaily.userId, me.id)).orderBy(asc(userDaily.day));
  const event = (source: 'review' | 'lesson', eventId = randomUUID(), occurredAt = new Date()) =>
    getDb().transaction((tx) => logEvent(tx, me.id, { source, eventId, occurredAt, result: 'correct' }));

  it('counts an answer as a minute and a review as a quarter, once however often it is sent', async () => {
    const id = randomUUID();
    await event('lesson', id);
    await event('lesson', id);
    await event('review');
    expect(await days()).toMatchObject([{ activeMs: 75_000 }]);
  });

  it('counts a finished story as its minutes, once', async () => {
    const [story] = await getDb().select().from(stories).where(eq(stories.id, 'story-smoke-test'));
    for (const readingId of [randomUUID(), randomUUID()]) await saveReading(me.id, story.id, { position: 99, finish: { readingId, met: {} } });
    expect(await days()).toMatchObject([{ stories: 1, activeMs: story.minutes * 60_000 }]);
  });

  it('counts a story finished without a connection on the day it was finished', async () => {
    const finishedAt = new Date(Date.now() - 3 * 864e5);
    await saveReading(me.id, 'story-smoke-test', { position: 99, finish: { readingId: randomUUID(), met: {}, at: finishedAt } });
    expect(await days()).toMatchObject([{ day: finishedAt.toISOString().slice(0, 10), stories: 1 }]);
  });

  it('counts a lesson completed once, and a drill round for every ten answers', async () => {
    const lessonExercises = await getDb().execute<{ id: string }>(`SELECT id FROM exercises WHERE lesson_id = 'a1-smoke-test' AND retired_at IS NULL` as never);
    for (const { id } of [...lessonExercises.rows, ...lessonExercises.rows]) await recordAttempt(me.id, id, 'correct');
    const [item] = await drillItems('drill-accusative');
    for (let i = 0; i < 10; i++) await recordDrillAnswer(me.id, item.ref, 'correct');
    expect(await days()).toMatchObject([{ lessons: 1, drills: 1 }]);
  });

  it('shows today against the goal, the days of the week and no card without a week before', async () => {
    await event('lesson');
    expect(await habitToday(me.id)).toEqual({ goal: 10, minutes: 1, lastSeven: 1, run: 1, week: null });
  });

  it('sums up last week on the first day the learner comes, and only that day', async () => {
    const card = 'vocab:habit-test';
    await getDb().insert(srsItems).values({ id: card, kind: 'vocab', payload: { front: 'alma', back: 'apple' } }).onConflictDoNothing();
    await getDb().transaction((tx) => addCard(tx, me.id, card));
    await addDays(me.id, { '2026-03-10': 90, '2026-03-12': 150, '2026-03-02': 999 }, { stories: 1 });
    const { scheduleReview } = await import('$lib/server/progress/schedule-review');
    await getDb().transaction((tx) =>
      scheduleReview(tx, me.id, card, { skill: 'reading', modality: 'text', direction: 'recognition' }, 3, randomUUID(), new Date('2026-03-12T10:00:00Z'))
    );
    const expected = { days: 2, minutes: 4, words: 1, stories: 2, suggestion: null };
    expect(await weekCard(me.id, '2026-03-17')).toEqual(expected);
    expect(await weekCard(me.id, '2026-03-17')).toEqual(expected); // a reload keeps it
    expect(await weekCard(me.id, '2026-03-18')).toBeNull();
  });

  it('gives the numbers of the progress page', async () => {
    for (let i = 0; i < 6; i++) await recordAttempt(me.id, 'a1-smoke-test-ex1', 'correct');
    await setTick(me.id, (await import('$lib/server/placement')).CAN_DO[0].statements[0].id, true);
    await addDays(me.id, { '2020-01-01': 120 });
    const progress = await progressOf(me.id);
    expect(progress.minutes).toEqual({ week: 6, total: 8 });
    expect(progress.stories).toBe(0);
    expect(progress.levels.find((l) => l.level === 'A1')!.of).toBeGreaterThan(0);
    expect(progress.canDo).toHaveLength(1);
    expect(progress.words).toMatchObject({ known: 0 });
  });

  it('names the weakest grammar points that have a drill, and never one point twice', async () => {
    const { updateSkills } = await import('$lib/server/progress/skills');
    await getDb().transaction(async (tx) => {
      for (let i = 0; i < 5; i++) await updateSkills(tx, me.id, ['accusative'], 'wrong', new Date());
      await updateSkills(tx, me.id, ['dative'], 'wrong', new Date()); // too few answers to mean anything
    });
    expect((await grammarPoints(me.id)).map((p) => p.href)).toEqual([expect.stringMatching(/^\/practice\//)]);
    const progress = await progressOf(me.id);
    expect(progress.weakest).toHaveLength(1);
    expect(progress.strongest).toEqual([]);
  });
});
