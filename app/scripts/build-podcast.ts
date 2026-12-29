// Run after content import and audio:pull. Never synthesize missing clips.
import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { AUDIO_DIR, loadManifest, sha256File } from './audio-manifest.mjs';
import type { Episode } from '../src/lib/server/podcast.ts';

const dir = process.env.PODCAST_DIR || 'dist-audio/podcast';
const manifest = loadManifest();
const limit = process.argv[2] ?? '';
if (process.argv.length > 3 || (limit !== '--all' && !/^[1-9]\d*$/.test(limit))) throw Error('Expected a positive story count or --all');
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const { rows } = await db.query<{ id: string; version: number; clips: string[] }>(`
  SELECT s.id, s.content_version AS version, array_agg(t.audio_url ORDER BY t.position) AS clips
  FROM stories s JOIN story_sentences t ON t.story_id = s.id
  WHERE s.status = 'reviewed' AND s.retired_at IS NULL
  GROUP BY s.id ORDER BY s.provenance->>'validatedOn' DESC NULLS LAST, s.id LIMIT $1`,
  [limit === '--all' ? null : limit]).finally(() => db.end());

function render(urls: string[], voice: string) {
  const inputs = urls.map((url) => {
    const match = /^\/audio\/([fmn])\/([a-f0-9]{20})\.mp3(?:\?v=[a-f0-9]{12}(?:-[a-f0-9]{12})?)?$/.exec(url);
    if (!match) throw Error(`Invalid story clip: ${url}`);
    const [, original, id] = match;
    // The reader swaps f/m only for narration. Dialogue speakers keep their own clips.
    const key = original === 'f' ? voice : original;
    const path = join(AUDIO_DIR, key, id + '.mp3');
    if (sha256File(path) !== manifest[id]?.files.find((f) => f.voice === key)?.sha256) throw Error(`Checksum mismatch: ${path}`);
    return path;
  });
  const filters = inputs.map((_, i) =>
    `[${i}:a]aresample=44100,asetpts=PTS-STARTPTS${i + 1 < inputs.length ? ',apad=pad_dur=0.4' : ''}[s${i}];`
  ).join('') + inputs.map((_, i) => `[s${i}]`).join('') + `concat=n=${inputs.length}:v=0:a=1`;
  const tmp = join(dir, `build-${process.pid}.mp3`);
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-xerror', '-y', ...inputs.flatMap((p) => ['-i', p]),
    '-filter_complex_threads', '1', '-filter_complex', filters, '-ac', '1', '-b:a', '96k', tmp]);
  const duration = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', tmp]));
  if (!(duration > 0)) throw Error('Empty episode');
  const file = sha256File(tmp) + '.mp3';
  renameSync(tmp, join(dir, file));
  return { file, bytes: statSync(join(dir, file)).size, seconds: Math.round(duration) };
}

mkdirSync(dir, { recursive: true });
const episodes: Episode[] = rows.map(({ id, version, clips }) => {
  const start = Date.now();
  const f = render(clips, 'f');
  const m = clips.some((url) => url.startsWith('/audio/f/')) ? render(clips, 'm') : f;
  console.log(id, Date.now() - start, 'ms', f.bytes, m.bytes, 'bytes', f.seconds, m.seconds, 'seconds');
  return { id, version, f, m };
});
const path = join(dir, 'episodes.json');
writeFileSync(path + '.tmp', JSON.stringify(episodes, null, 2));
renameSync(path + '.tmp', path);
