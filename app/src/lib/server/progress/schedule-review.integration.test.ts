import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { exerciseSrsItems, reviewLog, userSrsState } from '$lib/server/db/schema';
import { exportUserData } from '$lib/server/db/user-data';
import { getOrCreateUserByEmail } from '$lib/server/auth/user-repo';
import { dueSrsItems, recordAttempt } from './record-attempt';
import { scheduleReview } from './schedule-review';
import { POST } from '../../../routes/api/review/+server';

vi.mock('./schedule-review', async (original) => {
  const real = await original<typeof import('./schedule-review')>();
  return { ...real, scheduleReview: vi.fn(real.scheduleReview) };
});

const DAY = 864e5;
const EX = 'a1-smoke-test-ex1'; // fill_blank, linked to vocab:szia
const KEY = { skill: 'reading', modality: 'text', direction: 'production' };

// What SM-2 left behind: ease, interval, reps, lapses, and days until due.
const OLD = {
  new: { ease: 2.5, intervalDays: 0, reps: 0, lapses: 0, due: -0.1 },
  learning: { ease: 2.6, intervalDays: 1, reps: 1, lapses: 0, due: 0.5 },
  mature: { ease: 2.7, intervalDays: 97.3, reps: 6, lapses: 0, due: 40 },
  lapsed: { ease: 1.9, intervalDays: 0, reps: 0, lapses: 3, due: -2 },
  overdue: { ease: 2.36, intervalDays: 15.6, reps: 3, lapses: 1, due: -20 }
};
type Name = keyof typeof OLD;
const NAMES = Object.keys(OLD) as Name[];

