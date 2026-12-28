import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// plain-JS modules shared with the scripts
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { cutParts, group, judge, parseSilence, shortClipProblems, wordErrorRate, words } from '../../../../scripts/audio-qa.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { addClip, loadManifest, saveManifest, sha256File } from '../../../../scripts/audio-manifest.mjs';

describe('comparing text and transcript', () => {
  it('ignores case, punctuation and how numbers are written', () => {
    expect(words('Két alma, 5-kor!')).toEqual(['kettő', 'alma', 'ötkor']);
    expect(wordErrorRate('Huszonöt éves vagyok.', '25 éves vagyok')).toBe(0);
    expect(wordErrorRate('tizenegy óra huszonkét perc', '11 óra 22 perc.')).toBe(0);
    expect(wordErrorRate('tíz óra tizenkét perc', '10 óra, 12 perc.')).toBe(0);
    // Heard as words, the wrong form before a noun still counts.
    expect(wordErrorRate('huszonkét perc', 'huszonkettő perc')).toBeGreaterThan(0);
    expect(wordErrorRate('– Szia! – Szia!', 'Szia, szia.')).toBe(0);
    expect(wordErrorRate('Van egy kisfiunk.', 'Van egy kis fiunk')).toBe(0);
  });
  it('hears dates and ordinals written as digits', () => {
    for (const [text, heard] of [
      ['Augusztus huszadikán tűzijáték van.', 'Augusztus 20-án tűzijáték van.'],
      ['Március tizenötödike ünnep.', 'Március 15-e ünnep.'],
      ['Október huszonharmadika ünnep.', 'Október 23-a ünnep.'],
      ['Május elsején nem dolgozom.', 'Május 1-jén nem dolgozom.'],
      ['A harmadik emeleten lakom.', 'A 3. emeleten lakom.']
    ])
      expect(words(heard)).toEqual(words(text));
    expect(words('5-en vagyunk, 5-kor jövünk')).toEqual(['öten', 'vagyunk', 'ötkor', 'jövünk']);
    expect(judge('Augusztus huszadikán nagy tűzijáték van a Duna fölött.', 'Augustus 20-án nagy tűzi játék van a Duna fölött.', audio(3)).ok).toBe(true);
  });
  it('hears whether a part of a long text was cut off, wherever it ends', () => {
    const part = (w: string) => `${`${w} szó `.repeat(130)}${w} vége.`;
    const [a, b, c] = ['első', 'másik', 'utolsó'].map(part);
    const text = [a, b, c].join('\n\n');
    expect(cutParts(text, text)).toEqual([]);
    expect(cutParts(text, [a, b.slice(0, -100), c].join(' '))).toEqual([2]);
    expect(judge(text, [a.replace(' vége.', ''), b, c].join(' '), audio(200))).toMatchObject({ ok: false, why: 'end of part 1 not heard' });
    expect(cutParts('Rövid.\n\nSzöveg.', 'rövid')).toEqual([]); // one part: judged by its last word
  });
  it('does not let a long text pass with slurred words in it', () => {
    const talk = (n: number, slurred: number) => [...Array(n)].map((_, i) => (i < slurred ? 'sedítség' : 'segítség')).join(' ') + ' vége.';
    // over 250 words: 0.01
    expect(judge(talk(499, 0), talk(499, 5), audio(200)).ok).toBe(true);
    expect(judge(talk(499, 0), talk(499, 6), audio(200))).toMatchObject({ ok: false, why: 'word error rate 0.012' });
    // up to 250 words: 0.15
    expect(judge(talk(249, 0), talk(249, 37), audio(100)).ok).toBe(true);
    expect(judge(talk(249, 0), talk(249, 38), audio(100)).ok).toBe(false);
  });
  it('knows how times, thousands and degrees are written', () => {
    expect(words('08:00-kor, 09:00 után, 10:00 óra')).toEqual(words('Nyolckor, kilenc után, tíz óra'));
    expect(words('50 000 méh és 120 000 forint')).toEqual(words('ötvenezer méh és százhúszezer forint'));
    expect(words('18°C a jó')).toEqual(words('tizennyolc fok a jó'));
    expect(words('08:30')).not.toEqual(words('nyolc'));
  });
  it('counts missing, added and changed words', () => {
    expect(wordErrorRate('Ma nem megyek haza.', 'Ma nem megyek')).toBe(0.25);
    expect(wordErrorRate('Ma nem megyek haza.', 'Ma nem megyek haza most')).toBe(0.25);
    expect(wordErrorRate('Ma nem megyek haza.', '')).toBe(1);
  });
});

