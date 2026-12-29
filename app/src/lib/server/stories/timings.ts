// The word times of story clips (app/audio-timings/, made by `npm run audio:timings`).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validTimes } from '../../../../scripts/audio-timings-lib.mjs';

/** The times of a clip's words, and which take of the clip they were made from: the start of its checksum. */
export type ClipTimes = { take: string; ms: number[] };
/** `f/<id>` → that clip's times. */
export type Timings = Map<string, ClipTimes>;
export type Times = Partial<Record<'f' | 'm' | 'n', ClipTimes>>;

/**
 * Only the times that were made from the clip the manifest lists now: a clip bought again has none until it is timed again.
 * A file that does not parse is passed over, and so is a clip in it whose times make no sense: no story fails for that.
 */
export function loadTimings(dir = 'audio-timings', manifestPath = 'audio-manifest.json'): Timings {
  const timings: Timings = new Map();
  if (!existsSync(dir)) return timings;
  const manifest: Record<string, { files: { voice: string; sha256: string }[] }> = JSON.parse(readFileSync(manifestPath, 'utf8'));
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    let file: Record<string, { sha256?: unknown; ms?: unknown } | null>;
    try {
      file = Object(JSON.parse(readFileSync(join(dir, name), 'utf8')));
    } catch (error) {
      console.error(`${join(dir, name)} is not read:`, (error as Error).message);
      continue;
    }
    for (const [clip, entry] of Object.entries(file)) {
      const [voice, id] = clip.split('/');
      if (manifest[id]?.files.some((f) => f.voice === voice && f.sha256 === entry?.sha256) && validTimes(entry!.ms)) {
        timings.set(clip, { take: (entry!.sha256 as string).slice(0, 16), ms: entry!.ms as number[] });
      }
    }
  }
  return timings;
}

/** Each sentence with `times` for those of its voices that have them, one start and end for each token. */
export function withTimes<S extends { audioUrl: string | null; tokens: unknown[] }>(sentences: S[], timings: Timings): (S & { times?: Times })[] {
  return sentences.map((s) => {
    const id = s.audioUrl?.match(/([0-9a-f]{20})\.mp3$/)?.[1];
    const found = (['f', 'm', 'n'] as const).flatMap((voice) => {
      const clip = timings.get(`${voice}/${id}`);
      return clip && validTimes(clip.ms, s.tokens.length) ? [[voice, clip]] : [];
    });
    return found.length ? { ...s, times: Object.fromEntries(found) as Times } : s;
  });
}
