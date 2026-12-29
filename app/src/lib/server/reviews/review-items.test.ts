import { describe, it, expect } from 'vitest';
import { reviewRows, wordingHash } from '../../../../scripts/review-items.mjs';
import { readUsual } from '../../../../scripts/dict/usual.mjs';
import { audioId } from '../../../../scripts/audio-lib.mjs';
import { contentTypes } from '../../../../scripts/content-types.mjs';

const rowsOf = (name: string) => {
  const type = contentTypes.find((t) => t.name === name)!;
  return reviewRows(type, type.discover('content', { includeDrafts: false }), { contentDir: 'content', manifest: {} });
};

describe('sound clips', () => {
  const type = contentTypes.find((t) => t.name === 'drills')!;
  const word = (hu: string) => ({ hu, en: `English of ${hu}` });
  const docs = [{ id: 'd', file: 'content/drills/d.yaml', level: 'A1', title: 'D', frames: [{ id: 'which', ask: 'hear', pairs: [[word('kor'), word('kór')]] }] }];
  const clips = (sha256: string) => {
    const files = ['f', 'n', 'commons', 'f3'].map((voice) => ({ voice, sha256: `${voice}-${sha256}` }));
    const manifest = { [audioId('kor')]: { text: 'kor', chars: 3, bundle: 'b', files } };
    return reviewRows(type, docs, { contentDir: 'content', manifest }).filter((r) => r.kind === 'audio');
  };

  it('are one row a file, under its checksum: made again, a clip is a new row', () => {
    // `n` is the speaker of `f` again, and is not played.
    expect(clips('1').map((r) => r.ref)).toEqual(['f/kor', 'commons/kor', 'f3/kor']);
    expect(clips('1')[0]).toMatchObject({ owner_id: 'd', hu: 'kor', en: 'English of kor\nnot “kór” (English of kór)', audio_url: `/audio/f/${audioId('kor')}.mp3?v=f-1`, content_hash: 'f-1' });
    expect(clips('2')[0].content_hash).toBe('f-2');
    // The address too, or a browser could play the old take from its cache.
    expect(clips('2')[0].audio_url).toBe(`/audio/f/${audioId('kor')}.mp3?v=f-2`);
  });
});

describe('review rows from the real content', () => {
  it('hashes the wording, whatever its spacing or encoding', () => {
    expect(wordingHash(' Jó  nap ')).toBe(wordingHash('Jó nap'.normalize('NFD')));
    expect(wordingHash('Jó nap')).not.toBe(wordingHash('jó nap'));
  });

  const rowsByType = contentTypes.map(({ name }) => ({ name, rows: rowsOf(name) }));
  it.each(rowsByType)('gives every $name row an owner', ({ rows }) => {
    expect(rows.every((r) => r.owner_id && r.hu)).toBe(true);
  });

  it('gives lessons their level and writing tasks their own ids', () => {
    const lessons = rowsByType.find(({ name }) => name === 'course')!.rows;
    expect(lessons.find((r) => r.owner_id === 'a1-greetings')).toMatchObject({ kind: 'lesson', level: 'A1' });
    // word tiles are parts of the sentence, which is queued itself
    expect(lessons.some((r) => r.ref.includes('payload.words['))).toBe(false);
    // several tasks share one file: each keeps its own id and level
    expect(new Set(rowsByType.find(({ name }) => name === 'writing')!.rows.map((r) => r.owner_id)).size).toBeGreaterThan(1);
  });

  it('queues just the frequency choices, with a separate identity for each cell and order', () => {
    const rows = rowsOf('wordlists');
    const pairs = [...readUsual().values()].flat().filter((r) => r.source === 'frequency');
    expect(rows).toHaveLength(pairs.length);
    expect(rows.map((r) => r.hu).sort()).toEqual(pairs.map((r) => `${r.lemma}\n${r.forms.join(' → ')}`).sort());
    expect(new Set(rows.map((r) => r.content_hash)).size).toBe(rows.length);
    expect(rows.every((r) => r.kind === 'usual' && !r.on_page && !r.audio_url)).toBe(true);
  });

  it('confirms what is displayed together with its English, so that changing either asks again', () => {
    const type = (name: string) => contentTypes.find((t) => t.name === name)!;
    /** The hashes of one type's rows, before and after `change` edits its documents. */
    const hashes = (name: string, change: (docs: any) => void, keep: (r: { ref: string; hu: string; owner_id: string }) => boolean) => {
      const docs = type(name).discover('content', { includeDrafts: false });
      const read = () => reviewRows(type(name), docs, { contentDir: 'content', manifest: {} }).filter(keep);
      const before = read();
      change(docs);
      return { before, after: read() };
    };

    // A table row: the Hungarian keeps its own brackets, and the English cell beside it counts.
    const table = hashes(
      'course',
      ({ lessons }) => {
        const rows = lessons.find((l: any) => l.id === 'a1-greetings').blocks.flatMap((b: any) => b.payload.rows ?? []);
        rows.find((r: string[]) => r[0] === 'Köszönöm (szépen).')[1] = 'Cheers.';
      },
      (r) => r.owner_id === 'a1-greetings' && r.hu === 'Köszönöm (szépen).'
    );
    expect(table.before).toHaveLength(1);
    expect(table.after[0].content_hash).not.toBe(table.before[0].content_hash);

    // The correct English option of a listening exercise.
    let at = '';
    const listening = hashes(
      'course',
      ({ lessons }) => {
        const ex = lessons.find((l: any) => l.id === 'a1-greetings').exercises.find((e: any) => e.type === 'listening' && e.payload.options);
        at = `exercises[${ex.id}].payload.audioText`;
        ex.payload.options[ex.payload.correctIndex] = 'Something else!';
      },
      (r) => r.owner_id === 'a1-greetings' && r.ref === at
    );
    // `at` is only known once the change has run, so read the rows again from a fresh import.
    const fresh = rowsOf('course').find((r) => r.owner_id === 'a1-greetings' && r.ref === at)!;
    expect(listening.after[0].content_hash).not.toBe(fresh.content_hash);

    // The English of a drill frame, its explanation included.
    const drill = hashes(
      'drills',
      (docs) => (docs.find((d: any) => d.id === 'drill-vowel-harmony').frames.find((f: any) => f.id === 'ben-december').why = 'Another rule.'),
      (r) => r.ref === 'frames[ben-december].hu'
    );
    expect(drill.after[0].content_hash).not.toBe(drill.before[0].content_hash);
  });

  it('shows nothing of a grammar page that is taken down', () => {
    const grammar = contentTypes.find((t) => t.name === 'grammar')!;
    const docs = grammar.discover('content', { includeDrafts: false }).map((d: any) => ({ ...d, retired: true }));
    expect(reviewRows(grammar, docs, { contentDir: 'content', manifest: {} })).toEqual([]);
  });
});
