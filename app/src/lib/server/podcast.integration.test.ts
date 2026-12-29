import { expect, it, vi } from 'vitest';
import { and, eq, isNull } from 'drizzle-orm';
import { getDb } from './db';
import { stories } from './db/schema';
import { episodes } from './podcast';

const read = vi.hoisted(() => vi.fn());
vi.mock('node:fs/promises', async (original) => ({ ...await original<typeof import('node:fs/promises')>(), readFile: read }));

it.skipIf(!process.env.DATABASE_URL)('only current reviewed stories are available, newest review first', async () => {
  const rows = await getDb().select({ id: stories.id, version: stories.contentVersion }).from(stories)
    .where(and(eq(stories.status, 'reviewed'), isNull(stories.retiredAt))).orderBy(stories.id).limit(3);
  read.mockResolvedValue(JSON.stringify([rows[1], rows[0], { ...rows[2], version: -1 }, { id: 'story-reader-test', version: 1 }]));
  const list = await episodes();
  expect(list.map((e) => e.id).sort()).toEqual(rows.slice(0, 2).map((e) => e.id));
  expect(list[0].date >= list[1].date).toBe(true);
});
