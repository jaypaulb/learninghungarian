// The command line tools against bad input and failures: no network, no key, no spend.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
// plain-JS modules shared with the scripts
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { unpack } from '../../../../scripts/asset-bundles.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { addClip, loadManifest, saveManifest, sha256File } from '../../../../scripts/audio-manifest.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { audioId } from '../../../../scripts/audio-lib.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { VOICES } from '../../../../scripts/voices.mjs';

const root = mkdtempSync(join(tmpdir(), 'audio-scripts-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

it('the dialogue fixture of the browser tests uses only recordings kept in git, in both voices', () => {
  // One from a private bundle is missing on a fresh checkout: the saved-dialogue test failed a merge check on 2026-12-28.
  const manifest = loadManifest('audio-manifest.json');
  const story = parse(readFileSync('content/stories/A1/dialogue-test.yaml', 'utf8'));
  for (const { hu } of story.sentences) {
    expect(manifest[audioId(hu)], hu).toMatchObject({ bundle: 'in-git' });
    expect(manifest[audioId(hu)].files.map((f: { voice: string }) => f.voice), hu).toEqual(expect.arrayContaining(['f', 'm']));
  }
});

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
  const generate = (speech: string, extra: Record<string, string> = {}, flags: string[] = []) => {
    const mock = join(root, 'mock.mjs');
    writeFileSync(
      mock,
      `import { appendFileSync, readFileSync } from 'node:fs';
      globalThis.fetch = async (url, init) => {
        if (init.method !== 'POST') return new Response(process.env.ALLOWANCE ?? '{"character_count":0,"character_limit":100000}');
        appendFileSync(${JSON.stringify(posts)}, 'x');
        if (url.includes('text-to-dialogue')) appendFileSync(${JSON.stringify(posts)} + '.dialogue', init.body);
        ${speech}
      };`
    );
    writeFileSync(posts, '');
    const run = spawnSync(process.execPath, ['--import', mock, 'scripts/generate-audio.mjs', '--bundle', 'test', ...flags], {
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
    const refused = generate(`return new Response('')`);
    expect(refused).toMatchObject({ status: 1, posts: 0 });
    expect(refused.output).toContain('not the download that was paid for');
    for (const f of kept) rmSync(join(env.AUDIO_RAW_DIR, `${f}.sha256`));
    const again = generate(`return new Response(readFileSync(${JSON.stringify(clip)}))`);
    expect(again.output).toContain('Audio OK');
    const clips = Object.values(loadManifest(env.AUDIO_MANIFEST) as Record<string, { files: unknown[] }>).flatMap((e) => e.files);
    expect(again.posts).toBe(clips.length - kept.length);
    expect(readdirSync(env.AUDIO_RAW_DIR)).toEqual([]);
  }, 60_000);

  it('refuses a second run in the same folder of downloads, and leaves its lock', () => {
    writeFileSync(join(env.AUDIO_RAW_DIR, 'lock'), '123');
    const run = generate(`return new Response('')`);
    expect(run).toMatchObject({ status: 1, posts: 0 });
    expect(run.output).toContain('Another audio run (process 123)');
    expect(readdirSync(env.AUDIO_RAW_DIR)).toEqual(['lock']);
    rmSync(join(env.AUDIO_RAW_DIR, 'lock'));
  });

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

  it('buys a long talk in parts, joins them with a pause, and after a failure buys only what is missing', () => {
    const talk = ['egy', 'két', 'há'].map((w) => `${`${w} `.repeat(115)}vége.`).join('\n\n'); // 465 + 465 + 350 characters
    writeFileSync(
      join(content, 'exams', 'ecl', 'y.yaml'),
      `{ id: y, exam: ecl, level: A2, title: Y, version: 1, passRule: [{ id: r, label: R, minEach: 0.6 }], sections: [{ id: l, kind: listening, title: L, minutes: 1, points: 1, parts: [
        { audioText: ${JSON.stringify(talk)}, items: [{ id: i, type: fill_blank, points: 1, explanation: e, payload: { prompt: ___, answer: szia } }] }] }] }`
    );
    // 1 s of sound for the first part and 2 s for the last, between two silences of 1 s
    const tones = [1, 2].map((d) => {
      const file = join(root, `tone-${d}.mp3`);
      execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', `sine=d=${d}:r=44100`, '-af', 'adelay=1000,apad=pad_dur=1', '-b:a', '128k', file]);
      return file;
    });
    const sent = join(root, 'sent.log');
    writeFileSync(sent, '');
    const answer = `appendFileSync(${JSON.stringify(sent)}, JSON.parse(init.body).text + '\\0'); return new Response(readFileSync(${JSON.stringify(tones)}[JSON.parse(init.body).text.startsWith('há') ? 1 : 0]));`;

    const secret = generate(answer, { ALLOWANCE: 'body-that-must-not-show' });
    expect(secret).toMatchObject({ status: 1, posts: 0 });
    expect(secret.output).toContain('is not JSON');
    expect(secret.output).not.toContain('body-that');

    // the last part fails in both voices
    const failed = generate(`if (JSON.parse(init.body).text.startsWith('há')) return new Response('', { status: 502 }); ${answer}`);
    expect(failed.status).not.toBe(0);
    expect(failed.posts).toBe(4); // two voices, two parts each: the first is kept
    expect(readdirSync(env.AUDIO_RAW_DIR)).toHaveLength(2);

    const rest = generate(answer);
    expect(rest).toMatchObject({ status: 0, posts: 2 });
    expect(rest.output).toContain('2 clips to add, 700 characters'); // the kept parts are not counted again
    const [first, last] = [talk.slice(0, talk.indexOf('há') - 2), talk.slice(talk.indexOf('há'))];
    expect(readFileSync(sent, 'utf8').split('\0').filter(Boolean).sort()).toEqual([first, first, last, last].sort());
    expect(readdirSync(env.AUDIO_RAW_DIR)).toEqual([]);

    const [id, entry] = Object.entries(loadManifest(env.AUDIO_MANIFEST) as Record<string, { text: string; files: { voice: string }[] }>).find(([, e]) => e.text === talk)!;
    expect(entry.files.map((f) => f.voice)).toEqual(['f', 'm']);
    const log = spawnSync('ffmpeg', ['-i', join(env.AUDIO_DIR, 'f', `${id}.mp3`), '-af', 'silencedetect=n=-35dB:d=0.4', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const pauses = [...log.matchAll(/silence_start: ([\d.]+)[^]*?silence_duration: ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(pauses).toHaveLength(1); // only the pause between the parts: their own silences are gone
    expect(Math.abs(pauses[0][0] - 1.35)).toBeLessThan(0.1); // after the padding and the short tone: the order is right
    expect(Math.abs(pauses[0][1] - 0.7)).toBeLessThan(0.1);
    expect(Math.abs(Number(log.match(/Duration: 00:00:([\d.]+)/)![1]) - 4.3)).toBeLessThan(0.2); // and the long tone follows
    expect(log).toContain('44100 Hz, mono');
  }, 60_000);

  it('counts and buys two parts with the same words once', () => {
    const passage = `${'szó '.repeat(300)}vége.`; // 1,205 characters
    writeFileSync(
      join(content, 'exams', 'ecl', 'y.yaml'),
      readFileSync(join(content, 'exams', 'ecl', 'y.yaml'), 'utf8').replace(/audioText: ".*?"/, `audioText: ${JSON.stringify(`${passage}\n\n${passage}`)}`)
    );
    const clip = resolve('static/audio/f', readdirSync('static/audio/f').find((f) => f.endsWith('.mp3'))!);
    const run = generate(`return new Response(readFileSync(${JSON.stringify(clip)}))`);
    expect(run).toMatchObject({ status: 0, posts: 2 }); // one for each voice
    expect(run.output).toContain('2 clips to add, 2410 characters');
  }, 60_000);

  it('buys a line that both speakers of a dialogue say once in each voice, and not again in the voice it has', () => {
    const line = 'Rendben, köszönöm.'; // 18 characters
    const said = (id: string, speaker: string) => ({
      id, hu: line, en: 'All right, thank you.', speaker,
      tokens: [{ t: 'Rendben', g: 'all right', lemma: 'rendben' }, { t: 'köszönöm', g: 'I thank you', lemma: 'köszön' }]
    });
    mkdirSync(join(content, 'stories', 'A1'), { recursive: true });
    const story = parse(readFileSync('content/stories/A1/dialogue-test.yaml', 'utf8'));
    writeFileSync(join(content, 'stories', 'A1', 'x.yaml'), stringify({ ...story, sentences: [said('s1', 'a'), said('s2', 'b')], phrases: undefined }));
    const manifest = loadManifest(env.AUDIO_MANIFEST);
    addClip(manifest, { text: line, voice: 'n', bundle: 'test', sha256: 'x' });
    saveManifest(manifest, env.AUDIO_MANIFEST);
    const clip = resolve('static/audio/f', readdirSync('static/audio/f').find((f) => f.endsWith('.mp3'))!);
    const answer = `return new Response(readFileSync(${JSON.stringify(clip)}))`;
    const planned = generate(answer, {}, ['--dry-run']);
    expect(planned).toMatchObject({ status: 0, posts: 0 });
    const run = generate(answer);
    expect(run).toMatchObject({ status: 0, posts: 1 });
    for (const { output } of [planned, run]) expect(output).toContain('1 clips to add, 18 characters');
    expect(loadManifest(env.AUDIO_MANIFEST)[audioId(line)].files.map((f: { voice: string }) => f.voice)).toEqual(['m', 'n']);
  }, 60_000);
});

it('times a clip again when the reader would refuse the times it has', () => {
  const dir = mkdtempSync(join(root, 'timings-'));
  const hu = 'Jó napot!';
  const id = audioId(hu);
  for (const d of ['content/stories', 'audio-timings', 'static/audio/f']) mkdirSync(join(dir, d), { recursive: true });
  const clip = join(dir, 'static/audio/f', `${id}.mp3`);
  cpSync(resolve('static/audio/f', readdirSync('static/audio/f').find((f) => f.endsWith('.mp3'))!), clip);
  const sha256 = sha256File(clip);
  writeFileSync(join(dir, 'content/stories/s.yaml'), stringify({ id: 's', sentences: [{ id: 's1', hu, tokens: [{ t: 'Jó' }, { t: 'napot' }] }] }));
  writeFileSync(join(dir, 'audio-manifest.json'), JSON.stringify({ [id]: { text: hu, chars: hu.length, bundle: 'in-git', files: [{ voice: 'f', sha256 }] } }));
  const toTime = (ms: unknown) => {
    writeFileSync(join(dir, 'audio-timings/in-git.json'), JSON.stringify({ [`f/${id}`]: { sha256, ms } }));
    return execFileSync(process.execPath, [resolve('scripts/audio-timings.mjs'), '--story', 's', '--dry-run'], { cwd: dir, encoding: 'utf8' }).split(' clips')[0];
  };
  expect(toTime([0, 100, 200, 300])).toBe('0');
  for (const bad of [[0, 100], [400, 600, null, 1200], [200, 300, 0, 100], undefined]) expect(toTime(bad)).toBe('1');
});
