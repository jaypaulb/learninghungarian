import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { dictEntries, dictMeta, srsItems, userLemmaState, userSrsState } from '#lib/server/db/schema.ts';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { POST as deck } from '../../../routes/api/words/deck/+server';
import { POST as reveal } from '../../../routes/api/words/reveal/+server';
import { linkCourseWords } from './link';
import { knownEntryIds, markKnown, recordExposure, recordReveal, wordStates } from './state';

describe.skipIf(!process.env.DATABASE_URL)('known words', { timeout: 60_000 }, () => {
  useOwnDatabase('words'); // the linking pass reads and changes every card, and needs an empty dictionary
  async function word(lemma = `zzw${randomUUID().replaceAll('-', '')}`, pos = 'noun') {
    const row = { lemma, lemmaPlain: lemma, pos, glosses: ['first', 'second'], glossesText: 'first second', sourceUrl: 'x' };
    const [added] = await getDb().insert(dictEntries).values(row).returning();
    return added;
  }
  const learner = async () => (await getOrCreateUserByEmail(`words-${randomUUID()}@example.com`)).id;
  const rows = (userId: string) => getDb().select().from(userLemmaState).where(eq(userLemmaState.userId, userId));
  const post = (handler: unknown, userId: string | null, body: unknown) =>
    (handler as (e: unknown) => Promise<Response>)({
      locals: { user: userId && { id: userId } },
      request: new Request('http://x', { method: 'POST', body: JSON.stringify(body) })
    });

  const card = async (front: string, entryId: number | null = null) => {
    const id = `vocab:${randomUUID()}`;
    await getDb().insert(srsItems).values({ id, kind: 'vocab', payload: { front, back: 'x' }, entryId });
    return id;
  };
  const links = async (ids: string[]) => {
    const found = await getDb().select().from(srsItems).where(inArray(srsItems.id, ids));
    return ids.map((id) => found.find((i) => i.id === id)!.entryId);
  };

  // First: the database is still without a dictionary.
  it('does nothing with an empty dictionary', async () => {
    const id = await card('ház');
    expect(await linkCourseWords()).toBe(0);
    expect(await links([id])).toEqual([null]);
    // What the importer leaves, so that a look-up can be certain.
    await getDb().insert(dictMeta).values({ source: 'wiktionary-hu', revision: 'v5 sha256:test', entries: 0, forms: 0 });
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

  it('counts a look that is sent again once', async () => {
    const [user, w] = [await learner(), await word()];
    const look = { entryId: w.id, eventId: randomUUID() };
    await post(reveal, user, look);
    await recordExposure(user, w.id);
    await post(reveal, user, look);
    expect((await rows(user))[0]).toMatchObject({ reveals: 1, exposures: 1 });
    await post(reveal, user, { ...look, eventId: randomUUID() });
    expect((await rows(user))[0]).toMatchObject({ reveals: 2, exposures: 0 });
    await expect(post(reveal, user, { ...look, eventId: 'x' })).rejects.toMatchObject({ status: 400 });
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
    const [item] = await getDb().select().from(srsItems).where(eq(srsItems.id, `dict:${w.id}`));
    expect(item).toMatchObject({ kind: 'vocab', entryId: w.id, payload: { front: w.lemma, back: 'first' } });
    expect(await wordStates(user, [w.id])).toEqual({ [w.id]: { marked: false, inReview: true } });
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

  it('links a course card to the one word its front surely is, and clears a link no longer sure', async () => {
    const [sure, twice] = [await word(), await word()];
    await word(twice.lemma, 'verb');
    const ids = [await card(sure.lemma), await card(twice.lemma, twice.id), await card('zz nothing here')];
    await linkCourseWords();
    expect(await links(ids)).toEqual([sure.id, null, null]);

    // A later dictionary import gives the spelling a second reading.
    await word(sure.lemma, 'verb');
    await linkCourseWords();
    expect(await links(ids)).toEqual([null, null, null]);
  });

  it('ends with the same links when two passes run at once, and leaves dict: cards alone', async () => {
    const [user, chosen, sure] = [await learner(), await word(), await word()];
    await word(chosen.lemma, 'verb');
    await post(deck, user, { entryId: chosen.id });
    const ids = [await card(sure.lemma), `dict:${chosen.id}`];
    await Promise.all([linkCourseWords(), linkCourseWords()]);
    expect(await links(ids)).toEqual([sure.id, chosen.id]);
  });
});
