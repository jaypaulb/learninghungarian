import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { attemptLog, dictEntries, srsItems, users, userSrsState } from '#lib/server/db/schema.ts';
import { addCard, addToDeck, deckItem } from '#lib/server/words/state.ts';
import { POST as ATTEMPT } from '../../../routes/api/attempts/+server';
import { POST } from '../../../routes/exams/[track=track]/[topic]/review/+server';
import { findTopic, rightAnswers, topicWords } from './cultural';

describe.skipIf(!process.env.DATABASE_URL)('the words of a cultural knowledge topic', { timeout: 60_000 }, () => {
  useOwnDatabase('cultural');

  const topic = findTopic('cultural-knowledge', 'symbols')!;
  const card = (i: number) => `vocab:cultural:${topic.words[i].hu}`;
  let entry: typeof dictEntries.$inferSelect;
  const learner = () => getOrCreateUserByEmail(`cultural-${randomUUID()}@example.com`);
  const cards = async (userId: string) =>
    (await getDb().select({ id: userSrsState.srsItemId }).from(userSrsState).where(eq(userSrsState.userId, userId))).map((r) => r.id).sort();
  const add = (userId: string | null, body: unknown = {}, id = topic.id as string) =>
    (POST as unknown as (e: unknown) => Promise<Response>)({
      locals: { user: userId && { id: userId } },
      params: { track: 'cultural-knowledge', topic: id },
      request: new Request('http://x', { method: 'POST', body: JSON.stringify(body) })
    });

  beforeAll(async () => {
    const lemma = topic.words[0].hu;
    [entry] = await getDb().insert(dictEntries).values({ lemma, lemmaPlain: lemma, pos: 'noun', glosses: ['x'], glossesText: 'x', sourceUrl: 'x' }).returning();
    await getDb()
      .insert(srsItems)
      .values(topic.words.slice(0, 3).map((w, i) => ({ id: card(i), kind: 'vocab', payload: { front: w.hu, back: w.en }, entryId: i ? null : entry.id })));
  });

  it('adds one, then all, each once; a word without a card is left out', async () => {
    const { id } = await learner();
    expect((await add(id, { cardId: card(1) })).status).toBe(200);
    expect(await cards(id)).toEqual([card(1)]);
    await add(id);
    await add(id);
    expect(await cards(id)).toEqual([card(0), card(1), card(2)].sort());
    const words = await topicWords(topic, id);
    expect(words.map((w) => w.inReview).slice(0, 4)).toEqual([true, true, true, false]);
    expect(words[3].cardId).toBeNull();
  });

  it('does not add a word that is in the review as a dictionary word', async () => {
    const { id } = await learner();
    await addToDeck(id, entry);
    await add(id);
    expect(await cards(id)).toEqual([`dict:${entry.id}`, card(1), card(2)].sort());
  });

  it('has one card for a word added from the topic and then from a dictionary page opened before', async () => {
    const { id } = await learner();
    await add(id);
    await addToDeck(id, entry);
    expect(await cards(id)).toEqual([card(0), card(1), card(2)].sort());
  });

  it('leaves a word that was set aside as it is', async () => {
    const { id } = await learner();
    await addToDeck(id, entry);
    const suspendedAt = new Date(0);
    await getDb().update(userSrsState).set({ suspendedAt }).where(eq(userSrsState.userId, id));
    await add(id);
    const rows = await getDb().select().from(userSrsState).where(eq(userSrsState.userId, id));
    expect(rows.filter((r) => r.suspendedAt).map((r) => r.srsItemId)).toEqual([`dict:${entry.id}`]);
    expect(await cards(id)).toEqual([`dict:${entry.id}`, card(1), card(2)].sort());
  });

  it('has one card for a word that another tab adds from the dictionary while the topic’s words are being added', async () => {
    const { id } = await learner();
    let adding: Promise<Response>;
    await getDb().transaction(async (tx) => {
      await tx.select().from(users).where(eq(users.id, id)).for('no key update');
      adding = add(id); // sees no card yet, then waits for the lock
      const { rows } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
      // Asked from another connection: this one would keep seeing its first answer.
      const waiting = async () =>
        (await getDb().execute(sql`select 1 from pg_stat_activity where ${rows[0].pid} = any(pg_blocking_pids(pid))`)).rows.length;
      await expect.poll(waiting, { timeout: 20_000 }).toBe(1);
      await addCard(tx, id, await deckItem(entry, tx));
    });
    expect((await adding!).status).toBe(200);
    expect(await cards(id)).toEqual([`dict:${entry.id}`, card(1), card(2)].sort());
  });

  it('refuses visitors, unknown topics and cards of another topic', async () => {
    const { id } = await learner();
    await expect(add(null)).rejects.toMatchObject({ status: 401 });
    await expect(add(id, {}, 'sport')).rejects.toMatchObject({ status: 404 });
    await expect(add(id, { cardId: 'vocab:cultural:x' })).rejects.toMatchObject({ status: 404 });
    await expect(add(id, { cardId: 1 })).rejects.toMatchObject({ status: 400 });
    expect(await cards(id)).toEqual([]);
  });

  it('records a quiz answer once, for the learner who gave it, and counts what was right', async () => {
    const { id } = await learner();
    const answer = (change: object = {}) =>
      (ATTEMPT as unknown as (e: unknown) => Promise<Response>)({
        locals: { user: { id } },
        request: new Request('http://x', {
          method: 'POST',
          body: JSON.stringify({ ref: 'cultural:symbols-01', result: 'correct', answer: 'x', eventId: randomUUID(), accountId: id, ...change })
        })
      });
    const eventId = randomUUID();
    await answer({ eventId });
    await answer({ eventId }); // sent again after a lost connection
    await answer({ ref: 'cultural:symbols-02', result: 'wrong' });
    const rows = await getDb().select().from(attemptLog).where(eq(attemptLog.userId, id));
    expect(rows.map((r) => [r.source, r.ref, r.result]).sort()).toEqual([
      ['exam', 'cultural:symbols-01', 'correct'],
      ['exam', 'cultural:symbols-02', 'wrong']
    ]);
    expect(await rightAnswers(id, 'cultural-knowledge')).toEqual(new Set(['symbols-01']));
    expect(await rightAnswers(id, 'citizenship')).toEqual(new Set());

    for (const ref of ['cultural:symbols-21', 'citizenship:symbols-01', 'cultural', 'constructor:symbols-01'])
      await expect(answer({ ref }), ref).rejects.toMatchObject({ status: 404 });
    await expect(answer({ eventId: undefined })).rejects.toMatchObject({ status: 400 });
  });
});
