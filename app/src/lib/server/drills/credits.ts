import { eq, isNull } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { drillFrames, drills } from '#lib/server/db/schema.ts';
import { licenceUrl } from '#lib/word/licence.ts';

type Recordings = { author: string; licence: string; licenceUrl?: string; words: { hu: string; url: string }[] };

/** A recording the dictionary's build listed has no licence link of its own; CC BY and CC BY-SA must show one. */
export const linked = <T extends { licence: string; licenceUrl?: string }>(c: T): T => ({ ...c, licenceUrl: c.licenceUrl ?? licenceUrl(c.licence) ?? undefined });

/** The human recordings of the sound pairs, by author and licence. */
export async function recordingCredits(): Promise<Recordings[]> {
  const rows = await getDb()
    .select({ frame: drillFrames.frame })
    .from(drillFrames)
    .innerJoin(drills, eq(drills.id, drillFrames.drillId))
    .where(isNull(drills.retiredAt));
  const found = new Map<string, Recordings>();
  for (const { frame } of rows) {
    if (frame.ask !== 'hear' && frame.ask !== 'same') continue;
    for (const { hu, credit } of frame.pairs.flat()) {
      if (!credit) continue;
      const { url, ...by } = linked(credit);
      const key = JSON.stringify([by.author, by.licence]);
      const mine = found.get(key) ?? { ...by, words: [] };
      if (!mine.words.some((w) => w.hu === hu)) mine.words.push({ hu, url });
      found.set(key, mine);
    }
  }
  for (const r of found.values()) r.words.sort((a, b) => a.hu.localeCompare(b.hu, 'hu'));
  return [...found.values()].sort((a, b) => b.words.length - a.words.length);
}
