import { and, eq, isNull, sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { srsItems } from '$lib/server/db/schema';
import { resolve } from '$lib/server/dict/lookup';

/**
 * Give each vocabulary card without a dictionary word the one its front text is, if the look-up is
 * certain. The others stay empty and are tried again next time. Returns how many were linked.
 */
export async function linkCourseWords(): Promise<number> {
  const db = getDb();
  const front = sql<string>`${srsItems.payload}->>'front'`;
  const items = await db
    .select({ id: srsItems.id, front })
    .from(srsItems)
    .where(and(eq(srsItems.kind, 'vocab'), isNull(srsItems.entryId)));
  let linked = 0;
  for (const item of items) {
    const word = item.front ? await resolve(item.front) : null;
    if (!word?.found || !word.certain || word.entryId === null) continue;
    await db.update(srsItems).set({ entryId: word.entryId }).where(and(eq(srsItems.id, item.id), eq(front, item.front)));
    linked++;
  }
  return linked;
}
