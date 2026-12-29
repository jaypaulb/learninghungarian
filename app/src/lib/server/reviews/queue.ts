import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { contentReviews, reviewQueueItems, users } from '#lib/server/db/schema.ts';
import { canReview } from './access';

export type QueueItem = { id: number; kind: string; hu: string; en: string | null; audioUrl: string | null; state: string };
type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

/** Longer than any sentence in the content. */
export const MAX_TEXT = 4000;

/** No review of this wording counts, wherever it was given. */
const unreviewed = sql`NOT EXISTS (SELECT 1 FROM content_reviews c WHERE c.content_hash = i.content_hash AND c.dismissed_at IS NULL)`;
/** Stories first, then lessons, then the rest; in each by level from A1, then in file order. */
const order = sql`CASE kind WHEN 'story' THEN 0 WHEN 'lesson' THEN 1 ELSE 2 END, kind, level NULLS LAST, id`;
/** Changes with every answer given to a wording, and with every one that stops counting. */
export const stateOf = (hash: unknown) =>
  sql<string>`(SELECT coalesce(max(s.id), 0) || '.' || count(s.dismissed_at) FROM content_reviews s WHERE s.content_hash = ${hash})`;

/** Everything that changes what is said about one wording waits here for the others. */
export const lockWording = (tx: Tx, hash: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${hash}))`);

/**
 * The next sentence nobody has judged, one per wording. `skip` holds the ids this reviewer passed
 * over; `kind` selects a single kind; `owners` narrows the queue (tests).
 */
export async function nextItem(skip: number[] = [], owners?: string[], kind?: 'audio' | 'usual'): Promise<QueueItem | null> {
  const among = sql`${owners ? sql`AND i.owner_id IN ${owners}` : sql``} ${kind ? sql`AND i.kind = ${kind}` : sql``}`;
  const skipped = skip.length
    ? sql`AND content_hash NOT IN (SELECT content_hash FROM review_items WHERE id IN ${skip})`
    : sql``;
  const { rows } = await getDb().execute<QueueItem>(sql`
    SELECT id, kind, hu, en, audio_url AS "audioUrl", ${stateOf(sql`first.content_hash`)} AS state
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

/** This reviewer's latest answer, if it still counts: the only one they may undo. */
export async function lastAnswer(reviewerId: string, db: Pick<Tx, 'select'> = getDb()) {
  const [last] = await db
    .select({
      id: contentReviews.id, hu: contentReviews.hu, verdict: contentReviews.verdict, correction: contentReviews.correction,
      kind: reviewQueueItems.kind, contentHash: contentReviews.contentHash, dismissedAt: contentReviews.dismissedAt
    })
    .from(contentReviews)
    .innerJoin(reviewQueueItems, eq(contentReviews.itemId, reviewQueueItems.id))
    .where(eq(contentReviews.reviewerId, reviewerId))
    .orderBy(desc(contentReviews.id))
    .limit(1);
  return last && !last.dismissedAt ? last : null;
}

/**
 * Whether the role still stands, read in the writing transaction with the account's row locked:
 * taking the role away waits for the write, or the write sees that it is gone.
 */
async function stillReviewer(tx: Tx, reviewerId: string) {
  const [user] = await tx.select().from(users).where(eq(users.id, reviewerId)).for('share');
  return canReview(user ?? null);
}

/** Text from a form: trimmed, or null if there is none or it cannot be stored. */
function clean(value: unknown): string | null | 'bad' {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\r\n/g, '\n').trim();
  if (text.length > MAX_TEXT || text.includes('\0') || !text.isWellFormed()) return 'bad';
  return text || null;
}

export type ReviewResult = 'saved' | 'no-item' | 'stale' | 'forbidden' | 'empty' | 'bad';

/**
 * A verdict on the sentence of one queue row. The wording comes from the row, never from the browser;
 * a row's wording never changes, so it is the one the reviewer was shown. `state` is what was said
 * about it when it was shown: if that has changed, nothing is written.
 */
export async function recordReview(
  reviewerId: string,
  input: { itemId: number; state: string; verdict: string; correction?: unknown; note?: unknown }
): Promise<ReviewResult> {
  const { itemId } = input;
  let { verdict } = input;
  if (!Number.isInteger(itemId) || itemId < 1 || itemId > 2 ** 31 - 1) return 'no-item';
  const current = and(eq(reviewQueueItems.id, itemId), eq(reviewQueueItems.current, true));
  return getDb().transaction(async (tx) => {
    const [found] = await tx.select({ contentHash: reviewQueueItems.contentHash }).from(reviewQueueItems).where(current);
    if (!found) return 'no-item';
    await lockWording(tx, found.contentHash);
    if (!(await stillReviewer(tx, reviewerId))) return 'forbidden';
    const [item] = await tx
      .select({ kind: reviewQueueItems.kind, hu: reviewQueueItems.hu, contentHash: reviewQueueItems.contentHash, state: stateOf(sql`review_items.content_hash`) })
      .from(reviewQueueItems)
      .where(current);
    if (!item) return 'no-item';
    const { state, kind, ...wording } = item;
    if (state !== input.state) return 'stale';
    let correction: string | null = null;
    let note: string | null = null;
    if (kind === 'usual' && verdict !== 'ok') {
      if (verdict !== 'Other order' && verdict !== 'Both equally usual') return 'bad';
      correction = verdict;
      verdict = 'fix';
    } else if (verdict === 'fix') {
      const [c, n] = [clean(input.correction), clean(input.note)];
      if (c === 'bad' || n === 'bad') return 'bad';
      // The box starts with the sentence itself: left as it was, it proposes nothing.
      correction = c === item.hu ? null : c;
      note = n;
      // A clip is good or it is not: there is no sentence to correct.
      if (!correction && !note && kind !== 'audio') return 'empty';
    }
    if (verdict !== 'ok' && verdict !== 'fix') return 'bad';
    await tx.insert(contentReviews).values({ itemId, reviewerId, verdict, correction, note, ...wording });
    return 'saved';
  });
}

/**
 * Withdraws the reviewer's own latest answer, so that it no longer counts; `id` is the one the page
 * showed. It settles nothing: that is an administrator's to do.
 */
export async function undoReview(reviewerId: string, id: number): Promise<'saved' | 'stale' | 'forbidden'> {
  return getDb().transaction(async (tx) => {
    const last = await lastAnswer(reviewerId, tx);
    if (!last || last.id !== id) return 'stale';
    await lockWording(tx, last.contentHash);
    if (!(await stillReviewer(tx, reviewerId))) return 'forbidden';
    await tx
      .update(contentReviews)
      .set({ dismissedAt: sql`now()` })
      .where(and(eq(contentReviews.id, id), isNull(contentReviews.dismissedAt)));
    return 'saved';
  });
}
