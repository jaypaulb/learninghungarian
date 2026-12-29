import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { sign } from '#lib/server/auth/signed-time.ts';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { attemptLog, userDaily } from '#lib/server/db/schema.ts';
import { exportUserData } from '#lib/server/db/user-data.ts';
import { addToDay, answerMs } from '#lib/server/habit/activity.ts';
import { recordAttempt } from '#lib/server/progress/record-attempt.ts';
import { POST } from '../../../routes/session/+server';
import { recordSession as record, union } from './daily';
import type { Segment } from '#lib/session/session.ts';

const MIN = 60_000;

it('joins stretches that overlap or touch', () => {
  expect(union([[5, 9], [0, 3], [3, 4], [6, 7], [8, 12]])).toEqual([[0, 4], [5, 12]]);
});

describe.skipIf(!process.env.DATABASE_URL)('recordSession', () => {
  let me: { id: string; email: string };
  beforeEach(async () => {
    me = await getOrCreateUserByEmail(`daily-${randomUUID()}@example.com`);
  });
  /** In a session that this server started long before. */
  const recordSession = (userId: string, segments: Segment[], now?: number) => record(userId, segments, 0, now);
  const NOON = Date.parse('2026-03-10T12:00:00Z');
  const at = (minute: number) => NOON + minute * MIN;
  const rows = () => getDb().select().from(userDaily).where(eq(userDaily.userId, me.id)).orderBy(asc(userDaily.day));
  /** An answer the server received at this minute. */
  const answered = (minute: number, source: 'review' | 'lesson', exerciseId?: string) =>
    getDb().transaction(async (tx) => {
      const when = new Date(at(minute));
      await tx.insert(attemptLog).values({ userId: me.id, eventId: randomUUID(), source, exerciseId, result: 'correct', occurredAt: when, receivedAt: when });
      await addToDay(tx, me.id, when, { activeMs: answerMs(source) }); // as logEvent does
    });

  it('records the start as a row with nothing in it, also when sent twice', async () => {
    await recordSession(me.id, [], NOON);
    await recordSession(me.id, [], NOON);
    expect(await rows()).toMatchObject([{ day: '2026-03-10', minutes: 0, reviews: 0, exercises: 0, stories: 0 }]);
  });

  it('adds each step, and nothing when the finish is sent again', async () => {
    await answered(1, 'review');
    await answered(5, 'lesson', 'x');
    await recordSession(me.id, [[at(0), at(2.5)]], at(2.5));
    const finish = () => recordSession(me.id, [[at(0), at(7.5)]], at(9));
    expect(await finish()).toEqual({ minutes: 7, reviews: 1, exercises: 1, stories: 0, words: 0 });
    expect(await finish()).toMatchObject({ minutes: 7, reviews: 1, exercises: 1 });
    expect(await rows()).toMatchObject([{ minutes: 7, reviews: 1, exercises: 1 }]);
  });

  it('counts two tabs at the same time once, also when they send at the same moment', async () => {
    await answered(3, 'review');
    await Promise.all([
      recordSession(me.id, [[at(0), at(6)]], at(10)),
      recordSession(me.id, [[at(0), at(6)]], at(10)),
      recordSession(me.id, [[at(0), at(6)], [at(4), at(6)]], at(10))
    ]);
    expect(await rows()).toMatchObject([{ minutes: 6, reviews: 1 }]);
    await recordSession(me.id, [[at(2), at(8)]], at(10));
    expect(await rows()).toMatchObject([{ minutes: 8, reviews: 1 }]);
  });

  it('never counts more than has passed: nothing in the future, and nothing before the last day', async () => {
    expect(await recordSession(me.id, [[at(-5), at(600)]], NOON)).toMatchObject({ minutes: 5 });
    expect(await recordSession(me.id, [[0, at(1)]], at(1))).toMatchObject({ minutes: 24 * 60 });
    expect((await rows()).map((r) => r.minutes)).toEqual([6]); // the older time is before what is counted already
  });

  it('counts nothing from before the server started the session', async () => {
    expect(await record(me.id, [[at(-600), at(0)]], at(-2), NOON)).toMatchObject({ minutes: 2 });
    expect(await rows()).toMatchObject([{ minutes: 2 }]);
  });

  describe('POST /session', () => {
    const DAY = 1440 * MIN;
    const post = async (user: { id: string }, body: object): Promise<{ start: string; summary: { minutes: number } }> => {
      const request = new Request('http://x/session', { method: 'POST', body: JSON.stringify(body) });
      return (await POST({ locals: { user }, request } as never)).json();
    };
    const aDay = () => [[Date.now() - DAY, Date.now()]];

    it('gives a new account that claims a day no more than the time since its start', async () => {
      const began = Date.now();
      await post(me, { segments: aDay() }); // never started
      const { start } = await post(me, { segments: [] });
      await new Promise((resolve) => setTimeout(resolve, 50));
      const { summary } = await post(me, { start, segments: aDay() });
      expect(summary.minutes).toBe(0);
      const total = (await rows()).reduce((sum, r) => sum + r.activeMs, 0);
      expect(total).toBeGreaterThanOrEqual(40);
      expect(total).toBeLessThanOrEqual(Date.now() - began);
    });

    it('takes no start that another account was given, or that was changed', async () => {
      const old = `${Date.now() - DAY}`;
      const other = await getOrCreateUserByEmail(`daily-${randomUUID()}@example.com`);
      const theirs = `${old}.${await sign(`session:${other.id}`, old)}`;
      expect((await post(other, { start: theirs, segments: aDay() })).summary.minutes).toBeGreaterThan(1430);
      for (const start of [theirs, `${old}.x`, 'x']) expect((await post(me, { start, segments: aDay() })).summary.minutes).toBe(0);
      expect((await rows()).every((r) => r.minutes === 0)).toBe(true);
    });
  });

  it('leaves out a time away and what was done in it', async () => {
    await answered(3, 'review');
    await answered(8, 'review');
    expect(await recordSession(me.id, [[at(0), at(2)], [at(7), at(9)]], at(9))).toMatchObject({ minutes: 4, reviews: 1 });
  });

  it('takes no time off a session for an answer given long before and only sent during it', async () => {
    await getDb().insert(attemptLog).values({ userId: me.id, eventId: randomUUID(), source: 'lesson', result: 'correct', occurredAt: new Date(at(-1500)), receivedAt: new Date(at(1)) });
    await recordSession(me.id, [[at(0), at(5)]], at(5));
    expect(await rows()).toMatchObject([{ minutes: 5 }]);
  });

  it('takes no time off a session that began at midnight for an answer of 23:59 delivered in it', async () => {
    const midnight = Date.parse('2026-03-11T00:00:00Z');
    await getDb().insert(attemptLog).values({ userId: me.id, eventId: randomUUID(), source: 'lesson', result: 'correct', occurredAt: new Date(midnight - MIN), receivedAt: new Date(midnight + MIN) });
    await recordSession(me.id, [[midnight, midnight + 5 * MIN]], midnight + 5 * MIN);
    expect(await rows()).toMatchObject([{ day: '2026-03-11', minutes: 5 }]);
  });

  it('counts an exercise tried again once, also after a break', async () => {
    await answered(1, 'lesson', 'x');
    await recordSession(me.id, [[at(0), at(2)]], at(2));
    await answered(4, 'lesson', 'x');
    await answered(5, 'lesson', 'y');
    expect(await recordSession(me.id, [[at(0), at(2)], [at(3), at(6)]], at(6))).toMatchObject({ exercises: 2 });
    expect(await rows()).toMatchObject([{ exercises: 2, minutes: 5 }]);
  });

  it('splits a session at midnight, and adds a second one to the day’s row', async () => {
    const midnight = Date.parse('2026-03-11T00:00:00Z');
    await recordSession(me.id, [[midnight - 10 * MIN, midnight + 5 * MIN]], midnight + 5 * MIN);
    await recordSession(me.id, [[midnight + 60 * MIN, midnight + 63 * MIN]], midnight + 63 * MIN);
    expect((await rows()).map((r) => [r.day, r.minutes])).toEqual([['2026-03-10', 10], ['2026-03-11', 8]]);
  });

  it('finds the words met through real answers, and is in the account export', async () => {
    const from = Date.now();
    await recordAttempt(me.id, 'a1-smoke-test-ex1', 'correct');
    const summary = await recordSession(me.id, [[from - 1000, Date.now()]]);
    expect(summary).toMatchObject({ exercises: 1, words: 1 });
    expect((await exportUserData(me)).daily).toEqual([expect.objectContaining({ exercises: 1, minutes: 1 })]);
  });
});
