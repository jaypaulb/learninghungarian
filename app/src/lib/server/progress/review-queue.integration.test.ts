import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { audioId, audioUrlFor } from '../../../../scripts/audio-lib.mjs';
import { POST } from '../../../routes/api/review/+server';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, dictForms, attemptLog, reviewLog, sentenceLemmas, sentences, srsItems, userSrsState } from '#lib/server/db/schema.ts';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { setSetting } from '#lib/server/settings.ts';
import { dueSrsItems } from './record-attempt';
import { bringBack, reviewQueue, setAsideWords } from './review-queue';
import { heardAsWritten, scheduleReview } from './schedule-review';
import { logEvent } from './attempt-log';

const run = randomUUID().replace(/[^a-f]/g, '') || 'abc';
const LEMMA = `próba${run}`;
// `dict:` ids, so that another test file's linking of course words leaves their entry alone.
const id = (name: string) => `dict:test-${run}-${name}`;
const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/';

describe.skipIf(!process.env.DATABASE_URL)('the review queue', () => {
  let entryId: number;
  let sentenceId: number;
  const names = ['gap', 'plain', 'heard', 'a', 'b', 'c'];
  const newUser = async () => (await getOrCreateUserByEmail(`queue-${randomUUID()}@example.com`)).id;
  const give = (userId: string, name: string, row: Partial<typeof userSrsState.$inferInsert> = {}) =>
    getDb()
      .insert(userSrsState)
      .values({ userId, srsItemId: id(name), skill: 'reading', modality: 'text', direction: 'recognition', scheduler: 'sm2', ...row });
  const rows = (userId: string) => getDb().select().from(userSrsState).where(eq(userSrsState.userId, userId));
  const review = (userId: string, name: string, rating: 1 | 3 | 4, key: { modality?: string; direction?: string } = {}) =>
    getDb().transaction(async (tx) => {
      const stored = (await logEvent(tx, userId, { source: 'review', ref: 'test', result: rating === 1 ? 'wrong' : 'correct' }))!;
      const full = { skill: 'reading', modality: 'text', direction: 'recognition', ...key };
      await scheduleReview(tx, userId, id(name), full, rating, stored.eventId, stored.occurredAt);
    });

  beforeAll(async () => {
    const db = getDb();
    [{ entryId }] = await db
      .insert(dictEntries)
      .values({ lemma: LEMMA, lemmaPlain: LEMMA, pos: 'noun', glosses: ['test word'], glossesText: 'test word', sourceUrl: 'x' })
      .returning({ entryId: dictEntries.id });
    await db.insert(dictForms).values({ form: `${LEMMA}t`, formPlain: `${LEMMA}t`, entryId, tags: ['acc', 'sg'], rawTags: [] });
    [{ sentenceId }] = await db
      .insert(sentences)
      .values({
        hu: `Ez ${LEMMA}t jelent.`, en: 'A test.', source: 'queue-test', sourceId: run, author: 'Writer', licence: 'CC0 1.0', licenceUrl: CC0,
        enSourceId: '2', enAuthor: 'Translator', enLicence: 'CC0 1.0', enLicenceUrl: CC0
      })
      .returning({ sentenceId: sentences.id });
    await db.insert(sentenceLemmas).values({ sentenceId, entryId, certain: true });
    await db.insert(srsItems).values(
      names.map((name) => ({
        id: id(name),
        kind: 'vocab',
        entryId: name === 'gap' ? entryId : null,
        payload: {
          front: name === 'gap' ? LEMMA : name,
          back: `meaning ${name}`,
          ...(name !== 'plain' && { audioUrl: audioUrlFor(name === 'gap' ? LEMMA : name) })
        }
      }))
    );
  });

  afterAll(async () => {
    const db = getDb();
    const items = names.map(id);
    await db.delete(reviewLog).where(inArray(reviewLog.srsItemId, items));
    await db.delete(userSrsState).where(inArray(userSrsState.srsItemId, items));
    await db.delete(srsItems).where(inArray(srsItems.id, items));
    await db.delete(sentences).where(eq(sentences.id, sentenceId));
    await db.delete(dictEntries).where(eq(dictEntries.id, entryId));
  });

  it('asks a word with an example in its sentence, with the credit, and another word on a card', async () => {
    const userId = await newUser();
    await give(userId, 'gap', { dueAt: new Date(Date.now() - 2000) });
    await give(userId, 'plain', { dueAt: new Date(Date.now() - 1000) });
    const { cards } = await reviewQueue(userId);
    expect(cards.map((c) => c.type)).toEqual(['gap', 'flip']);
    expect(cards[0]).toMatchObject({
      gap: { before: 'Ez ', answer: `${LEMMA}t`, after: ' jelent.', en: 'A test.', author: 'Writer', enAuthor: 'Translator', licenceUrl: CC0 }
    });
  });

  it('asks a card by ear for its meaning among four, or to be typed', async () => {
    const userId = await newUser();
    const audio = { modality: 'audio' };
    await give(userId, 'heard', { ...audio, dueAt: new Date(Date.now() - 3000) });
    await give(userId, 'gap', { ...audio, direction: 'production', dueAt: new Date(Date.now() - 2000) });
    // Too few other meanings to choose from.
    expect((await reviewQueue(userId)).cards.map((c) => c.type)).toEqual(['dictation', 'dictation']);
    for (const name of ['a', 'b', 'c']) await give(userId, name);
    const [first, second] = (await reviewQueue(userId)).cards;
    expect(first.type === 'choice' && first.options).toContain('meaning heard');
    expect(second.type).toBe('dictation');
  });

  it('serves the most overdue up to the day’s cap, counting what is done already', async () => {
    const userId = await newUser();
    for (const [i, name] of ['a', 'b', 'c'].entries()) await give(userId, name, { dueAt: new Date(Date.now() - 1000 * (10 - i)) });
    expect(await reviewQueue(userId)).toMatchObject({ waiting: 0 });
    await setSetting(userId, 'reviewCap', 2);
    const capped = await reviewQueue(userId);
    expect(capped.cards.map((c) => c.srsItemId)).toEqual([id('a'), id('b')]);
    expect(capped.waiting).toBe(1);
    await review(userId, 'a', 3);
    const after = await reviewQueue(userId);
    expect(after.cards.map((c) => c.srsItemId)).toEqual([id('b')]);
    expect(after.waiting).toBe(1);
    expect((await reviewQueue(userId, 5)).cards).toHaveLength(1);
  });

  it('sets a word aside at its eighth lapse, in every form, and brings it back', async () => {
    const userId = await newUser();
    await give(userId, 'gap', { lapses: 6 });
    await give(userId, 'gap', { modality: 'audio' });
    await review(userId, 'gap', 1);
    expect(await setAsideWords(userId)).toEqual([]);
    await review(userId, 'gap', 1);
    expect((await dueSrsItems(userId)).rows).toEqual([]);
    expect(await setAsideWords(userId)).toEqual([
      expect.objectContaining({ srsItemId: id('gap'), lemma: LEMMA, example: expect.objectContaining({ author: 'Writer' }) })
    ]);
    // A right answer in a lesson does not bring it back by itself.
    await review(userId, 'gap', 3);
    expect(await setAsideWords(userId)).toHaveLength(1);
    expect(await bringBack(await newUser(), id('gap'))).toBe(false);
    expect(await bringBack(userId, id('gap'))).toBe(true);
    expect(await setAsideWords(userId)).toEqual([]);
    expect((await dueSrsItems(userId)).rows.length).toBeGreaterThan(0);
  });

  it('adds one card by ear, due tomorrow, once the text card holds for a week', async () => {
    const userId = await newUser();
    await give(userId, 'heard', { scheduler: 'fsrs', stability: 0, difficulty: 0, fsrsState: 0 });
    const audio = async () => (await rows(userId)).filter((r) => r.modality === 'audio');
    await review(userId, 'heard', 3);
    expect(await audio()).toEqual([]);
    // Ten days later: a second answer on the same day would gain nothing.
    await getDb().update(userSrsState).set({ lastReviewAt: new Date(Date.now() - 10 * 864e5) }).where(eq(userSrsState.userId, userId));
    await review(userId, 'heard', 4);
    const text = (await rows(userId)).find((r) => r.modality === 'text')!;
    expect(text.intervalDays).toBeGreaterThanOrEqual(7);
    expect(await audio()).toEqual([expect.objectContaining({ direction: 'recognition', scheduler: 'fsrs', reps: 0 })]);
    expect((await audio())[0].dueAt.getTime() - Date.now()).toBeGreaterThan(23 * 3600e3);
    await review(userId, 'heard', 4);
    expect(await audio()).toHaveLength(1);
    // Nothing to play: no card.
    await give(userId, 'plain', { scheduler: 'fsrs', stability: 0, difficulty: 0, fsrsState: 0 });
    await review(userId, 'plain', 4);
    await review(userId, 'plain', 4);
    expect(await getDb().select().from(userSrsState).where(and(eq(userSrsState.userId, userId), eq(userSrsState.srsItemId, id('plain'))))).toHaveLength(1);
  });

  it('gives a phrase whose only recording is its whole sentence no card by ear', async () => {
    const phrase = 'phrase:story-a-hoember:1'; // "Esik a hó.", recorded only inside a longer sentence
    const [{ payload }] = await getDb().select({ payload: srsItems.payload }).from(srsItems).where(eq(srsItems.id, phrase));
    const { front, audioUrl } = payload as { front: string; audioUrl: string };
    expect(audioUrl).not.toContain(audioId(front));
    expect(heardAsWritten(payload)).toBe(false);
    expect(heardAsWritten({ front, audioUrl: audioUrlFor(front) })).toBe(true);

    const userId = await newUser();
    const row = { userId, srsItemId: phrase, skill: 'reading', modality: 'text', direction: 'recognition' };
    await getDb().insert(userSrsState).values({ ...row, scheduler: 'fsrs', stability: 0, difficulty: 0, fsrsState: 0 });
    await getDb().transaction(async (tx) => {
      const stored = (await logEvent(tx, userId, { source: 'review', ref: 'test', result: 'correct' }))!;
      await scheduleReview(tx, userId, phrase, row, 4, stored.eventId, stored.occurredAt);
    });
    const [text, ...more] = await rows(userId);
    expect(text.intervalDays).toBeGreaterThanOrEqual(7);
    expect(more).toEqual([]);
    // A row that is there all the same is not served; the text card is.
    await getDb().update(userSrsState).set({ dueAt: new Date(0) }).where(eq(userSrsState.userId, userId));
    await getDb().insert(userSrsState).values({ ...row, modality: 'audio', dueAt: new Date(0) });
    expect((await reviewQueue(userId)).cards.map((c) => c.modality)).toEqual(['text']);
  });

  it('brings a set-aside word back due at once, whatever its due date was', async () => {
    const userId = await newUser();
    // As the migration leaves a card that had recovered: set aside, and due next month.
    await give(userId, 'a', { lapses: 8, suspendedAt: new Date(0), dueAt: new Date(Date.now() + 30 * 864e5) });
    expect(await bringBack(userId, id('a'))).toBe(true);
    expect((await dueSrsItems(userId)).rows.map((r) => r.srs_item_id)).toEqual([id('a')]);
  });

  it('keeps an answer for a set-aside word without moving its card, and says so', async () => {
    const userId = await newUser();
    await give(userId, 'a', { lapses: 8, suspendedAt: new Date(0), dueAt: new Date(0), intervalDays: 3 });
    const before = await rows(userId);
    const body = { srsItemId: id('a'), skill: 'reading', modality: 'text', direction: 'recognition', result: 'correct', eventId: randomUUID() };
    for (let sent = 0; sent < 2; sent++) {
      const res = await POST({
        locals: { user: { id: userId } },
        request: new Request('http://localhost/api/review', { method: 'POST', body: JSON.stringify(body) })
      } as unknown as Parameters<typeof POST>[0]);
      expect(await res.json()).toEqual({ ok: true, setAside: true });
    }
    expect(await rows(userId)).toEqual(before);
    expect(await getDb().select().from(attemptLog).where(eq(attemptLog.userId, userId))).toHaveLength(1);
  });

  it('sets aside, in the migration, the rows that already have eight lapses', async () => {
    const file = readdirSync('drizzle').find((f) => f.startsWith('0034_'))!;
    const statement = readFileSync(`drizzle/${file}`, 'utf8').split('--> statement-breakpoint')[1].trim().replace(/;$/, '');
    const userId = await newUser();
    await give(userId, 'a', { lapses: 7 });
    await give(userId, 'b', { lapses: 8 });
    // This learner's rows only: other test files use the same database.
    await getDb().execute(sql.raw(`${statement} AND "user_id" = '${userId}'`));
    expect((await rows(userId)).filter((r) => r.suspendedAt).map((r) => r.srsItemId)).toEqual([id('b')]);
  });
});
