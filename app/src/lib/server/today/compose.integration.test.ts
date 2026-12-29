import { english } from '#lib/i18n.ts';
import { stepName, type StepName } from '#lib/session/session.ts';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { assessments, attemptLog, contentBlocks, exercises, lessonProgress, lessons, modules, srsItems, stories, userSrsState, userStoryProgress } from '#lib/server/db/schema.ts';
import { recordAttempt, touchLesson } from '#lib/server/progress/record-attempt.ts';
import { levelEstimate } from '#lib/server/progress/skills.ts';
import { setSetting } from '#lib/server/settings.ts';
import { composeSession } from './compose';
import { currentLesson } from './current-lesson';

describe.skipIf(!process.env.DATABASE_URL)('composeSession', { timeout: 30_000 }, () => {
  useOwnDatabase('today'); // the plan depends on every lesson and story there is

  let me: string;
  const answer = async (lesson: string, numbers: number[]) => {
    for (const n of numbers) await recordAttempt(me, `${lesson}-ex${n}`, 'correct');
  };
  const TEN = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  beforeAll(async () => {
    const db = getDb();
    await db.insert(modules).values({ id: 'm', tier: 'A1', title: 'M', position: 1 });
    // Ten exercises each, the last one spoken, after four teaching blocks.
    for (const [i, id] of ['one', 'two', 'three'].entries()) {
      await db.insert(lessons).values({ id, moduleId: 'm', position: i, title: `Lesson ${id}`, status: 'reviewed' });
      await db.insert(contentBlocks).values([1, 2, 3, 4].map((position) => ({ lessonId: id, position, type: 'prose', payload: { text: 'x' } })));
      await db
        .insert(exercises)
        .values(TEN.map((n) => ({ id: `${id}-ex${n}`, lessonId: id, position: n, type: n === 10 ? 'speaking' : 'mcq', payload: {} })));
    }
    await db.insert(lessons).values({ id: 'draft', moduleId: 'm', position: -1, title: 'Draft', status: 'draft' });
    const story = { title: 'T', titleEn: 'E', series: 'classics' as const, status: 'reviewed' as const, contentVersion: 1, newWords: [], phrases: [], provenance: {} };
    await db.insert(stories).values([
      { ...story, id: 'short', level: 'A1', position: 1, minutes: 4 },
      { ...story, id: 'long', level: 'A1', position: 2, minutes: 9 },
      { ...story, id: 'hard', level: 'B1', position: 3, minutes: 1 }
    ]);
    await db.insert(srsItems).values(Array.from({ length: 50 }, (_, i) => ({ id: `card-${i}`, kind: 'vocab', payload: { front: 'x', back: 'x' } })));
  });
  beforeEach(async () => {
    me = (await getOrCreateUserByEmail(`compose-${randomUUID()}@example.com`)).id;
  });

  const due = (n: number) =>
    getDb()
      .insert(userSrsState)
      .values(Array.from({ length: n }, (_, i) => ({ userId: me, srsItemId: `card-${i}`, skill: 'reading', modality: 'text', direction: 'recognition' })));
  const name = (step: StepName) => stepName(step, english).map((p) => p.text).join('');
  const names = async (minutes?: number) => (await composeSession(me, minutes)).map(name);
  const total = async (minutes: number) => (await composeSession(me, minutes)).reduce((sum, s) => sum + s.minutes, 0);

  it('gives a new learner the explanation and first exercises of the first lesson, then a story', async () => {
    expect(await composeSession(me)).toEqual([
      // half of 20 minutes, less 2 for four blocks: 5 exercises
      { kind: 'lesson', titles: { en: 'Lesson one' }, explanation: true, exercises: { n: 5, first: 1, last: 5 }, href: '/learn/one?from=next', minutes: 9.5 },
      { kind: 'story', hu: 'T', en: 'E', href: '/read/short', minutes: 4 }
    ]);
  });

  it('caps many due reviews at 40% of the time, and at the day’s cap', async () => {
    await due(50);
    expect((await composeSession(me, 10))[0]).toEqual({ kind: 'review', reviews: 16, more: true, href: '/review?limit=16', minutes: 4 });
    expect((await composeSession(me, 30))[0]).toMatchObject({ reviews: 30, more: false, minutes: 7.5 });
  });

  it('offers only what is left of the day’s reviews, wherever they were done', async () => {
    await due(50);
    const reviewed = (n: number, occurredAt = new Date()) =>
      getDb()
        .insert(attemptLog)
        .values(Array.from({ length: n }, () => ({ userId: me, eventId: randomUUID(), source: 'review' as const, result: 'correct' as const, occurredAt })));
    await reviewed(40, new Date(Date.now() - 864e5)); // yesterday
    await reviewed(18);
    expect((await names(20))[0]).toBe('12 reviews');
    await setSetting(me, 'reviewCap', 19);
    expect((await names(20))[0]).toBe('1 review');
    await reviewed(5);
    expect((await names(20))[0]).toContain('Lesson: ');
  });

  it('goes on with a part-done lesson at the right exercise', async () => {
    await answer('one', [1, 2, 3, 4, 5]);
    expect((await names(10))[0]).toBe('Lesson: Lesson one, exercises 6 to 8');
    expect((await names(20))[0]).toBe('Lesson: Lesson one, exercises 6 to 10');
    await answer('one', [7]);
    expect((await names(20))[0]).toBe('Lesson: Lesson one, 4 exercises, from number 6');
    await answer('one', [6, 8, 9]);
    expect((await names(20))[0]).toBe('Lesson: Lesson one, exercise 10');
  });

  it('has no story when none fits in 10 minutes after the other steps', async () => {
    await due(50);
    await answer('one', [1]);
    expect(await names(10)).toEqual(['16 reviews in this session', 'Lesson: Lesson one, exercises 2 to 4']);
  });

  it('takes the next story of the series at the learner’s level that fits, and none when they are read', async () => {
    const read = (storyId: string) => getDb().insert(userStoryProgress).values({ userId: me, storyId, status: 'finished', finishedAt: new Date() });
    const story = async (minutes: number) => (await composeSession(me, minutes)).find((s) => s.kind === 'story')?.href;
    await read('short');
    expect(await story(30)).toBe('/read/long');
    expect(await story(10)).toBeUndefined();
    await read('long');
    expect(await story(30)).toBeUndefined();
  });

  it('moves on when a lesson is done, and closes with a phrase from it', async () => {
    await answer('one', TEN);
    const steps = await composeSession(me, 30);
    expect(steps.map((s) => s.kind)).toEqual(['lesson', 'story', 'speaking']);
    expect(name(steps[0])).toContain('Lesson two, the explanation');
    expect(steps[2]).toMatchObject({ titles: { en: 'Lesson one' }, href: '/learn/one#one-ex10' });
  });

  it('keeps to the lesson in progress after a finished one was opened again', async () => {
    await answer('one', TEN);
    await answer('three', [1]);
    await touchLesson(me, 'one');
    expect(await currentLesson(getDb(), me)).toMatchObject({ id: 'three' });
    await touchLesson(me, 'two'); // opened last, not finished
    expect(await currentLesson(getDb(), me)).toMatchObject({ id: 'two' });
  });

  it('asks for no speaking on a server that cannot check it', async () => {
    await answer('one', TEN);
    await answer('two', TEN.slice(0, 9));
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('STT_PROVIDER', '');
    vi.stubEnv('STT_BASE_URL', '');
    const steps = await composeSession(me, 30);
    vi.unstubAllEnvs();
    expect(steps.map((s) => s.kind)).toEqual(['lesson', 'story']);
    expect(steps[0].href).toContain('/learn/three'); // only the spoken one is left in lesson two
  });

  it('never plans more than the time asked for', async () => {
    for (const minutes of [10, 20, 30]) expect(await total(minutes)).toBeLessThanOrEqual(minutes);
    await due(50);
    for (const minutes of [10, 20, 30]) expect(await total(minutes)).toBeLessThanOrEqual(minutes);
    await answer('one', TEN);
    for (const minutes of [10, 20, 30]) expect(await total(minutes)).toBeLessThanOrEqual(minutes);
  });

  it('keeps a learner at B2, with a story, while C1 has lessons but no checkpoint', async () => {
    const db = getDb();
    const own = ['b2', 'c1-1', 'c1-2', 'c1-3', 'c1-4'];
    const step = async (kind: string) => (await composeSession(me)).find((s) => s.kind === kind)?.href;
    const story = () => step('story');
    const complete = (ids: string[]) => db.insert(lessonProgress).values(ids.map((lessonId) => ({ userId: me, lessonId, status: 'completed' as const })));
    try {
      await db.insert(modules).values([{ id: 'b2', tier: 'B2', title: 'B2', position: 0 }, { id: 'c1', tier: 'C1', title: 'C1', position: 0 }]);
      await db.insert(lessons).values(own.map((id, position) => ({ id, moduleId: id.slice(0, 2), position, title: id, status: 'reviewed' as const })));
      await db.insert(exercises).values(own.map((id) => ({ id: `${id}-ex1`, lessonId: id, position: 1, type: 'mcq', payload: {} })));
      await db.insert(assessments).values((['A1', 'B2'] as const).map((tier) => ({ id: tier, tier, title: tier })));
      await db.insert(stories).values({
        id: 'b2-story', title: 'T', titleEn: 'E', series: 'classics', level: 'B2', position: 4, minutes: 4,
        status: 'reviewed', contentVersion: 1, newWords: [], phrases: [], provenance: {}
      });

      await setSetting(me, 'placement', { level: 'B2', date: new Date().toISOString() });
      expect([await levelEstimate(me), await story()]).toEqual(['B2', '/read/b2-story']);
      await complete(['b2']);
      expect(await step('lesson')).toContain('/learn/c1-1'); // after B2 comes C1
      await complete(['c1-1', 'c1-2']);
      expect([await levelEstimate(me), await story()]).toEqual(['B2', '/read/b2-story']);

      me = (await getOrCreateUserByEmail(`compose-${randomUUID()}@example.com`)).id; // came here lesson by lesson
      await complete(['one', 'two', 'three', 'b2', 'c1-1', 'c1-2']);
      expect([await levelEstimate(me), await story()]).toEqual(['B2', '/read/b2-story']);

      await db.insert(assessments).values({ id: 'C1', tier: 'C1', title: 'C1' });
      expect(await levelEstimate(me)).toBe('C1');
    } finally {
      await db.delete(assessments);
      await db.delete(stories).where(eq(stories.id, 'b2-story'));
      await db.delete(lessonProgress).where(inArray(lessonProgress.lessonId, own));
      await db.delete(exercises).where(inArray(exercises.lessonId, own));
      await db.delete(lessons).where(inArray(lessons.id, own));
      await db.delete(modules).where(inArray(modules.id, ['b2', 'c1']));
    }
  });

  it('has nothing to offer when everything is done', async () => {
    await getDb().insert(lessonProgress).values(['one', 'two', 'three'].map((lessonId) => ({ userId: me, lessonId, status: 'completed' as const })));
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('STT_PROVIDER', '');
    await getDb().insert(userStoryProgress).values(['short', 'long', 'hard'].map((storyId) => ({ userId: me, storyId, status: 'finished' as const, finishedAt: new Date() })));
    expect(await composeSession(me)).toEqual([]);
    vi.unstubAllEnvs();
  });
});
