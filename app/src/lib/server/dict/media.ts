// What a word sounds like (W12): its recording and its first example sentence, for the popover and
// the word page. A Commons recording and a Tatoeba sentence are shown with their credit, always.
import { inArray } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { dictAudio } from '#lib/server/db/schema.ts';
import { dictionaryClip, examplesFor } from './examples';

export type HeadwordClip = { src: string; credit: { author: string; licence: string; sourceUrl: string } | null };
export type WordMedia = { audio?: HeadwordClip; example?: Awaited<ReturnType<typeof examplesFor>>[number] };

/** The recordings of the headwords, by entry id. */
export async function headwordAudio(entryIds: number[]): Promise<Record<number, HeadwordClip>> {
  if (!entryIds.length) return {};
  const clips = await getDb().select().from(dictAudio).where(inArray(dictAudio.entryId, entryIds));
  return Object.fromEntries(
    clips.map((c) => [
      c.entryId,
      { src: dictionaryClip(c.audioId), credit: c.source === 'commons' ? { author: c.author!, licence: c.licence!, sourceUrl: c.sourceUrl! } : null }
    ])
  );
}

/** By entry id; a word with neither is left out. */
export async function wordMedia(entryIds: number[]): Promise<Record<number, WordMedia>> {
  const [clips, examples] = await Promise.all([
    headwordAudio(entryIds),
    Promise.all(entryIds.map(async (id) => [id, (await examplesFor(id, 1))[0]] as const))
  ]);
  const media: Record<number, WordMedia> = {};
  for (const [id, audio] of Object.entries(clips)) media[Number(id)] = { audio };
  for (const [id, example] of examples) if (example) media[id] = { ...media[id], example };
  return media;
}
