import { expect, it, vi } from 'vitest';
import { and, eq, isNull } from 'drizzle-orm';
import { getDb } from './db';
import { stories } from './db/schema';
import { episodes } from './podcast';

const { read, stat } = vi.hoisted(() => ({ read: vi.fn(), stat: vi.fn() }));
vi.mock('node:fs/promises', async (original) => ({ ...await original<typeof import('node:fs/promises')>(), readFile: read, stat }));

it.skipIf(!process.env.DATABASE_URL)('only current reviewed stories are available, newest review first', async () => {
  const rows = await getDb().select({ id: stories.id, version: stories.contentVersion }).from(stories)
    .where(and(eq(stories.status, 'reviewed'), isNull(stories.retiredAt))).orderBy(stories.id).limit(4);
  stat.mockResolvedValue({ mtimeMs: 1 });
  const f = { file: 'a.mp3' }, m = { file: 'b.mp3' };
  read.mockResolvedValue(JSON.stringify([
    { ...rows[1], f, m }, { ...rows[0], f, m }, { ...rows[2], f, m, version: -1 },
    { ...rows[3], f }, { id: 'story-reader-test', version: 1, f, m }
  ]));
  const list = await episodes();
  expect(list.map((e) => e.id).sort()).toEqual(rows.slice(0, 2).map((e) => e.id));
  expect(list[0].date >= list[1].date).toBe(true);
});

it.skipIf(!process.env.DATABASE_URL)('shares one load until the manifest changes', async () => {
  stat.mockResolvedValue({ mtimeMs: 2 });
  read.mockClear().mockResolvedValue('[]');
  const [first, second] = await Promise.all([episodes(), episodes()]);
  expect(second).toBe(first);
  expect(await episodes()).toBe(first);
  expect(read).toHaveBeenCalledTimes(1);

  stat.mockResolvedValue({ mtimeMs: 3 });
  expect(await episodes()).not.toBe(first);
  expect(read).toHaveBeenCalledTimes(2);
});
