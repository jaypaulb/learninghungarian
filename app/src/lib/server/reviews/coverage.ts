import { sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { lockWording, stateOf } from './queue';

export type Counts = { items: number; confirmed: number; flagged: number; remaining: number };

/** The latest review that counts, per wording. */
const latest = sql`SELECT DISTINCT ON (content_hash) * FROM content_reviews WHERE dismissed_at IS NULL ORDER BY content_hash, id DESC`;

const counts = sql`
  count(DISTINCT i.content_hash)::int AS items,
  count(DISTINCT i.content_hash) FILTER (WHERE r.verdict = 'ok')::int AS confirmed,
  count(DISTINCT i.content_hash) FILTER (WHERE r.verdict = 'fix')::int AS flagged,
  count(DISTINCT i.content_hash) FILTER (WHERE r.verdict IS NULL)::int AS remaining`;

/**
 * Sentences per kind and level. A wording used in two groups is counted in each, so `total` is
 * counted on its own: each wording once, which is what a reviewer has to do. Sound clips are not
 * sentences: `audio` counts them, each file once, and nothing else does.
 */
export async function coverage() {
  const from = sql`FROM review_items i LEFT JOIN (${latest}) r USING (content_hash) WHERE i.current`;
  const groups = await getDb().execute<Counts & { kind: string; level: string | null }>(sql`
    SELECT i.kind, i.level, ${counts} ${from} AND i.kind NOT IN ('audio', 'usual') GROUP BY i.kind, i.level ORDER BY i.kind, i.level NULLS LAST`);
  const total = await getDb().execute<Counts>(sql`SELECT ${counts} ${from} AND i.kind NOT IN ('audio', 'usual')`);
  const audio = await getDb().execute<Counts>(sql`SELECT ${counts} ${from} AND i.kind = 'audio'`);
  const usual = await getDb().execute<Counts>(sql`SELECT ${counts} ${from} AND i.kind = 'usual'`);
  return { groups: groups.rows, total: total.rows[0], audio: audio.rows[0], usual: usual.rows[0] };
}

/** A break this long between two answers is not time spent reviewing. */
const PAUSE_MS = 5 * 60_000;

/**
 * Minutes of work left on sentences at the pace of the reviews so far: answers per minute, counted
 * over each reviewer's gaps between two answers. The time that went into a `clip` is not counted.
 * Null until there is something to measure.
 */
export function minutesLeft(reviews: { reviewerId: string | null; at: Date; clip?: boolean }[], remaining: number): number | null {
  let [answers, ms] = [0, 0];
  const last = new Map<string | null, number>();
  for (const { reviewerId, at, clip } of [...reviews].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const gap = at.getTime() - (last.get(reviewerId) ?? -Infinity);
    if (gap <= PAUSE_MS && !clip) [answers, ms] = [answers + 1, ms + gap];
    last.set(reviewerId, at.getTime());
  }
  return ms ? Math.ceil((remaining * ms) / answers / 60_000) : null;
}

export async function estimate(remaining: number) {
  const { rows } = await getDb().execute<{ reviewer: string | null; at: string; clip: boolean }>(sql`
    SELECT reviewer_id AS reviewer, created_at AS at,
           EXISTS (SELECT 1 FROM review_items i WHERE i.content_hash = r.content_hash AND i.kind IN ('audio', 'usual')) AS clip
    FROM content_reviews r`);
  return minutesLeft(rows.map((r) => ({ reviewerId: r.reviewer, at: new Date(r.at), clip: r.clip })), remaining);
}

export type Place = { kind: string; ownerId: string; file: string | null; ref: string };
export type Flagged = {
  id: number;
  hash: string;
  state: string;
  hu: string;
  correction: string | null;
  note: string | null;
  createdAt: string;
  /** Where the wording stands now; none if the content no longer has it. */
  places: Place[];
};

/** Every correction no administrator has settled, whatever was answered later. */
export async function flagged(): Promise<Flagged[]> {
  const { rows } = await getDb().execute<Omit<Flagged, 'places'> & Place>(sql`
    SELECT r.id, r.content_hash AS hash, ${stateOf(sql`r.content_hash`)} AS state, r.hu, r.correction, r.note, r.created_at AS "createdAt",
           i.kind, i.owner_id AS "ownerId", i.file, i.ref
    FROM content_reviews r LEFT JOIN review_items i ON i.content_hash = r.content_hash AND i.current
    WHERE r.verdict = 'fix' AND r.settled_at IS NULL AND r.dismissed_at IS NULL
    ORDER BY r.id DESC, i.kind, i.owner_id, i.id`);
  const found = new Map<number, Flagged>();
  for (const { kind, ownerId, file, ref, ...review } of rows) {
    const entry = found.get(review.id) ?? { ...review, createdAt: new Date(review.createdAt).toISOString(), places: [] };
    if (kind) entry.places.push({ kind, ownerId, file, ref });
    found.set(review.id, entry);
  }
  return [...found.values()];
}

export type Answered = { state: string; hash: string; hu: string; en: string | null; audioUrl: string | null; verdict: 'ok' | 'fix' };

/** Sentences and clips with an answer that counts, the latest first; `search` is a part of the sentence. */
export async function answered(search = '', limit = 20): Promise<Answered[]> {
  const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  const { rows } = await getDb().execute<Answered>(sql`
    SELECT r.content_hash AS hash, ${stateOf(sql`r.content_hash`)} AS state, i.hu, i.en, CASE i.kind WHEN 'audio' THEN i.audio_url END AS "audioUrl", r.verdict
    FROM (${latest}) r
    JOIN LATERAL (SELECT kind, hu, en, audio_url FROM review_items x WHERE x.content_hash = r.content_hash AND x.current LIMIT 1) i ON true
    WHERE i.hu ILIKE ${like}
    ORDER BY r.id DESC LIMIT ${limit}`);
  return rows;
}

/**
 * Sets aside everything said about a wording, open corrections too, so that it comes up in the queue
 * again. `state` is what the administrator was shown: false, and nothing changes, if it moved on.
 */
export async function askAgain(hash: string, state: string): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    await lockWording(tx, hash);
    const { rows } = await tx.execute<{ state: string }>(sql`SELECT ${stateOf(sql`${hash}`)} AS state`);
    if (rows[0].state !== state) return false;
    await tx.execute(sql`
      UPDATE content_reviews SET dismissed_at = coalesce(dismissed_at, now()), settled_at = coalesce(settled_at, now())
      WHERE content_hash = ${hash} AND (dismissed_at IS NULL OR settled_at IS NULL)`);
    return true;
  });
}

/** Takes a correction off the report. The answer itself still counts. */
export async function settle(reviewId: number) {
  await getDb().execute(sql`UPDATE content_reviews SET settled_at = now() WHERE id = ${reviewId} AND settled_at IS NULL`);
}
