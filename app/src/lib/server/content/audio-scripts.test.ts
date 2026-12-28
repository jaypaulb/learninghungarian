// The command line tools against bad input and failures: no network, no key, no spend.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// plain-JS modules shared with the scripts
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { unpack } from '../../../../scripts/asset-bundles.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { loadManifest, sha256File } from '../../../../scripts/audio-manifest.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { VOICES } from '../../../../scripts/audio-lib.mjs';

const root = mkdtempSync(join(tmpdir(), 'audio-scripts-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('manifest names are checked before they become paths', () => {
  const load = (id: string, voice: string, bundle: string) => {
    const file = join(root, 'bad.json');
    writeFileSync(file, JSON.stringify({ [id]: { text: 't', chars: 1, bundle, files: [{ voice, sha256: 'x' }] } }));
    return () => loadManifest(file);
  };
  const id = 'a'.repeat(20);
  it('rejects a bad id, voice or bundle', () => {
    expect(load(id, 'f', 'one')).not.toThrow();
    expect(load('../../etc', 'f', 'one')).toThrow('bad id');
    expect(load(id, '../..', 'one')).toThrow('unknown voice');
    expect(load(id, 'f', '../x')).toThrow('bad bundle name');
  });
});

describe('unpacking a bundle', () => {
  const name = `f/${'b'.repeat(20)}.mp3`;
  const out = join(root, 'out');
  let good = '';

  /** An archive whose member `name` is whatever `make` creates. */
  const archive = (label: string, make: (path: string, dir: string) => void) => {
    const dir = join(root, label);
    mkdirSync(join(dir, 'f'), { recursive: true });
    make(join(dir, name), dir);
    const file = join(root, `${label}.tar`);
    // `first` goes in before the clip, so a hard link to it is stored as a link
    execFileSync('tar', ['-cf', file, '-C', dir, ...(existsSync(join(dir, 'first')) ? ['first'] : []), name]);
    return file;
  };
  const unchanged = (file: string) => {
    expect(() => unpack(file, [{ name, sha256: good }], out)).toThrow();
    expect(readFileSync(join(out, name), 'utf8')).toBe('mine');
    expect(readdirSync(out)).toEqual(['f']); // no staging folder left
  };

  beforeAll(() => {
    mkdirSync(join(out, 'f'), { recursive: true });
    writeFileSync(join(out, name), 'mine');
    writeFileSync(join(root, 'wanted'), 'wanted');
    good = sha256File(join(root, 'wanted'));
  });

  it('refuses a wrong checksum', () => unchanged(archive('wrong', (p) => writeFileSync(p, 'other'))));
  // the link's target has the right bytes: only its being a link can refuse it
  it('refuses a symbolic link', () => unchanged(archive('soft', (p) => symlinkSync(join(root, 'wanted'), p))));
  it('refuses a hard link', () =>
    unchanged(
      archive('hard', (p, dir) => {
        writeFileSync(join(dir, 'first'), 'wanted');
        linkSync(join(dir, 'first'), p);
      })
    ));
  it('refuses a folder in place of a clip', () => unchanged(archive('folder', (p) => mkdirSync(p))));
  it('refuses a cut-off archive', () => {
    const file = archive('cut', (p) => writeFileSync(p, 'wanted'));
    writeFileSync(file, readFileSync(file).subarray(0, 515));
    unchanged(file);
  });
  it('moves a good clip into place', () => {
    unpack(archive('good', (p) => writeFileSync(p, 'wanted')), [{ name, sha256: good }], out);
    expect(readFileSync(join(out, name), 'utf8')).toBe('wanted');
    expect(readdirSync(out)).toEqual(['f']);
  });
});