/** A padded clip: 0.3 s of silence, `speech`, 0.2 s of silence. */
const audio = (speech: number, gap = 0) => ({
  duration: speech + 0.5,
  silences: [{ start: 0, end: 0.3 }, ...(gap ? [{ start: 0.5, end: 0.5 + gap }] : []), { start: 0.3 + speech, end: speech + 0.5 }]
});

describe('rules', () => {
  it('judges one and two words by their sound, not the transcript', () => {
    expect(judge('nyolc', 'Dolz', audio(0.8)).ok).toBe(true);
    expect(judge('Jó napot!', '', audio(1.2)).ok).toBe(true);
    expect(shortClipProblems(audio(0.3))).toEqual(['0.30 s long']);
    expect(shortClipProblems(audio(4))).toEqual(['4.00 s long']);
    expect(shortClipProblems(audio(2, 0.7))).toEqual(['0.70 s of silence in the middle']);
    expect(shortClipProblems(audio(2, 0.5))).toEqual([]);
    expect(shortClipProblems({ duration: 1, silences: [{ start: 0, end: 1 }] })).toEqual(['no sound']);
  });
  it('passes three words or more at a word error rate of 0.15 or less', () => {
    const seven = 'egy két három négy öt hat hét';
    expect(judge(seven, 'egy két három négy öt hat hét', audio(2)).ok).toBe(true);
    expect(judge(seven, 'egy két három négy hat hét', audio(2)).ok).toBe(true); // 1 of 7
    expect(judge(seven, 'egy két három négy öt hat', audio(2))).toMatchObject({ ok: false, why: 'last word not heard' });
    expect(judge('Ez egy alma.', 'Ez egy', audio(2)).ok).toBe(false);
  });
  it('deducts padding only from generated clips', () => {
    const recording = { duration: 0.6, silences: [] };
    expect(shortClipProblems(recording, 0)).toEqual([]);
    expect(shortClipProblems(recording)).toEqual(['0.10 s long']);
  });
  it('sorts failed clips by how suspect they are', () => {
    expect(group('Hány éves vagy? Huszonnyolc éves vagyok.', 'Hány éves vagy?', 'last word not heard')).toBe('May be cut short');
    expect(group('bocsánat', 'Bocsánat', '0.64 s of silence in the middle')).toBe('Long pauses, length or silence');
  });
  it('reads ffmpeg silences, also one that runs to the end', () => {
    const log = 'Duration: 00:00:01.50, x\nsilence_start: 0\nsilence_end: 0.3 |\nsilence_start: 1.2\n';
    expect(parseSilence(log)).toEqual({ duration: 1.5, silences: [{ start: 0, end: 0.3 }, { start: 1.2, end: 1.5 }] });
  });
});

