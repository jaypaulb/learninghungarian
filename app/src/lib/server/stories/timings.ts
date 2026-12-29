// The word times of story clips (app/audio-timings/, made by `npm run audio:timings`).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** `f/<id>` → the times of that clip's words. */
export type Timings = Map<string, number[]>;
export type Times = Partial<Record<'f' | 'm' | 'n', number[]>>;

/** Only the times that were made from the clip the manifest lists now: a clip bought again has none until it is timed again. */
export function loadTimings(dir = 'audio-timings', manifestPath = 'audio-manifest.json'): Timings {
  const timings: Timings = new Map();
  if (!existsSync(dir)) return timings;
  const manifest: Record<string, { files: { voice: string; sha256: string }[] }> = JSON.parse(readFileSync(manifestPath, 'utf8'));
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    const file: Record<string, { sha256: string; ms: number[] }> = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    for (const [clip, { sha256, ms }] of Object.entries(file)) {
      const [voice, id] = clip.split('/');
      if (manifest[id]?.files.some((f) => f.voice === voice && f.sha256 === sha256)) timings.set(clip, ms);
    }
  }
  return timings;
}

/** Each sentence with `times` for those of its voices that have them, one start and end for each token. */
export function withTimes<S extends { audioUrl: string | null; tokens: unknown[] }>(sentences: S[], timings: Timings): (S & { times?: Times })[] {
  return sentences.map((s) => {
    const id = s.audioUrl?.match(/([0-9a-f]{20})\.mp3$/)?.[1];
    const found = (['f', 'm', 'n'] as const).flatMap((voice) => {
      const ms = timings.get(`${voice}/${id}`);
      return ms?.length === 2 * s.tokens.length ? [[voice, ms]] : [];
    });
    return found.length ? { ...s, times: Object.fromEntries(found) as Times } : s;
  });
}
