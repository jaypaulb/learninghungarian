import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { srsItems, userSrsState } from '#lib/server/db/schema.ts';
import { POST } from '../../../routes/api/review/+server';

describe.skipIf(!process.env.DATABASE_URL)('going back from FSRS', { timeout: 60_000 }, () => {
  useOwnDatabase('rollback'); // the SQL changes the cards of every learner

  it('works with the SQL in the runbook, also when it is run twice', async () => {
    const section = readFileSync('../docs/runbooks/hal-deploy.md', 'utf8').split('### Rolling back the FSRS release')[1];
    const statements = section.match(/<<'SQL'\nBEGIN;\n([\s\S]*?)COMMIT;\nSQL\n/)![1];

    const { id: userId } = await getOrCreateUserByEmail(`rollback-${randomUUID()}@example.com`);
    const [reviewed, old, heard, recognised] = ['a', 'b', 'c', 'd'].map((name) => `vocab:${name}`);
    await getDb().insert(srsItems).values([reviewed, old, heard, recognised].map((id) => ({ id, kind: 'vocab', payload: { front: id, back: id } })));
    const card = { userId, skill: 'reading', modality: 'text', direction: 'production', intervalDays: 15.6, reps: 3 };
    await getDb().insert(userSrsState).values([{ ...card, srsItemId: reviewed }, { ...card, srsItemId: old }]);

    // One review makes a card of the new version. The others are like it.
    const review = { srsItemId: reviewed, skill: card.skill, modality: card.modality, direction: card.direction, result: 'correct' };
    await POST({
      locals: { user: { id: userId } },
      request: new Request('http://localhost/api/review', { method: 'POST', body: JSON.stringify(review) })
    } as unknown as Parameters<typeof POST>[0]);
    const read = () => getDb().select().from(userSrsState).where(eq(userSrsState.userId, userId)).orderBy(asc(userSrsState.srsItemId));
    const fsrs = (await read())[0];
    expect(fsrs).toMatchObject({ scheduler: 'fsrs', stability: expect.any(Number), lastReviewAt: expect.any(Date) });
    await getDb().insert(userSrsState).values([
      { ...fsrs, srsItemId: old, modality: 'audio' }, // beside an old text card
      { ...fsrs, srsItemId: heard, modality: 'audio' }, // on its own
      { ...fsrs, srsItemId: recognised, direction: 'recognition' }
    ]);

    const cleared = { modality: 'text', scheduler: 'sm2', stability: null, difficulty: null, fsrsState: null, lastReviewAt: null };
    const expected = (await read()).filter((c) => !(c.srsItemId === old && c.modality === 'audio')).map((c) => ({ ...c, ...cleared }));
    expect(expected).toHaveLength(4);
    for (const _ of ['once', 'again']) {
      await getDb().execute(sql.raw(statements));
      expect(await read()).toEqual(expected);
    }
  });
});
