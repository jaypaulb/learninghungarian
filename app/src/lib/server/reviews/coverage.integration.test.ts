import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { contentReviews, reviewQueueItems } from '#lib/server/db/schema.ts';
import { coverage, estimate } from './coverage';

// Counts every row, so no other test may add any.
describe.skipIf(!process.env.DATABASE_URL)('coverage', { timeout: 30_000 }, () => {
  useOwnDatabase('coverage');

  it('counts sound clips apart from the sentences, in the numbers and in the time left', async () => {
    const add = async (kind: string, verdict?: 'ok' | 'fix', seconds = 0) => {
      const [item] = await getDb().insert(reviewQueueItems).values({ kind, ownerId: 'o', ref: randomUUID(), level: 'A1', hu: 'kor', contentHash: randomUUID() }).returning();
      if (verdict) await getDb().insert(contentReviews).values({ itemId: item.id, contentHash: item.contentHash, hu: 'kor', verdict, createdAt: new Date(seconds * 1000) });
    };
    // Sentences take 60 s each, clips 2 s.
    await add('lesson', 'ok', 0);
    await add('lesson', 'fix', 60);
    await add('lesson');
    await add('audio', 'ok', 62);
    await add('audio', 'ok', 64);
    await add('audio', 'fix', 66);
    await add('audio');
    await add('audio');

    const { groups, total, audio } = await coverage();
    const sentences = { items: 3, confirmed: 1, flagged: 1, remaining: 1 };
    expect(groups).toEqual([{ kind: 'lesson', level: 'A1', ...sentences }]);
    expect(total).toEqual(sentences);
    expect(audio).toEqual({ items: 5, confirmed: 2, flagged: 1, remaining: 2 });
    expect(await estimate(10)).toBe(10);
  });
});