describe('audio:generate', () => {
  const content = join(root, 'content');
  const env = {
    PATH: process.env.PATH,
    CONTENT_DIR: content,
    AUDIO_DIR: join(root, 'audio'),
    AUDIO_MANIFEST: join(root, 'manifest.json'),
    AUDIO_RAW_DIR: join(root, 'raw'),
    ELEVENLABS_API_KEY: 'dummy-key'
  };
  const posts = join(root, 'posts.log');

  /** Run the script with `fetch` replaced: `speech` is the body of a function answering a synthesis. */
  const generate = (speech: string, extra: Record<string, string> = {}) => {
    const mock = join(root, 'mock.mjs');
    writeFileSync(
      mock,
      `import { appendFileSync, readFileSync } from 'node:fs';
      globalThis.fetch = async (url, init) => {
        if (init.method !== 'POST') return new Response('{"character_count":0,"character_limit":100000}');
        appendFileSync(${JSON.stringify(posts)}, 'x');
        if (url.includes('text-to-dialogue')) appendFileSync(${JSON.stringify(posts)} + '.dialogue', init.body);
        ${speech}
      };`
    );
    writeFileSync(posts, '');
    const run = spawnSync(process.execPath, ['--import', mock, 'scripts/generate-audio.mjs', '--bundle', 'test'], {
      env: { ...env, ...extra } as unknown as NodeJS.ProcessEnv,
      encoding: 'utf8'
    });
    return { status: run.status, output: run.stdout + run.stderr, posts: readFileSync(posts, 'utf8').length };
  };

  beforeAll(() => {
    mkdirSync(join(content, 'A1', 'foundation'), { recursive: true });
    for (const f of ['_module.yaml', 'smoke-test.yaml']) cpSync(`content/A1/foundation/${f}`, join(content, 'A1', 'foundation', f));
    cpSync('content/skills.yaml', join(content, 'skills.yaml'));
    writeFileSync(env.AUDIO_MANIFEST, '{}');
  });

  it('never prints a key that is not one line', () => {
    const run = generate('return new Response("")', { ELEVENLABS_API_KEY: 'dummy-secret-one\ndummy-secret-two' });
    expect(run.status).not.toBe(0);
    expect(run.output).toContain('not a single line');
    expect(run.output).not.toContain('dummy-secret');
  });

  it('reports a failed synthesis without its body, and does not send it again', () => {
    const run = generate(`return new Response('body-that-must-not-show', { status: 502 })`);
    expect(run.status).not.toBe(0);
    expect(run.output).toContain('502 (server error)');
    expect(run.output).not.toContain('body-that-must-not-show');
    expect(run.posts).toBeLessThanOrEqual(4); // one for each of the four workers, no retry
  });

  it('keeps a paid download that ffmpeg could not process, and finishes from it', () => {
    const broken = generate(`return new Response('not audio')`);
    expect(broken.status).not.toBe(0);
    const kept = readdirSync(env.AUDIO_RAW_DIR).filter((f) => /^[fmn]-[0-9a-f]{20}\.mp3$/.test(f));
    expect(kept).toHaveLength(broken.posts);

    // repair the kept downloads; the next run must not buy those again
    const clip = resolve('static/audio/f', readdirSync('static/audio/f').find((f) => f.endsWith('.mp3'))!);
    for (const f of kept) cpSync(clip, join(env.AUDIO_RAW_DIR, f));
    const again = generate(`return new Response(readFileSync(${JSON.stringify(clip)}))`);
    expect(again.output).toContain('Audio OK');
    const clips = Object.values(loadManifest(env.AUDIO_MANIFEST) as Record<string, { files: unknown[] }>).flatMap((e) => e.files);
    expect(again.posts).toBe(clips.length - kept.length);
    expect(readdirSync(env.AUDIO_RAW_DIR)).toEqual([]);
  }, 60_000);

  it('buys a dialogue of an exam as one clip, its lines in turn in the two voices', () => {
    mkdirSync(join(content, 'exams', 'ecl'), { recursive: true });
    writeFileSync(
      join(content, 'exams', 'ecl', 'x.yaml'),
      `{ id: x, exam: ecl, level: A2, title: X, version: 1, passRule: [{ id: r, label: R, minEach: 0.6 }], sections: [{ id: l, kind: listening, title: L, minutes: 1, points: 1, parts: [
        { dialogue: true, audioText: "– Szia!\\n– Jó napot!\\n– Hogy van?", items: [{ id: i, type: fill_blank, points: 1, explanation: e, payload: { prompt: ___, answer: szia } }] }] }] }`
    );
    const clip = resolve('static/audio/f', readdirSync('static/audio/f').find((f) => f.endsWith('.mp3'))!);
    const run = generate(`return new Response(readFileSync(${JSON.stringify(clip)}))`);
    expect(run).toMatchObject({ status: 0, posts: 1 });
    expect(JSON.parse(readFileSync(`${posts}.dialogue`, 'utf8')).inputs).toEqual([
      { text: 'Szia!', voice_id: VOICES.f.id },
      { text: 'Jó napot!', voice_id: VOICES.m.id },
      { text: 'Hogy van?', voice_id: VOICES.f.id }
    ]);
    const entry = Object.values(loadManifest(env.AUDIO_MANIFEST) as Record<string, { text: string; files: { voice: string }[] }>).find((e) => e.text.startsWith('–'));
    expect(entry?.files.map((f) => f.voice)).toEqual(['d']);
  }, 60_000);
});
