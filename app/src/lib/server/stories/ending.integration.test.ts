import { randomUUID } from 'node:crypto';
import { eq, like } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { StoryToken } from '#lib/engine/story.ts';
import { deleteUserById, getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { dictEntries, exercises, srsItems, stories, storyLemmas, storySentences, userSrsState } from '#lib/server/db/schema.ts';
import { exportUserData } from '#lib/server/db/user-data.ts';
import { dueSrsItems } from '#lib/server/progress/record-attempt.ts';
import { addToDeck, MAX_DECK_WORDS } from '#lib/server/words/state.ts';
import { POST } from '../../../routes/read/[storyId]/review/+server';
import { storyEnding } from './ending';

describe.skipIf(!process.env.DATABASE_URL)('what follows a story', { timeout: 60_000 }, () => {
  useOwnDatabase('story_ending'); // empties the tables it uses

  const S = 'story-ending';
  const phrase = (n: number) => `phrase:${S}:${n}`;
  const tokens: StoryToken[] = [
    { t: 'kávét', g: 'coffee (object)', lemma: 'kávé' },
    { t: 'Alma', g: 'apple', lemma: 'alma' },
    { t: 'házat', g: 'house (object)', lemma: 'ház' },
    { t: 'kér', g: 'asks for', lemma: 'kér' }
  ];
  const entries: Record<string, typeof dictEntries.$inferSelect> = {};
  const learner = () => getOrCreateUserByEmail(`ending-${randomUUID()}@example.com`);
  const cards = async (userId: string) =>
    (await getDb().select({ id: userSrsState.srsItemId }).from(userSrsState).where(eq(userSrsState.userId, userId))).map((r) => r.id).sort();
  const add = (userId: string | null, body: unknown = {}, storyId = S) =>
    (POST as unknown as (e: unknown) => Promise<Response>)({
      locals: { user: userId && { id: userId } },
      params: { storyId },
      request: new Request('http://x', { method: 'POST', body: JSON.stringify(body) })
    });
  const lessonCard = { skill: 'reading', modality: 'text', direction: 'recognition' };

  beforeEach(async () => {
    const db = getDb();
    for (const table of [userSrsState, exercises, stories, srsItems, dictEntries]) await db.delete(table);
    const words: [string, string[], Date | null][] = [['kávé', ['coffee, the drink'], null], ['ház', ['house'], new Date()], ['kér', [], null]];
    for (const [lemma, glosses, retiredAt] of words) {
      const row = { lemma, lemmaPlain: lemma, pos: 'noun', glosses, glossesText: glosses.join(), sourceUrl: 'x', retiredAt };
      [entries[lemma]] = await db.insert(dictEntries).values(row).returning();
    }
    await db.insert(stories).values({
      id: S, title: 'T', titleEn: 'T', level: 'A1', series: 'single', position: 0, status: 'reviewed', contentVersion: 1, minutes: 1,
      newWords: ['kávé', 'alma', 'ház', 'kér'], phrases: [{ n: 2, hu: 'Egy', en: 'One' }, { n: 1, hu: 'Két', en: 'Two' }], provenance: {}
    });
    await db.insert(storySentences).values({ storyId: S, position: 0, sid: 's1', hu: 'x', en: 'x', tokens });
    await db.insert(storyLemmas).values(Object.values(entries).map((e) => ({ storyId: S, entryId: e.id, occurrences: 1 })));
    await db.insert(srsItems).values([
      { id: phrase(1), kind: 'phrase', payload: { front: 'Két', back: 'Two', audioUrl: '/audio/f/x.mp3' } },
      { id: phrase(2), kind: 'phrase', payload: { front: 'Egy', back: 'One' } }
    ]);
    await db.insert(exercises).values([
      { id: `${S}:q2`, storyId: S, position: 1, type: 'mcq', payload: {} },
      { id: `${S}:q1`, storyId: S, position: 0, type: 'mcq', payload: {} },
      { id: `${S}:old`, storyId: S, position: 2, type: 'mcq', payload: {}, retiredAt: new Date() }
    ]);
  });

  it('gives the current questions in order, each word with the English of its card, and each phrase its own card', async () => {
    const ending = (await storyEnding(S))!;
    expect(ending.questions.map((q) => q.id)).toEqual([`${S}:q1`, `${S}:q2`]);
    expect(ending.words).toEqual([
      { hu: 'kávé', en: 'coffee, the drink', cardId: `dict:${entries.kávé.id}`, inReview: false },
      { hu: 'alma', en: 'apple', cardId: null, inReview: false }, // not in the dictionary
      { hu: 'ház', en: null, cardId: null, inReview: false }, // retired, and the story only has an inflected form
      { hu: 'kér', en: 'asks for', cardId: null, inReview: false } // the dictionary has no meaning
    ]);
    expect(ending.phrases.map((p) => [p.hu, p.cardId])).toEqual([['Egy', phrase(2)], ['Két', phrase(1)]]);
  });

  it('adds all once, however often and fast it is pressed; the cards are exported, and go with the account', async () => {
    const [me, other] = [await learner(), await learner()];
    const all = [`dict:${entries.kávé.id}`, phrase(1), phrase(2)].sort();
    await Promise.all([add(me.id), add(me.id), add(me.id, { cardId: phrase(1) }), addToDeck(me.id, entries.kávé)]);
    expect(await cards(me.id)).toEqual(all);
    const before = (await exportUserData(me)).srs as { srsItemId: string }[];
    expect(before.map((c) => c.srsItemId).sort()).toEqual(all);
    await add(me.id);
    expect((await exportUserData(me)).srs).toEqual(before);
    const ending = (await storyEnding(S, me.id))!;
    expect([...ending.words, ...ending.phrases].map((i) => i.inReview)).toEqual([true, false, false, false, true, true]);
    expect((await storyEnding(S, other.id))!.words[0].inReview).toBe(false);
    await deleteUserById(me.id);
    expect(await cards(me.id)).toEqual([]);
  });

  it('adds one, and leaves a word that a lesson’s card already reviews', async () => {
    const me = await learner();
    await getDb().insert(srsItems).values({ id: 'vocab:kave', kind: 'vocab', payload: { front: 'kávé', back: 'coffee' }, entryId: entries.kávé.id });
    await getDb().insert(userSrsState).values({ userId: me.id, srsItemId: 'vocab:kave', ...lessonCard });
    await add(me.id, { cardId: phrase(2) });
    expect(await cards(me.id)).toEqual([phrase(2), 'vocab:kave']);
    await add(me.id);
    expect(await cards(me.id)).toEqual([phrase(1), phrase(2), 'vocab:kave']);
  });

  it('refuses a visitor, a bad body, and a card that is not the story’s', async () => {
    const me = await learner();
    await expect(add(null)).rejects.toMatchObject({ status: 401 });
    for (const body of [null, 1, { cardId: 1 }]) await expect(add(me.id, body)).rejects.toMatchObject({ status: 400 });
    for (const cardId of [`dict:${entries.ház.id}`, 'phrase:story-other:1', '']) await expect(add(me.id, { cardId })).rejects.toMatchObject({ status: 404 });
    await expect(add(me.id, {}, 'story-nope')).rejects.toMatchObject({ status: 404 });
    expect(await cards(me.id)).toEqual([]);
  });

  it('a full account takes no more words and says so, but still takes a phrase', async () => {
    const me = await learner();
    const many = Array.from({ length: MAX_DECK_WORDS }, (_, i) => `dict:9${String(i).padStart(8, '0')}`);
    await getDb().insert(srsItems).values(many.map((id) => ({ id, kind: 'vocab', payload: {} })));
    await getDb().insert(userSrsState).values(many.map((srsItemId) => ({ userId: me.id, srsItemId, ...lessonCard })));
    await expect(add(me.id)).rejects.toMatchObject({ status: 422 });
    expect(await cards(me.id)).toHaveLength(MAX_DECK_WORDS); // all or nothing
    await add(me.id, { cardId: phrase(1) });
    expect(await getDb().select().from(userSrsState).where(like(userSrsState.srsItemId, 'phrase:%'))).toHaveLength(1);
  });

  it('a retired story adds nothing more, and the cards it gave stay in the review', async () => {
    const me = await learner();
    await add(me.id);
    await getDb().update(stories).set({ retiredAt: new Date() });
    expect(await storyEnding(S, me.id)).toBeUndefined();
    await expect(add(me.id)).rejects.toMatchObject({ status: 404 });
    const due = (await dueSrsItems(me.id)).rows as { srs_item_id: string; payload: unknown }[];
    expect(due).toHaveLength(3);
    expect(due.find((d) => d.srs_item_id === phrase(1))!.payload).toEqual({ front: 'Két', back: 'Two', audioUrl: '/audio/f/x.mp3' });
  });
});