describe.skipIf(!process.env.DATABASE_URL)('scheduleReview', () => {
  const item = {} as Record<Name, string>;
  const newUser = async () => (await getOrCreateUserByEmail(`fsrs-${randomUUID()}@example.com`)).id;
  const cards = (userId: string) =>
    getDb().select().from(userSrsState).where(eq(userSrsState.userId, userId)).orderBy(asc(userSrsState.srsItemId));
  const card = async (userId: string, srsItemId: string) => (await cards(userId)).find((c) => c.srsItemId === srsItemId)!;
  const log = (userId: string) =>
    getDb().select().from(reviewLog).where(eq(reviewLog.userId, userId)).orderBy(asc(reviewLog.id));

  /** A learner as they are on the day of release. */
  async function oldLearner() {
    const userId = await newUser();
    await getDb()
      .insert(userSrsState)
      .values(
        NAMES.map((name) => {
          const { due, ...row } = OLD[name];
          return { userId, srsItemId: item[name], ...KEY, ...row, dueAt: new Date(Date.now() + due * DAY) };
        })
      );
    return userId;
  }

  const grade = (userId: string, body: Record<string, unknown>) =>
    POST({
      locals: { user: { id: userId } },
      request: new Request('http://localhost/api/review', { method: 'POST', body: JSON.stringify({ ...KEY, ...body }) })
    } as unknown as Parameters<typeof POST>[0]);

  beforeAll(async () => {
    // Cards of the course only: other test files add temporary cards, and delete them, while this one runs.
    const items = await getDb()
      .selectDistinct({ id: exerciseSrsItems.srsItemId })
      .from(exerciseSrsItems)
      .orderBy(asc(exerciseSrsItems.srsItemId))
      .limit(NAMES.length);
    NAMES.forEach((name, i) => (item[name] = items[i].id));
  });

  it('leaves an old queue as it was until a card is reviewed', async () => {
    const userId = await oldLearner();
    const before = await cards(userId);
    expect(before.every((c) => c.scheduler === 'sm2' && c.stability === null)).toBe(true);
    const due = (await dueSrsItems(userId)).rows.map((r) => r.srs_item_id);
    expect(due).toEqual([item.overdue, item.lapsed, item.new]);
    await dueSrsItems(userId);
    expect(await cards(userId)).toEqual(before);
  });

  it.each(NAMES)('converts an old %s card on its first review, and no other card', async (name) => {
    const userId = await oldLearner();
    const before = await cards(userId);
    const old = before.find((c) => c.srsItemId === item[name])!;
    const start = Date.now();
    expect((await grade(userId, { srsItemId: item[name], result: 'correct' })).status).toBe(200);

    const after = await card(userId, item[name]);
    expect(after).toMatchObject({ scheduler: 'fsrs', fsrsState: 2, reps: old.reps + 1, lapses: old.lapses, ease: old.ease });
    expect(after.intervalDays).toBeGreaterThanOrEqual(1);
    if (old.dueAt.getTime() <= start) expect(after.intervalDays).toBeGreaterThanOrEqual(old.intervalDays);
    expect(after.dueAt.getTime() - after.lastReviewAt!.getTime()).toBe(after.intervalDays * DAY);
    expect(after.lastReviewAt!.getTime()).toBeGreaterThanOrEqual(start - 1000);

    // The history shows the old due date was used as it stood: last review = due date - interval.
    const [entry, ...more] = await log(userId);
    expect(more).toEqual([]);
    expect(entry).toMatchObject({ ...KEY, srsItemId: item[name], rating: 3, scheduledDays: after.intervalDays });
    if (name === 'new') expect(entry.elapsedDays).toBeNull();
    else expect(entry.elapsedDays).toBeCloseTo(OLD[name].intervalDays - OLD[name].due, 1);

    const others = (rows: typeof before) => rows.filter((c) => c.srsItemId !== item[name]);
    expect(others(await cards(userId))).toEqual(others(before));
  });

  it('converts once: the second review goes on from the FSRS state', async () => {
    const userId = await oldLearner();
    await grade(userId, { srsItemId: item.overdue, result: 'correct' });
    const first = await card(userId, item.overdue);
    await grade(userId, { srsItemId: item.overdue, result: 'correct' });
    const second = await card(userId, item.overdue);
    // Converting again would put stability back to the interval, a whole number.
    expect(first.stability! % 1).not.toBe(0);
    expect(second.stability).toBeCloseTo(first.stability!, 3); // the same day: nothing to gain
    expect(second.reps).toBe(first.reps + 1);
  });

  it('counts both of two different answers that arrive together on an old card', async () => {
    const userId = await oldLearner();
    await Promise.all([1, 2].map(() => grade(userId, { srsItemId: item.mature, result: 'correct', eventId: randomUUID() })));
    expect((await card(userId, item.mature)).reps).toBe(OLD.mature.reps + 2);
    expect(await log(userId)).toHaveLength(2);
  });

  it('moves a card once for a repeated event', async () => {
    const userId = await oldLearner();
    const eventId = randomUUID();
    const body = { srsItemId: item.overdue, result: 'correct', eventId };
    await grade(userId, body);
    const once = await cards(userId);
    await Promise.all([grade(userId, body), grade(userId, { ...body, result: 'wrong' })]);
    expect(await cards(userId)).toEqual(once);
    expect(await log(userId)).toHaveLength(1);

    // Also without the answer log in front of it.
    const again = [userId, item.overdue, KEY, 1, eventId, new Date()] as const;
    await getDb().transaction((tx) => scheduleReview(tx, ...again));
    expect(await cards(userId)).toEqual(once);
    expect(await log(userId)).toHaveLength(1);
  });

  it('is what lessons and the review page both use', async () => {
    const userId = await newUser();
    vi.mocked(scheduleReview).mockClear();
    const [lesson, review] = [randomUUID(), randomUUID()];
    await recordAttempt(userId, EX, 'accent', { eventId: lesson, selfGraded: 'easy' }); // not a card: ignored
    await grade(userId, { srsItemId: 'vocab:szia', result: 'correct', selfGraded: 'easy', eventId: review });
    const at = expect.any(Date);
    expect(vi.mocked(scheduleReview).mock.calls.map((call) => call.slice(1))).toEqual([
      [userId, 'vocab:szia', KEY, 2, lesson, at],
      [userId, 'vocab:szia', KEY, 4, review, at]
    ]);
  });

  it('refuses a card the learner does not have', async () => {
    const userId = await oldLearner();
    await expect(grade(userId, { srsItemId: item.new, modality: 'audio', result: 'correct' })).rejects.toMatchObject({ status: 404 });
    expect(await log(userId)).toEqual([]);
  });

  it('logs every card of an exercise that practises several items', async () => {
    const userId = await newUser();
    const { id, n } = (
      await getDb().execute<{ id: string; n: number }>(
        sql`SELECT x.exercise_id AS id, count(*)::int AS n FROM exercise_srs_items x
            JOIN exercises e ON e.id = x.exercise_id WHERE e.lesson_id IS NOT NULL
            GROUP BY 1 HAVING count(*) > 1 LIMIT 1`
      )
    ).rows[0];
    const eventId = randomUUID();
    await recordAttempt(userId, id, 'correct', { eventId });
    await recordAttempt(userId, id, 'correct', { eventId });
    expect((await log(userId)).map((l) => l.eventId)).toEqual(Array(n).fill(eventId));
    expect((await cards(userId)).map((c) => c.reps)).toEqual(Array(n).fill(1));
  });

  it('files listening under audio and leaves the old mixed row alone', async () => {
    const { id, srs, skill } = (
      await getDb().execute<{ id: string; srs: string; skill: string }>(
        sql`SELECT e.id, x.srs_item_id AS srs, l.skill_tags->>0 AS skill FROM exercises e
            JOIN exercise_srs_items x ON x.exercise_id = e.id JOIN lessons l ON l.id = e.lesson_id
            JOIN srs_items s ON s.id = x.srs_item_id
            WHERE e.type = 'listening' AND s.payload ? 'audioUrl' LIMIT 1`
      )
    ).rows[0];
    const userId = await newUser();
    const old = { userId, srsItemId: srs, skill, modality: 'text', direction: 'production', intervalDays: 6, reps: 2 };
    await getDb().insert(userSrsState).values(old);
    const [before] = await cards(userId);
    await recordAttempt(userId, id, 'correct');
    const rows = (await cards(userId)).filter((c) => c.srsItemId === srs);
    expect(rows).toHaveLength(2);
    expect(rows.find((c) => c.modality === 'text')).toEqual(before);
    expect(rows.find((c) => c.modality === 'audio')).toMatchObject({ skill, direction: 'production', scheduler: 'fsrs', reps: 1 });
  });

  it('makes an audio card only for an item that has audio', async () => {
    const userId = await newUser();
    await recordAttempt(userId, 'b2-passive-impersonal-ex9', 'correct'); // listening, a grammar item
    await recordAttempt(userId, 'b2-passive-impersonal-ex10', 'correct'); // speaking, a word and a grammar item
    expect((await cards(userId)).map((c) => [c.srsItemId, c.modality]).sort()).toEqual([
      ['grammar:nem-lehet-infinitive', 'text'],
      ['grammar:va-ve-state', 'text'],
      ['vocab:zarva', 'audio']
    ]);
  });

  it('can be rolled back with the SQL in the runbook', async () => {
    const section = readFileSync('../docs/runbooks/hal-deploy.md', 'utf8').split('### Rolling back the FSRS release')[1];
    const statements = section.match(/<<'SQL'\nBEGIN;\n([\s\S]*?)COMMIT;\nSQL\n/)![1];

    const userId = await oldLearner();
    await grade(userId, { srsItemId: item.overdue, result: 'correct' });
    await recordAttempt(userId, 'a1-smoke-test-ex3', 'correct'); // a recognition card
    await recordAttempt(userId, 'b2-passive-impersonal-ex10', 'wrong'); // vocab:zarva has an audio card only
    const alone = await card(userId, 'vocab:zarva');
    const sibling = { ...alone, srsItemId: item.mature, ...KEY, modality: 'audio' };
    await getDb().insert(userSrsState).values(sibling); // beside an old text card
    const before = await cards(userId);

    // In a transaction that is undone: the statements are for every learner, also those of other tests.
    const undo = new Error('undo');
    await getDb()
      .transaction(async (tx) => {
        const read = () =>
          tx.select().from(userSrsState).where(eq(userSrsState.userId, userId)).orderBy(asc(userSrsState.srsItemId));
        const cleared = { modality: 'text', scheduler: 'sm2', stability: null, difficulty: null, fsrsState: null, lastReviewAt: null };
        const expected = before
          .filter((c) => !(c.srsItemId === item.mature && c.modality === 'audio'))
          .map((c) => ({ ...c, ...cleared }));
        // The runbook stops the site first. Here other test files are still adding cards, so they wait.
        await tx.execute(sql`LOCK TABLE user_srs_state IN SHARE ROW EXCLUSIVE MODE`);
        await tx.execute(sql.raw(statements));
        expect(await read()).toEqual(expected);
        await tx.execute(sql.raw(statements)); // again
        expect(await read()).toEqual(expected);
        throw undo;
      })
      .catch((e) => {
        if (e !== undo) throw e;
      });
  });

  it('is exported in the order of the reviews', async () => {
    const userId = await newUser();
    const eventIds = Array.from({ length: 12 }, () => randomUUID());
    for (const eventId of eventIds) await recordAttempt(userId, EX, 'correct', { eventId });
    const sections = await exportUserData({ id: userId, email: 'nobody@example.com' });
    for (const log of ['reviewLog', 'attemptLog']) {
      expect((sections[log] as { eventId: string }[]).map((r) => r.eventId)).toEqual(eventIds);
    }
  });

  it('never goes back in time for an answer that arrives late', async () => {
    const userId = await newUser();
    const now = Date.now();
    await recordAttempt(userId, EX, 'correct', { occurredAt: new Date(now - DAY) });
    const [first] = await cards(userId);
    await recordAttempt(userId, EX, 'correct', { occurredAt: new Date(now - 5 * DAY) });
    const [second] = await cards(userId);
    expect(second.reps).toBe(2);
    expect(second.lastReviewAt).toEqual(first.lastReviewAt);
    expect(second.dueAt.getTime()).toBeGreaterThanOrEqual(first.dueAt.getTime());
    // The history keeps the time that was sent.
    expect((await log(userId))[1].reviewedAt).toEqual(new Date(now - 5 * DAY));
  });
});
