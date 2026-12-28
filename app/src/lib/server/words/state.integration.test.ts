import { randomUUID } from 'node:crypto';
import { and, eq, inArray, like } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { getDb } from '$lib/server/db';
import { dictEntries, srsItems, userLemmaState, userSrsState } from '$lib/server/db/schema';
import { getOrCreateUserByEmail } from '$lib/server/auth/user-repo';
import { POST as deck } from '../../../routes/api/words/deck/+server';
import { POST as reveal } from '../../../routes/api/words/reveal/+server';
import { linkCourseWords } from './link';
import { knownEntryIds, markKnown, recordExposure, recordReveal, wordState } from './state';

describe.skipIf(!process.env.DATABASE_URL)('known words', { timeout: 60_000 }, () => {
  const made: number[] = [];
  const cards: string[] = [];
  // Words of this test's own, so that nothing else in the database has them.
  async function word(lemma = `zzw${randomUUID().replaceAll('-', '')}`, pos = 'noun') {
    const row = { lemma, lemmaPlain: lemma, pos, glosses: ['first', 'second'], glossesText: 'first second', sourceUrl: 'x' };
    const [added] = await getDb().insert(dictEntries).values(row).returning();
    made.push(added.id);
    cards.push(`dict:${added.id}`);
    return added;
  }
  const learner = async () => (await getOrCreateUserByEmail(`words-${randomUUID()}@example.com`)).id;
  const rows = (userId: string) => getDb().select().from(userLemmaState).where(eq(userLemmaState.userId, userId));
  const post = (handler: unknown, userId: string | null, body: unknown) =>
    (handler as (e: unknown) => Promise<Response>)({
      locals: { user: userId && { id: userId } },
      request: new Request('http://x', { method: 'POST', body: JSON.stringify(body) })
    });

  afterAll(async () => {
    const db = getDb();
    await db.delete(userSrsState).where(inArray(userSrsState.srsItemId, cards));
    await db.delete(srsItems).where(inArray(srsItems.id, cards));
    await db.delete(userLemmaState).where(inArray(userLemmaState.entryId, made));
    await db.delete(dictEntries).where(inArray(dictEntries.id, made));
  });

  it('a reveal starts the count of exposures again, for that sense only', async () => {
    const [user, w] = [await learner(), await word()];
    await recordExposure(user, w.id);
    await recordExposure(user, w.id);
    await recordExposure(user, w.id, 'second');
    await recordReveal(user, w.id);
    const by = Object.fromEntries((await rows(user)).map((r) => [r.senseKey, r]));
    expect(by['']).toMatchObject({ exposures: 0, reveals: 1 });
    expect(by.second).toMatchObject({ exposures: 1, reveals: 0 });
  });

  it('stores a sense key lower-cased, with single spaces', async () => {
    const [user, w] = [await learner(), await word()];
    await post(reveal, user, { entryId: w.id, senseKey: '  A  House ' });
    expect((await rows(user))[0].senseKey).toBe('a house');
  });

  it('knows marked words and words reviewed far enough ahead, never words only met', async () => {
    const user = await learner();
    const [marked, reviewed, soon, met] = [await word(), await word(), await word(), await word()];
    for (let i = 0; i < 30; i++) await recordExposure(user, met.id);
    await markKnown(user, marked.id, true);
    for (const [w, intervalDays] of [[reviewed, 21], [soon, 20.9]] as const) {
      await post(deck, user, { entryId: w.id });
      await getDb().update(userSrsState).set({ intervalDays }).where(and(eq(userSrsState.userId, user), eq(userSrsState.srsItemId, `dict:${w.id}`)));
    }
    expect(await knownEntryIds(user)).toEqual(new Set([marked.id, reviewed.id]));
    expect(await knownEntryIds(await learner())).toEqual(new Set());

    await getDb().update(dictEntries).set({ retiredAt: new Date() }).where(eq(dictEntries.id, reviewed.id));
    await markKnown(user, marked.id, false);
    expect(await knownEntryIds(user)).toEqual(new Set());
  });

  it('adds a word to the deck once, due now, with its first meaning', async () => {
    const [user, w] = [await learner(), await word()];
    await post(deck, user, { entryId: w.id });
    const read = () => getDb().select().from(userSrsState).where(eq(userSrsState.userId, user));
    const first = await read();
    await post(deck, user, { entryId: w.id });
    expect(await read()).toEqual(first);
    expect(first).toHaveLength(1);
    expect(first[0].dueAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    const [item] = await getDb().select().from(srsItems).where(like(srsItems.id, `dict:${w.id}`));
    expect(item).toMatchObject({ kind: 'vocab', entryId: w.id, payload: { front: w.lemma, back: 'first' } });
    expect(await wordState(user, w.id)).toEqual({ marked: false, inReview: true });
  });

  it('refuses a visitor, a bad id, a retired word and a bad sense key', async () => {
    const [user, w] = [await learner(), await word()];
    await expect(post(deck, null, { entryId: w.id })).rejects.toMatchObject({ status: 401 });
    for (const entryId of [undefined, '1', 1.5, 0, 2 ** 31]) await expect(post(deck, user, { entryId })).rejects.toMatchObject({ status: 400 });
    for (const senseKey of [1, 'a\u0000', '\ud800', 'x'.repeat(201)])
      await expect(post(reveal, user, { entryId: w.id, senseKey })).rejects.toMatchObject({ status: 400 });
    await getDb().update(dictEntries).set({ retiredAt: new Date() }).where(eq(dictEntries.id, w.id));
    await expect(post(deck, user, { entryId: w.id })).rejects.toMatchObject({ status: 404 });
    expect(await rows(user)).toEqual([]);
  });

  it('links a course card to the one word its front surely is', async () => {
    const [sure, twice] = [await word(), await word()];
    await word(twice.lemma, 'verb');
    const card = async (front: string) => {
      const id = `vocab:zz-${randomUUID()}`;
      cards.push(id);
      await getDb().insert(srsItems).values({ id, kind: 'vocab', payload: { front, back: 'x' } });
      return id;
    };
    const ids = [await card(sure.lemma), await card(twice.lemma), await card('zz nothing here')];
    await linkCourseWords();
    const linked = await getDb().select().from(srsItems).where(inArray(srsItems.id, ids));
    expect(new Map(linked.map((i) => [i.id, i.entryId]))).toEqual(new Map([[ids[0], sure.id], [ids[1], null], [ids[2], null]]));
  });
});
