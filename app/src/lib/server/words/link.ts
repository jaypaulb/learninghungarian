import { and, eq, notLike, sql } from 'drizzle-orm';
import pg from 'pg';
import { getDb } from '#lib/server/db/index.ts';
import { srsItems } from '#lib/server/db/schema.ts';
import { certainEntry } from '#lib/server/dict/lookup.ts';
import { dictionaryLoaded } from '#lib/server/dict/loaded.ts';
import { takeImportTurn } from '../../../../scripts/import-lock.mjs';

/**
 * Give each vocabulary card the dictionary word its front text surely is, and take a link away that
 * is no longer sure (an import added a second reading). `dict:` cards keep theirs: the learner chose
 * the word. Without a dictionary nothing changes. Returns how many links changed.
 */
export async function linkCourseWords(): Promise<number> {
  if (!(await dictionaryLoaded())) return 0;
  // One pass at a time, and none while an import changes what is being read. A connection of its own,
  // because the turn lasts until the connection ends.
  const turn = new pg.Client({ connectionString: process.env.DATABASE_URL });
  turn.on('error', (e) => console.error('[db] import turn lost:', e.message));
  await turn.connect();
  try {
    await takeImportTurn(turn);
    const db = getDb();
    const items = await db
      .select({ id: srsItems.id, front: sql<string | null>`${srsItems.payload}->>'front'`, entryId: srsItems.entryId })
      .from(srsItems)
      .where(and(eq(srsItems.kind, 'vocab'), notLike(srsItems.id, 'dict:%')));
    let changed = 0;
    for (const item of items) {
      const entryId = item.front ? await certainEntry(item.front) : null;
      if (entryId === item.entryId) continue;
      await db.update(srsItems).set({ entryId }).where(eq(srsItems.id, item.id));
      changed++;
    }
    return changed;
  } finally {
    await turn.end();
  }
}
