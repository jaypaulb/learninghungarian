import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { srsItems, stories, userDaily } from '#lib/server/db/schema.ts';
import { logEvent } from '#lib/server/progress/attempt-log.ts';
import { recordAttempt } from '#lib/server/progress/record-attempt.ts';
import { recordDrillAnswer } from '#lib/server/drills/record.ts';
import { drillItems } from '#lib/server/drills/items.ts';
import { saveReading } from '#lib/server/stories/stories.ts';
import { addCard } from '#lib/server/words/state.ts';
import { setTick } from '#lib/server/placement.ts';
import { addDays } from './test-days';
import { grammarPoints, habitToday, progressOf, weekCard } from './progress';

describe.skipIf(!process.env.DATABASE_URL)('activity and progress', () => {
  let me: { id: string };
  beforeEach(async () => {
    me = await getOrCreateUserByEmail(`habit-${randomUUID()}@example.com`);
  });
  afterEach(() => void vi.useRealTimers());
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

  const finishStory = (at?: Date, readingId: string = randomUUID(), story = 'story-smoke-test') =>
    saveReading(me.id, story, { position: 99, finish: { readingId, met: {}, at } });
  const dayBefore = () => new Date(new Date().setUTCHours(0, 0, 0, 0) - 60_000); // 23:59 yesterday

  it('counts a story on the day the learner finished it, however late it arrives', async () => {
    // Given at 23:59, delivered at 00:02.
    const at = dayBefore();
    vi.setSystemTime(at.getTime() + 3 * 60_000);
    await finishStory(at);
    vi.useRealTimers();
    expect(await days()).toMatchObject([{ day: at.toISOString().slice(0, 10), stories: 1 }]);
  });

  it('counts the same finish once, and two readings of one story at one time once', async () => {
    const [at, readingId] = [dayBefore(), randomUUID()];
    for (const id of [readingId, readingId, randomUUID()]) await finishStory(at, id);
    expect(await days()).toMatchObject([{ stories: 1 }]);
  });

  it('counts two stories finished at one time once each', async () => {
    const at = dayBefore();
    await finishStory(at);
    await finishStory(at, randomUUID(), 'story-reader-test');
    expect(await days()).toMatchObject([{ stories: 2 }]);
  });

  it('holds a finish time from the browser to the last 30 days', async () => {
    await finishStory(new Date('2999-01-01T00:00:00Z'));
    await finishStory(new Date('2000-01-01T00:00:00Z'), randomUUID(), 'story-reader-test');
    const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    expect((await days()).map((d) => d.day)).toEqual([day(Date.now() - 30 * 864e5), day(Date.now())]);
  });

  it('counts a lesson completed once', async () => {
    const lesson = await getDb().execute<{ id: string }>(`SELECT id FROM exercises WHERE lesson_id = 'a1-smoke-test' AND retired_at IS NULL` as never);
    for (const { id } of [...lesson.rows, ...lesson.rows]) await recordAttempt(me.id, id, 'correct');
    expect(await days()).toMatchObject([{ lessons: 1 }]);
  });

  /** `length` answers of a drill; the last says that it ends the round, unless the round is left before it. */
  const play = async (length: number, { left = false } = {}) => {
    const items = await drillItems('drill-accusative');
    const events = Array.from({ length }, (_, i) => ({ ref: items[i % items.length].ref, eventId: randomUUID(), endsRound: !left && i === length - 1 }));
    for (const { ref, ...event } of events) await recordDrillAnswer(me.id, ref, 'correct', event);
    return events.at(-1)!;
  };
  const drillRounds = async () => (await days())[0].drills;

  it('counts a round of 20 questions once, and a round of 5 once', async () => {
    await play(20);
    expect(await drillRounds()).toBe(1);
    await play(5);
    expect(await drillRounds()).toBe(2);
  });

  it('counts no round for two that were left halfway', async () => {
    await play(10, { left: true });
    await play(10, { left: true });
    expect(await drillRounds()).toBe(0);
  });

  it('counts the round once when its last answer is sent twice', async () => {
    const { ref, ...last } = await play(5);
    await recordDrillAnswer(me.id, ref, 'correct', last);
    expect(await drillRounds()).toBe(1);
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
    const { scheduleReview } = await import('#lib/server/progress/schedule-review.ts');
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
    await setTick(me.id, (await import('#lib/server/placement.ts')).CAN_DO[0].statements[0].id, true);
    await addDays(me.id, { '2020-01-01': 120 });
    const progress = await progressOf(me.id);
    expect(progress.minutes).toEqual({ week: 6, total: 8 });
    expect(progress.stories).toBe(0);
    expect(progress.levels.find((l) => l.level === 'A1')!.of).toBeGreaterThan(0);
    expect(progress.canDo).toHaveLength(1);
    expect(progress.words).toMatchObject({ known: 0 });
  });

  it('names the weakest grammar points that have a drill, and never one point twice', async () => {
    const { updateSkills } = await import('#lib/server/progress/skills.ts');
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
