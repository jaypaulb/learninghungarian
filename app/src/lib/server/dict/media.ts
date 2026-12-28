// What a word sounds like (W12): its recording and its first example sentence, for the popover and
// the word page. A Commons recording and a Tatoeba sentence are shown with their credit, always.
import { inArray } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { dictAudio } from '$lib/server/db/schema';
import { examplesFor } from './examples';

export type WordMedia = {
  audio?: { src: string; credit: { author: string; licence: string; sourceUrl: string } | null };
  example?: Awaited<ReturnType<typeof examplesFor>>[number];
};

/** By entry id; a word with neither is left out. */
export async function wordMedia(entryIds: number[]): Promise<Record<number, WordMedia>> {
  if (!entryIds.length) return {};
  const [clips, examples] = await Promise.all([
    getDb().select().from(dictAudio).where(inArray(dictAudio.entryId, entryIds)),
    Promise.all(entryIds.map(async (id) => [id, (await examplesFor(id, 1))[0]] as const))
  ]);
  const media: Record<number, WordMedia> = {};
  for (const c of clips) {
    media[c.entryId] = {
      audio: {
        src: `/audio/${c.audioId}.mp3`,
        credit: c.source === 'commons' ? { author: c.author!, licence: c.licence!, sourceUrl: c.sourceUrl! } : null
      }
    };
  }
  for (const [id, example] of examples) if (example) media[id] = { ...media[id], example };
  return media;
}