describe('audio:qa', () => {
  const root = mkdtempSync(join(tmpdir(), 'audio-qa-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const text = 'Ez egy alma.';
  const tone = join(root, 'tone.mp3');
  const good = join(root, 'good.mp3');
  beforeAll(() => {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=duration=1', tone]);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=1.5', good]);
  });

  /** A manifest with one new clip (f) and one committed clip (m), both holding `tone`. */
  function fixture(spoken = text) {
    const dir = mkdtempSync(join(root, 'case-'));
    const path = join(dir, 'manifest.json');
    const manifest = {};
    for (const [voice, bundle] of [['f', 'new'], ['m', 'in-git']]) {
      mkdirSync(join(dir, 'audio', voice), { recursive: true });
      addClip(manifest, { text: spoken, voice, bundle, sha256: sha256File(tone) });
    }
    const [id] = Object.keys(manifest);
    for (const voice of ['f', 'm']) copyFileSync(tone, join(dir, 'audio', voice, `${id}.mp3`));
    saveManifest(manifest, path);
    const posts = join(dir, 'posts');
    writeFileSync(posts, '');

    /** `heard` lists the transcriber's answers in order; `speech` is what a purchase returns. */
    const qa = (args: string[], heard: unknown[], speech = `readFileSync(${JSON.stringify(good)})`) => {
      const mock = join(dir, 'mock.mjs');
      writeFileSync(
        mock,
        `import { appendFileSync, readFileSync } from 'node:fs';
        const heard = ${JSON.stringify(heard)};
        globalThis.fetch = async (url) => {
          if (url.includes('/asr')) return Response.json(heard.shift() ?? {});
          if (url.includes('subscription')) return Response.json({ character_count: 0, character_limit: 100000 });
          appendFileSync(${JSON.stringify(posts)}, 'x');
          return new Response(${speech});
        };`
      );
      const run = spawnSync(process.execPath, ['--import', mock, 'scripts/audio-qa.mjs', '--report', join(dir, 'report.md'), ...args], {
        env: { PATH: process.env.PATH, AUDIO_DIR: join(dir, 'audio'), AUDIO_MANIFEST: path, AUDIO_RAW_DIR: join(dir, 'raw'), ELEVENLABS_API_KEY: 'dummy' } as unknown as NodeJS.ProcessEnv,
        encoding: 'utf8'
      });
      return { status: run.status, output: run.stdout + run.stderr, bought: readFileSync(posts, 'utf8').length };
    };
    const clips = () => loadManifest(path)[id].files;
    return { dir, path, id, qa, clips };
  }
  const bad = (n: number) => ({ text: `valami más ${n}` });
  const right = { text: 'Ez egy alma' };

  it('replaces a failing new clip when asked to, never a committed one', () => {
    const { dir, id, qa, clips } = fixture();
    const run = qa(['--regen'], [bad(1), bad(2), right, right]);
    expect(run).toMatchObject({ status: 0, bought: 2 });
    const [f, m] = clips();
    expect(f).toMatchObject({ qa: 'pass', tries: 2 });
    expect(f.sha256).toBe(sha256File(join(dir, 'audio', 'f', `${id}.mp3`)));
    expect(f.sha256).not.toBe(sha256File(tone));
    expect(m).toMatchObject({ qa: 'pass' });
    expect(m.tries).toBeUndefined();
    expect(readFileSync(join(dir, 'report.md'), 'utf8')).toContain('| pass | 2 |');
  }, 60_000);

  it('buys nothing unless asked, and a dry run writes nothing', () => {
    const { dir, path, qa, clips } = fixture();
    const before = readFileSync(path, 'utf8');
    const dry = qa(['--dry-run'], [bad(1)]);
    expect(dry).toMatchObject({ status: 0, bought: 0 });
    expect(dry.output).toContain(`${text.length} characters for one take of each`);
    expect(readFileSync(path, 'utf8')).toBe(before);
    expect(() => readFileSync(join(dir, 'report.md'))).toThrow();
    expect(qa([], [bad(1), bad(2)])).toMatchObject({ status: 0, bought: 0 });
    expect(clips().map((c: { qa?: string }) => c.qa)).toEqual(['flagged', 'listen']);
  }, 60_000);

  it('stops the run on an answer without a transcript, and buys nothing', () => {
    for (const answer of [{}, { text: ' ' }]) {
      const { path, qa } = fixture();
      const before = readFileSync(path, 'utf8');
      const run = qa(['--regen'], [answer]);
      expect(run.status).not.toBe(0);
      expect(run.output).toContain('gave no transcript');
      expect(run.bought).toBe(0);
      expect(readFileSync(path, 'utf8')).toBe(before);
    }
  }, 60_000);

  it('uses a paid download before it buys another', () => {
    const { dir, id, qa, clips } = fixture();
    const broken = qa(['--regen'], [bad(1)], `'not audio'`);
    expect(broken.status).not.toBe(0);
    expect(broken.output).toContain('paid download is kept');
    const raw = join(dir, 'raw', `qa-f-${id}.mp3`);
    copyFileSync(good, raw); // repaired
    rmSync(`${raw}.sha256`);
    expect(qa(['--regen'], [bad(1), right, right])).toMatchObject({ status: 0, bought: 1 });
    expect(clips()[0]).toMatchObject({ qa: 'pass', tries: 1 });
  }, 60_000);

  it('joins the paid parts of a last take that failed to join, and buys nothing', () => {
    const { dir, path, id, qa, clips } = fixture(`${'egy '.repeat(300)}vége.\n\n${'két '.repeat(300)}vége.`);
    const manifest = loadManifest(path);
    manifest[id].files[0].tries = 2;
    saveManifest(manifest, path);
    const broken = qa(['--regen'], [bad(1)], `'not audio'`);
    expect(broken).toMatchObject({ bought: 2 });
    expect(broken.output).toContain('paid parts are kept');
    const parts = join(dir, 'raw', `qa-f-${id}.mp3.parts`);
    for (const f of readdirSync(parts)) f.endsWith('.sha256') ? rmSync(join(parts, f)) : copyFileSync(good, join(parts, f)); // repaired
    expect(qa(['--regen'], [bad(1), bad(2), bad(3)])).toMatchObject({ status: 0, bought: 2 });
    expect(clips()[0]).toMatchObject({ qa: 'listen', tries: 3 });
    expect(readdirSync(join(dir, 'raw'))).toEqual([]); // a used take leaves no parts for the next
  }, 60_000);

  it('stops buying when a new take is heard the same', () => {
    const { qa, clips } = fixture();
    expect(qa(['--regen'], [bad(1), bad(1), right])).toMatchObject({ status: 0, bought: 1 });
    expect(clips()[0]).toMatchObject({ qa: 'listen' });
    expect(clips()[0].why).toContain('heard the same');
  }, 60_000);
});
