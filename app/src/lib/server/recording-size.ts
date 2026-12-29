import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { placesOf, filesIn } from '#lib/offline/audio.ts';
import type { Voice } from '#lib/voice.ts';

const known = new Map<string, number>();

async function sizeOf(path: string): Promise<number | null> {
  if (!known.has(path)) {
    const file = await stat(join('static', path.split('?')[0])).catch(() => null);
    if (!file) return null;
    known.set(path, file.size);
  }
  return known.get(path)!;
}

/** How many bytes the recordings and pictures in this content take, in each voice; null if they are not on this machine. */
export async function recordingSize(content: unknown): Promise<Record<Voice, number | null>> {
  const paths = filesIn(JSON.stringify(content));
  const total = async (voice: Voice) => {
    const sizes = await Promise.all(paths.map(async (path) => {
      for (const place of placesOf(path, voice)) {
        const size = await sizeOf(place);
        if (size !== null) return size;
      }
      return null;
    }));
    return sizes.includes(null) ? null : sizes.reduce<number>((sum, size) => sum + size!, 0);
  };
  return { f: await total('f'), m: await total('m') };
}
