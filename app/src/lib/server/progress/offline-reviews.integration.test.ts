import { describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { reviewLog, userSrsState } from '#lib/server/db/schema.ts';
import { schedule, NEW_CARD } from '#lib/engine/scheduler.ts';
import { dueOffline } from '#lib/engine/offline-reviews.ts';
import { POST } from '../../../routes/api/review/+server';
import { reviewQueue } from './review-queue';

vi.mock('#lib/features.ts', async (original) => ({ ...await original<typeof import('#lib/features.ts')>(), OFFLINE_REVIEWS: true }));

const day = 864e5;
const key = { srsItemId: 'vocab:szia', skill: 'reading', modality: 'text', direction: 'production' };

const mine = (id: string) => eq(userSrsState.userId, id);

async function learner() {
  const { id } = await getOrCreateUserByEmail(`reviews-${crypto.randomUUID()}@example.com`);
  await getDb().insert(userSrsState).values({ ...key, userId: id, scheduler: 'fsrs', ...NEW_CARD });
  return id;
}

function grade(accountId: string, result: 'wrong' | 'correct', at: number) {
  const eventId = crypto.randomUUID();
  const body = { ...key, accountId, eventId, occurredAt: new Date(at).toISOString(), result };
  return { eventId, accountId, at, body, url: '/api/review' };
}

const send = ({ accountId, body }: ReturnType<typeof grade>) => POST({
  locals: { user: { id: accountId } },
  request: new Request('http://localhost/api/review', { method: 'POST', body: JSON.stringify(body) })
} as unknown as Parameters<typeof POST>[0]);

describe.skipIf(!process.env.DATABASE_URL)('offline reviews', () => {
  it.each(['offline', 'online'])('replays an offline grade before a later %s grade even when it arrives last, twice', async (mode) => {
    const id = await learner();
    const now = Date.now();
    const first = grade(id, 'wrong', now - 3 * day);
    const second = grade(id, 'correct', now - day);
    const phone = (await reviewQueue(id)).cards;
    const laptop = (await reviewQueue(id)).cards;
    expect(dueOffline(phone, [first], new Date(first.at))[0].state?.lapses).toBe(1);
    if (mode === 'offline') expect(dueOffline(laptop, [second], new Date(second.at))).toEqual([]);
    await send(second);
    await send(first);
    await send(first);

    const earlier = schedule(NEW_CARD, 1, new Date(first.at));
    const expected = schedule(earlier.card, 3, new Date(second.at));
    const [actual] = await getDb().select().from(userSrsState).where(mine(id));
    expect(actual).toMatchObject({ ...expected.card, stability: expect.closeTo(expected.card.stability, 5),
      difficulty: expect.closeTo(expected.card.difficulty, 5), dueAt: expected.dueAt });
    expect(await getDb().select().from(reviewLog).where(eq(reviewLog.userId, id)).orderBy(reviewLog.reviewedAt))
      .toMatchObject([{ rating: 1, elapsedDays: null }, { rating: 3, elapsedDays: 2, scheduledDays: expected.card.intervalDays }]);
  });

  it('keeps a clock one day ahead from scheduling a review in the future', async () => {
    const id = await learner();
    const now = Date.now();
    await send(grade(id, 'wrong', now + day));
    const [card] = await getDb().select().from(userSrsState).where(mine(id));
    expect(card.dueAt.getTime()).toBeGreaterThanOrEqual(now);
    expect(card.dueAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('never restores a card set aside or deleted after the download', async () => {
    const id = await learner();
    const answer = grade(id, 'correct', Date.now());
    await getDb().update(userSrsState).set({ suspendedAt: new Date() }).where(mine(id));
    expect(await (await send(answer)).json()).toMatchObject({ setAside: true });
    expect(await getDb().select().from(userSrsState).where(mine(id))).toMatchObject([{ reps: 0, suspendedAt: expect.any(Date) }]);
    await getDb().delete(userSrsState).where(mine(id));
    await expect(send(grade(id, 'wrong', answer.at))).rejects.toMatchObject({ status: 404 });
    expect(await getDb().select().from(userSrsState).where(mine(id))).toEqual([]);
    expect(await getDb().select().from(reviewLog).where(eq(reviewLog.userId, id))).toEqual([]);
  });
});
