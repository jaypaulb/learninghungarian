import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoryToken } from '#lib/engine/story.ts';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { english } from '#lib/i18n.ts';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { contentReviews, dictEntries, reviewQueueItems, stories, storyLemmas, storySentences, userLemmaState, userStoryProgress } from '#lib/server/db/schema.ts';
import { exportUserData } from '#lib/server/db/user-data.ts';
import { markKnown, MAX_WORD_ROWS, recordExposure, recordReveal, TooManyWords } from '#lib/server/words/state.ts';
import { POST } from '../../../routes/read/[storyId]/progress/+server';
import { getStory, knownShares, learnerWords, listStories, saveReading, storyProgress } from './stories';
import { load } from '../../../routes/read/+page.server';
import { load as loadStory } from '../../../routes/read/[storyId]/+page.server';
import type { PageServerData } from '../../../routes/read/$types';
import card from '../today/cards/story';
import '../seo/sources/stories';

const sources = vi.hoisted(() => new Map<string, { count(): Promise<number>; page(offset: number, limit: number): Promise<{ path: string }[]> }>());
vi.mock('../seo/sitemap', () => ({ registerSitemapSource: (name: string, source: never) => sources.set(name, source) }));

describe.skipIf(!process.env.DATABASE_URL)('reading stories', { timeout: 60_000 }, () => {
  useOwnDatabase('stories'); // counts published stories

  const tokens: StoryToken[] = [
    { t: 'vár', g: 'waits', lemma: 'vár', pos: 'verb' },
    { t: 'vár', g: 'Castle', lemma: 'vár', pos: 'noun' },
    { t: 'vár', g: 'waits', lemma: 'vár', pos: 'verb' },
    { t: 'meg', g: '(done)', lemma: 'meg', pos: 'prefix' },
    { t: 'régi', g: 'old', lemma: 'régi' },
    { t: 'Anna', g: 'Anna', name: true }
  ];
  const ids: Record<string, number> = {};
  const learner = async () => getOrCreateUserByEmail(`stories-${randomUUID()}@example.com`);
  const done = (met: Record<string, number> = {}, readingId: string = randomUUID()) => ({ readingId, met });
  const rows = (userId: string) => getDb().select().from(userLemmaState).where(eq(userLemmaState.userId, userId));

  async function story(id: string, more: Partial<typeof stories.$inferInsert> = {}) {
    await getDb()
      .insert(stories)
      .values({ id, title: 'T', titleEn: 'T', level: 'A1', series: 'classics', position: 0, status: 'reviewed', contentVersion: 1, minutes: 1, newWords: [], phrases: [], provenance: {}, ...more });
    await getDb().insert(storySentences).values([0, 1].map((position) => ({ storyId: id, position, sid: `s${position}`, hu: 'x', en: 'x', tokens })));
  }

  beforeEach(async () => {
    await getDb().delete(userLemmaState);
    await getDb().delete(stories);
    await getDb().delete(dictEntries);
    for (const [name, lemma, pos, retired] of [['wait', 'vár', 'verb'], ['castle', 'vár', 'noun'], ['meg', 'meg-', 'prefix'], ['old', 'régi', 'adj', true]] as const) {
      const row = { lemma, lemmaPlain: lemma, pos, glosses: ['x'], glossesText: 'x', sourceUrl: 'x', retiredAt: retired ? new Date() : null };
      [{ id: ids[name] }] = await getDb().insert(dictEntries).values(row).returning();
    }
    await story('story-a');
    await getDb().insert(storyLemmas).values(Object.values(ids).map((entryId) => ({ storyId: 'story-a', entryId, occurrences: 1 })));
  });

  it('finds the dictionary word and the count of each word and meaning, for this learner only', async () => {
    const [me, other] = [await learner(), await learner()];
    await recordExposure(me.id, ids.wait, 'waits');
    await recordExposure(me.id, ids.wait, 'waits');
    await recordExposure(me.id, ids.wait, 'another sense');
    await recordExposure(other.id, ids.castle, 'castle');
    expect(await learnerWords(me.id, 'story-a', tokens)).toEqual({
      'vár|waits': { entryId: ids.wait, exposures: 2 },
      'vár|castle': { entryId: ids.castle, exposures: 0 },
      'meg-|(done)': { entryId: ids.meg, exposures: 0 }
    });
  });

  it('keeps the place, then the finish with every count, and never goes back to started', async () => {
    const me = await learner();
    expect(await saveReading(me.id, 'story-a', { position: 0 })).toBe(true);
    expect(await storyProgress(me.id, 'story-a')).toEqual({ status: 'started', lastPosition: 0 });
    expect(await rows(me.id)).toEqual([]);

    await recordExposure(me.id, ids.wait, 'waits');
    await recordReveal(me.id, ids.castle, 'castle');
    // More than the story has, a word it does not have, and none: capped, left out, not written.
    await saveReading(me.id, 'story-a', { position: 99, finish: done({ 'vár|waits': 1000, 'vár|castle': 1, 'kutya|dog': 3, 'meg-|(done)': 0 }) });
    const by = Object.fromEntries((await rows(me.id)).map((r) => [r.senseKey, r]));
    expect(Object.keys(by).sort()).toEqual(['castle', 'waits']);
    expect(by.waits).toMatchObject({ entryId: ids.wait, exposures: 5, reveals: 0 });
    expect(by.castle).toMatchObject({ entryId: ids.castle, exposures: 1, reveals: 1 });

    const finishedAt = () => getDb().select({ at: userStoryProgress.finishedAt }).from(userStoryProgress).where(and(eq(userStoryProgress.userId, me.id), eq(userStoryProgress.storyId, 'story-a')));
    const first = await finishedAt();
    expect(first[0].at).toBeInstanceOf(Date);
    await saveReading(me.id, 'story-a', { position: 0 });
    expect(await storyProgress(me.id, 'story-a')).toEqual({ status: 'finished', lastPosition: 1 });
    await saveReading(me.id, 'story-a', { position: 1, finish: done() });
    expect(await finishedAt()).toEqual(first);
    expect((await exportUserData(me)).stories).toEqual([{ storyId: 'story-a', status: 'finished', lastPosition: 1, finishedAt: first[0].at, lastReadingId: expect.any(String) }]);
  });

  it('counts a reading once, however often and at once its finish arrives, and the next reading again', async () => {
    const me = await learner();
    const waits = async () => (await rows(me.id)).map((r) => r.exposures);
    const [first, second] = [done({ 'vár|waits': 2 }), done({ 'vár|waits': 2 })];
    await saveReading(me.id, 'story-a', { position: 0 });
    expect(await Promise.all([1, 2, 3].map(() => saveReading(me.id, 'story-a', { position: 1, finish: first })))).toEqual([true, true, true]);
    expect(await waits()).toEqual([2]);
    const before = await getDb().select().from(userStoryProgress).where(eq(userStoryProgress.userId, me.id));
    expect(await saveReading(me.id, 'story-a', { position: 1, finish: first })).toBe(true);
    expect(await getDb().select().from(userStoryProgress).where(eq(userStoryProgress.userId, me.id))).toEqual(before);
    expect(await waits()).toEqual([2]);
    await saveReading(me.id, 'story-a', { position: 1, finish: second });
    expect(await waits()).toEqual([4]);
  });

  it('keeps the furthest place when an older request arrives after a newer one, within the story as it is now', async () => {
    const me = await learner();
    const place = async () => (await storyProgress(me.id, 'story-a'))!.lastPosition;
    await saveReading(me.id, 'story-a', { position: 1 });
    await saveReading(me.id, 'story-a', { position: 0 });
    expect(await place()).toBe(1);
    await getDb().delete(storySentences).where(and(eq(storySentences.storyId, 'story-a'), eq(storySentences.position, 1)));
    await saveReading(me.id, 'story-a', { position: 0 });
    expect(await place()).toBe(0);
  });

  it('at the limit of words, still finishes a story and counts the words it has: only new ones too many are left out', async () => {
    const me = await learner();
    const some = Array.from({ length: MAX_WORD_ROWS - 2 }, (_, i) => ({ userId: me.id, entryId: ids.castle, senseKey: `s${i}` }));
    for (let i = 0; i < some.length; i += 10_000) await getDb().insert(userLemmaState).values(some.slice(i, i + 10_000));
    await recordExposure(me.id, ids.castle, 'castle');
    // Room for one more, and the finish brings two new words, before and after one the learner has.
    await saveReading(me.id, 'story-a', { position: 1, finish: done({ 'vár|waits': 2, 'vár|castle': 2, 'meg-|(done)': 1 }) });
    expect(await storyProgress(me.id, 'story-a')).toMatchObject({ status: 'finished' });
    const now = await rows(me.id);
    expect(now).toHaveLength(MAX_WORD_ROWS);
    expect(now.find((r) => r.senseKey === 'castle')!.exposures).toBe(3);
    expect(now.filter((r) => r.entryId !== ids.castle)).toEqual([expect.objectContaining({ exposures: expect.any(Number) })]);

    // One word at a time, as the word panel sends them: a known one counts, a new one is refused.
    await recordExposure(me.id, ids.castle, 's0');
    expect((await rows(me.id)).find((r) => r.senseKey === 's0')!.exposures).toBe(1);
    await expect(recordExposure(me.id, ids.castle, 'new')).rejects.toThrow(TooManyWords);
  });

  it('refuses a visitor, a bad body and an unknown story, and passes a 413 on', async () => {
    const me = await learner();
    const send = (userId: string | null, body: unknown, storyId = 'story-a') =>
      (POST as unknown as (e: unknown) => Promise<Response>)({
        locals: { user: userId && { id: userId } },
        params: { storyId },
        request: { json: async () => (body instanceof Error ? Promise.reject(body) : body) }
      });
    await expect(send(null, { position: 0 })).rejects.toMatchObject({ status: 401 });
    for (const body of [null, 'x', {}, { position: -1 }, { position: 1.5 }, { position: '1' }, { position: 0, met: null }, { position: 0, met: [1] }, { position: 0, met: { a: -1 } }, { position: 0, met: { a: '1' }, readingId: randomUUID() }, { position: 0, met: {} }, { position: 0, met: {}, readingId: 'x' }])
      await expect(send(me.id, body), JSON.stringify(body)).rejects.toMatchObject({ status: 400 });
    await expect(send(me.id, { position: 0 }, 'story-none')).rejects.toMatchObject({ status: 404 });
    await expect(send(me.id, Object.assign(new Error(), { status: 413 }))).rejects.toMatchObject({ status: 413 });
    expect((await send(me.id, { position: 0 })).status).toBe(200);
    expect((await send(me.id, { position: 0, met: {}, readingId: randomUUID() })).status).toBe(200);
  });

  it('names the next story of the series, never a draft after a published one, and none for a single story', async () => {
    await story('story-b', { position: 1, status: 'draft' });
    await story('story-c', { position: 1 });
    await story('story-d', { position: 1, series: 'bedtime' });
    await story('story-e', { series: 'single' });
    await story('story-f', { series: 'single', position: 1 });
    const next = async (id: string) => (await getStory(id))!.next?.id;
    expect(await Promise.all(['story-a', 'story-b', 'story-c', 'story-e'].map(next))).toEqual(['story-c', 'story-c', undefined, undefined]);
    expect(await getStory('story-none')).toBeUndefined();
  });

  it('keeps a retired story out of the list, the reader, the progress, the next story and the sitemap', async () => {
    const me = await learner();
    await story('story-b', { position: 1, retiredAt: new Date() });
    await story('story-c', { position: 2, status: 'draft', retiredAt: new Date() });
    await story('story-d', { position: 3, status: 'draft' });
    expect((await listStories()).map((s) => s.id)).toEqual(['story-a', 'story-d']);
    expect((await getStory('story-a'))!.next).toBeNull();
    for (const id of ['story-b', 'story-c']) {
      expect(await getStory(id)).toBeUndefined();
      expect(await saveReading(me.id, id, { position: 1, finish: done() })).toBe(false);
    }
    expect((await exportUserData(me)).stories).toEqual([]);
    expect((await sources.get('stories')!.page(0, 9)).map((p) => p.path)).toEqual(['/read', '/read/story-a']);
  });

  const library = async (user: { id: string } | null, query = '') =>
    (await load({ locals: { user }, url: new URL(`http://x/read${query}`) } as never)) as PageServerData;

  it('says how much of each story a learner knows, by occurrences, and nothing for a story without words', async () => {
    const me = await learner();
    await story('story-none', { position: 5 });
    await getDb().delete(storyLemmas);
    await getDb()
      .insert(storyLemmas)
      .values([
        { storyId: 'story-a', entryId: ids.wait, occurrences: 3 },
        { storyId: 'story-a', entryId: ids.castle, occurrences: 2 },
        { storyId: 'story-a', entryId: ids.meg, occurrences: 1 }
      ]);
    expect(await knownShares(me.id)).toEqual(new Map([['story-a', 0]]));
    await markKnown(me.id, ids.wait, true);
    await markKnown((await learner()).id, ids.castle, true);
    expect(await knownShares(me.id)).toEqual(new Map([['story-a', 50]]));
    await markKnown(me.id, ids.meg, true);
    expect((await knownShares(me.id)).get('story-a')).toBe(66); // rounded down

    const seen = await library(me);
    expect(seen.stories.map((s) => [s.id, s.known, s.state])).toEqual([['story-a', 66, 'new'], ['story-none', null, 'new']]);
    expect((await library(null)).stories.map((s) => [s.known, s.state])).toEqual([[null, null], [null, null]]);
  });

  it('shows a withdrawn story nowhere and tells no search engine of a draft', async () => {
    const me = await learner();
    // Both would come first.
    await story('story-gone', { position: -2, retiredAt: new Date() });
    await story('story-draft', { position: -1, status: 'draft' });
    await getDb().insert(storyLemmas).values({ storyId: 'story-gone', entryId: ids.wait, occurrences: 1 });
    await saveReading(me.id, 'story-draft', { position: 1 });

    for (const seen of [await library(me), await library(null)]) {
      expect(seen.stories.map((s) => s.id)).toEqual(['story-draft', 'story-a']); // drafts exist only where they are imported
      expect(seen.listed.map((s) => s.id)).toEqual(['story-a']);
      expect(seen.next?.id).toBe('story-draft');
    }
    expect([...(await knownShares(me.id)).keys()]).toEqual(['story-a']);
    expect((await card.load(getDb(), me.id, english))?.href).toBe('/read/story-draft');
    expect((await listStories(me.id)).map((s) => s.progress)).toEqual(['started', null]);
    expect((await listStories((await learner()).id)).map((s) => s.progress)).toEqual([null, null]);
  });

  it('says “verified by a native speaker” only when every sentence of the story is confirmed, and never of a draft', async () => {
    await story('story-draft', { status: 'draft' });
    const statuses = async (id: string) => {
      const page = (await loadStory({ params: { storyId: id }, locals: { user: null } } as never)) as { story: { status: string } };
      return [page.story.status, (await library(null)).stories.find((s) => s.id === id)?.status];
    };
    const confirm = async (ownerId: string, ref: string) => {
      const [{ itemId }] = await getDb()
        .select({ itemId: reviewQueueItems.id })
        .from(reviewQueueItems)
        .where(and(eq(reviewQueueItems.ownerId, ownerId), eq(reviewQueueItems.ref, ref)));
      await getDb().insert(contentReviews).values({ itemId, contentHash: `${ownerId}-${ref}`, hu: 'x', verdict: 'ok' });
    };
    for (const ownerId of ['story-a', 'story-draft'])
      await getDb().insert(reviewQueueItems).values(['s0', 's1'].map((ref) => ({ kind: 'story', ownerId, ref, hu: 'x', contentHash: `${ownerId}-${ref}` })));

    await confirm('story-a', 's0');
    expect(await statuses('story-a')).toEqual(['reviewed', 'reviewed']);
    await confirm('story-a', 's1');
    expect(await statuses('story-a')).toEqual(['native_verified', 'native_verified']);

    await confirm('story-draft', 's0');
    await confirm('story-draft', 's1');
    expect(await statuses('story-draft')).toEqual(['draft', 'draft']);
  });

  it('lists the published stories in the sitemap, page by page', async () => {
    await story('story-b', { status: 'draft' });
    await story('story-c', { status: 'community_verified' });
    const source = sources.get('stories')!;
    expect(await source.count()).toBe(3);
    const paths = async (offset: number, limit: number) => (await source.page(offset, limit)).map((p) => p.path);
    expect(await paths(0, 2)).toEqual(['/read', '/read/story-a']);
    expect(await paths(2, 2)).toEqual(['/read/story-c']);
  });
});
