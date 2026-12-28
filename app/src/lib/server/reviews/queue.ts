import { and, eq, sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { contentReviews, reviewQueueItems } from '$lib/server/db/schema';

export type QueueItem = { id: number; kind: string; hu: string; en: string | null; audioUrl: string | null };

/** Longer than any sentence in the content. */
export const MAX_TEXT = 4000;

/** No review of this wording counts, wherever it was given. */
const unreviewed = sql`NOT EXISTS (SELECT 1 FROM content_reviews c WHERE c.content_hash = i.content_hash AND c.dismissed_at IS NULL)`;
/** Stories first, then lessons, then the rest; in each by level from A1, then in file order. */
const order = sql`CASE kind WHEN 'story' THEN 0 WHEN 'lesson' THEN 1 ELSE 2 END, kind, level NULLS LAST, id`;

/**
 * The next sentence nobody has judged, one per wording. `skip` holds the ids this reviewer passed
 * over; `owners` narrows the queue (tests).
 */
export async function nextItem(skip: number[] = [], owners?: string[]): Promise<QueueItem | null> {
  const among = owners ? sql`AND i.owner_id IN ${owners}` : sql``;
  const skipped = skip.length
    ? sql`AND content_hash NOT IN (SELECT content_hash FROM review_items WHERE id IN ${skip})`
    : sql``;
  const { rows } = await getDb().execute<QueueItem>(sql`
    SELECT id, kind, hu, en, audio_url AS "audioUrl"
    FROM (SELECT DISTINCT ON (content_hash) * FROM review_items i
          WHERE current AND ${unreviewed} ${among} ${skipped}
          ORDER BY content_hash, ${order}) first
    ORDER BY ${order}
    LIMIT 1`);
  return rows[0] ?? null;
}

/** How many sentences this reviewer confirmed since midnight in Hungary. */
export async function confirmedToday(reviewerId: string): Promise<number> {
  const { rows } = await getDb().execute<{ n: number }>(sql`
    SELECT count(DISTINCT content_hash)::int AS n FROM content_reviews
    WHERE reviewer_id = ${reviewerId} AND verdict = 'ok' AND dismissed_at IS NULL
      AND created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Budapest') AT TIME ZONE 'Europe/Budapest'`);
  return rows[0].n;
}

/** Text from a form: trimmed, or null if there is none or it cannot be stored. */
function clean(value: unknown): string | null | 'bad' {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\r\n/g, '\n').trim();
  if (text.length > MAX_TEXT || text.includes('\0') || !text.isWellFormed()) return 'bad';
  return text || null;
}

export type ReviewResult = 'saved' | 'no-item' | 'empty' | 'bad';

/**
 * A verdict on the sentence of one queue row. The wording comes from the row, never from the browser;
 * a row's wording never changes, so it is the one the reviewer was shown.
 */
export async function recordReview(
  reviewerId: string,
  input: { itemId: number; verdict: string; correction?: unknown; note?: unknown }
): Promise<ReviewResult> {
  const { itemId, verdict } = input;
  if (verdict !== 'ok' && verdict !== 'fix') return 'bad';
  if (!Number.isInteger(itemId) || itemId < 1 || itemId > 2 ** 31 - 1) return 'no-item';
  const [item] = await getDb()
    .select({ hu: reviewQueueItems.hu, contentHash: reviewQueueItems.contentHash })
    .from(reviewQueueItems)
    .where(and(eq(reviewQueueItems.id, itemId), eq(reviewQueueItems.current, true)));
  if (!item) return 'no-item';
  let correction: string | null = null;
  let note: string | null = null;
  if (verdict === 'fix') {
    const [c, n] = [clean(input.correction), clean(input.note)];
    if (c === 'bad' || n === 'bad') return 'bad';
    // The box starts with the sentence itself: left as it was, it proposes nothing.
    correction = c === item.hu ? null : c;
    note = n;
    if (!correction && !note) return 'empty';
  }
  await getDb().insert(contentReviews).values({ itemId, reviewerId, verdict, correction, note, ...item });
  return 'saved';
}
