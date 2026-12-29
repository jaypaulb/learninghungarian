import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { attemptLog, lessonProgress, stories, storySentences } from '#lib/server/db/schema.ts';
import { POST } from '../../../routes/api/attempts/+server';
import { listeningStory, recordDictation } from './listening';

describe.skipIf(!process.env.DATABASE_URL)('dictation and shadowing', { timeout: 60_000 }, () => {
  useOwnDatabase('listening');

  const S = 'story-listening';
  const ref = `story:${S}:s1`;
  const learner = () => getOrCreateUserByEmail(`dictation-${randomUUID()}@example.com`);
  const events = (userId: string) => getDb().select().from(attemptLog).where(eq(attemptLog.userId, userId));

  beforeAll(async () => {
    const db = getDb();
    await db.delete(stories);
    for (const id of [S, 'story-silent'])
      await db.insert(stories).values({ id, title: 'Alma', titleEn: 'Apple', level: 'A1', series: 'classics', position: 1, status: 'draft', minutes: 1, contentVersion: 1, newWords: [], phrases: [], provenance: {} });
    const row = { hu: 'Alma.', en: 'Apple.', tokens: [] };
    await db.insert(storySentences).values([
      { ...row, storyId: S, position: 0, sid: 's1', audioUrl: '/audio/f/a.mp3' },
      { ...row, storyId: S, position: 1, sid: 's2' },
      { ...row, storyId: 'story-silent', position: 0, sid: 's1' }
    ]);
  });

  it('offers only the sentences with a clip', async () => {
    expect((await listeningStory(S)).sentences.map((s) => s.sid)).toEqual(['s1']);
    expect((await listeningStory('story-silent')).sentences).toEqual([]);
    await expect(listeningStory('story-none')).rejects.toMatchObject({ status: 404 });
  });

  it('is stored once as a story event and nothing else; anything else is refused', async () => {
    const { id } = await learner();
    const event = { eventId: randomUUID(), answerText: 'alma' };
    expect(await recordDictation(id, ref, 'accent', event)).toBe(true);
    expect(await recordDictation(id, ref, 'accent', event)).toBe(true);
    for (const bad of [`story:${S}:s2`, `story:${S}:s99`, 'story:none:s1', `${ref}:x`, `story:${S}\0:s1`, `drill:${S}:s1`])
      expect(await recordDictation(id, bad, 'correct'), bad).toBe(false);
    expect(await events(id)).toEqual([expect.objectContaining({ source: 'story', ref, result: 'accent', exerciseId: null, answerText: 'alma' })]);
    expect(await getDb().select().from(lessonProgress).where(eq(lessonProgress.userId, id))).toEqual([]);
  });

  const post = (userId: string, answer: string) =>
    (POST as unknown as (e: unknown) => Promise<Response>)({
      locals: { user: { id: userId } },
      request: new Request('http://x', { method: 'POST', body: JSON.stringify({ ref, result: 'wrong', answer, eventId: randomUUID(), accountId: userId }) })
    });

  it.each([
    ['a NUL', 'alma\0'],
    ['half a surrogate pair', 'alma\ud800'],
    ['501 characters', 'a'.repeat(501)],
    ['over 1000 bytes', '€'.repeat(334)]
  ])('refuses an answer with %s', async (_, answer) => {
    const { id } = await learner();
    await expect(post(id, answer)).rejects.toMatchObject({ status: 400 });
    expect(await events(id)).toEqual([]);
  });

  it('keeps three-byte characters at the limit whole', async () => {
    const { id } = await learner();
    const answer = '€'.repeat(333) + 'a';
    expect((await post(id, answer)).status).toBe(200);
    expect((await events(id))[0].answerText).toBe(answer);
  });
});
