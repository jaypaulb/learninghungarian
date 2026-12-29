// What native speakers have confirmed. The label is worked out from content_reviews every time:
// the importer writes a lesson's status from YAML on each start, so it cannot be stored there.
import { sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';

/** Per owner: the distinct sentences its page shows, and how many have `ok` as their latest review. */
async function shares(kind: string, ownerId?: string) {
  const { rows } = await getDb().execute<{ owner_id: string; total: number; ok: number }>(sql`
    SELECT i.owner_id, count(*)::int AS total, count(*) FILTER (WHERE r.verdict = 'ok')::int AS ok
    FROM (SELECT DISTINCT owner_id, content_hash FROM review_items
          WHERE current AND on_page AND kind = ${kind} ${ownerId === undefined ? sql`` : sql`AND owner_id = ${ownerId}`}) i
    LEFT JOIN LATERAL (SELECT verdict FROM content_reviews c
                       WHERE c.content_hash = i.content_hash AND c.dismissed_at IS NULL
                       ORDER BY c.id DESC LIMIT 1) r ON true
    GROUP BY i.owner_id`);
  return rows;
}

/** The share of the owner's current sentences whose latest review is `ok`; 0 if it has none. */
export async function confirmedShare(kind: string, ownerId: string): Promise<number> {
  const [row] = await shares(kind, ownerId);
  return row ? row.ok / row.total : 0;
}

/** The clips of an owner whose latest review is `ok`: the only ones a learner may hear. `voice` is their folder. */
export async function confirmedClips(ownerId: string): Promise<{ word: string; voice: string; url: string }[]> {
  const { rows } = await getDb().execute<{ word: string; voice: string; url: string }>(sql`
    SELECT i.hu AS word, split_part(i.audio_url, '/', 3) AS voice, i.audio_url AS url
    FROM review_items i
    JOIN LATERAL (SELECT verdict FROM content_reviews c
                  WHERE c.content_hash = i.content_hash AND c.dismissed_at IS NULL
                  ORDER BY c.id DESC LIMIT 1) r ON r.verdict = 'ok'
    WHERE i.current AND i.kind = 'audio' AND i.owner_id = ${ownerId}`);
  return rows;
}

export const isVerified = async (kind: string, ownerId: string) => (await confirmedShare(kind, ownerId)) === 1;

/** The ids of every verified owner of a kind, for lists. */
export const verifiedOwners = async (kind: string) =>
  new Set((await shares(kind)).filter((r) => r.ok === r.total).map((r) => r.owner_id));
