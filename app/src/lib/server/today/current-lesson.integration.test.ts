import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { exercises, lessonProgress, lessons, modules } from '#lib/server/db/schema.ts';
import { savePlacement } from '#lib/server/placement.ts';
import { recordAttempt, touchLesson } from '#lib/server/progress/record-attempt.ts';
import { composeSession } from './compose';
import { currentLesson } from './current-lesson';

describe.skipIf(!process.env.DATABASE_URL)('the next lesson and the starting point', { timeout: 30_000 }, () => {
  useOwnDatabase('nextlesson'); // the choice depends on every lesson there is

  let me: string;

  beforeAll(async () => {
    const db = getDb();
    await db.insert(modules).values([
      { id: 'a', tier: 'A1', title: 'A', position: 1 },
      { id: 'b', tier: 'B1', title: 'B', position: 1 }
    ]);
    for (const [moduleId, id, position] of [['a', 'a-one', 1], ['a', 'a-two', 2], ['b', 'b-one', 1], ['b', 'b-two', 2]] as const) {
      await db.insert(lessons).values({ id, moduleId, position, title: id, status: 'reviewed' });
      await db.insert(exercises).values({ id: `${id}-ex1`, lessonId: id, position: 1, type: 'mcq', payload: {} });
    }
  });
  beforeEach(async () => {
    me = (await getOrCreateUserByEmail(`next-${randomUUID()}@example.com`)).id;
  });

  const current = async () => (await currentLesson(getDb(), me))?.id ?? null;
  const planned = async () => (await composeSession(me)).find((s) => s.kind === 'lesson')?.href.split(/[/?]/)[2] ?? null;
  const finish = async (id: string) => {
    await touchLesson(me, id);
    await recordAttempt(me, `${id}-ex1`, 'correct');
  };
  const both = async () => [await current(), await planned()];

  it('starts a learner without a placement result at the first lesson of the course', async () => {
    expect(await both()).toEqual(['a-one', 'a-one']);
    await finish('a-one');
    expect(await both()).toEqual(['a-two', 'a-two']);
  });

  it('starts a learner placed at B1 there, and goes on from it', async () => {
    await savePlacement(me, 'B1');
    expect(await both()).toEqual(['b-one', 'b-one']);
    await finish('b-one');
    expect(await both()).toEqual(['b-two', 'b-two']);
  });

  it('goes on with an earlier lesson only while the learner is in it', async () => {
    await savePlacement(me, 'B1');
    await touchLesson(me, 'a-two');
    expect(await both()).toEqual(['a-two', 'a-two']);
    await finish('a-two');
    expect(await both()).toEqual(['b-one', 'b-one']);
  });

  it('does not go back to a lesson left open before the test', async () => {
    await touchLesson(me, 'a-one');
    await getDb().update(lessonProgress).set({ lastVisitedAt: new Date(Date.now() - 1000) }); // not in the test's own millisecond
    await savePlacement(me, 'B1');
    expect(await both()).toEqual(['b-one', 'b-one']);
  });

  it('does not go back to an earlier lesson left part done', async () => {
    await savePlacement(me, 'B1');
    await touchLesson(me, 'a-one');
    await getDb().update(lessonProgress).set({ firstAccuracy: 1 }); // answered in, not finished
    await finish('b-one');
    expect(await both()).toEqual(['b-two', 'b-two']);
  });

  it('offers no lesson, rather than an earlier one, when all from the starting point are finished', async () => {
    await savePlacement(me, 'B1');
    await finish('b-one');
    await finish('b-two');
    expect(await both()).toEqual([null, null]);
  });
});
