import { describe, it, expect } from 'vitest';
import { reviewRows, wordingHash } from '../../../../scripts/review-items.mjs';
import { contentTypes } from '../../../../scripts/content-types.mjs';

const rowsOf = (name: string) => {
  const type = contentTypes.find((t) => t.name === name)!;
  return reviewRows(type, type.discover('content', { includeDrafts: false }), { contentDir: 'content', manifest: {} });
};

describe('review rows from the real content', () => {
  it('hashes the wording, whatever its spacing or encoding', () => {
    expect(wordingHash(' Jó  nap ')).toBe(wordingHash('Jó nap'.normalize('NFD')));
    expect(wordingHash('Jó nap')).not.toBe(wordingHash('jó nap'));
  });

  it('gives every row an owner, and lessons their level', () => {
    for (const type of contentTypes) {
      const rows = rowsOf(type.name);
      expect(rows.every((r) => r.owner_id && r.hu), type.name).toBe(true);
    }
    const lessons = rowsOf('course');
    expect(lessons.find((r) => r.owner_id === 'a1-greetings')).toMatchObject({ kind: 'lesson', level: 'A1' });
    // word tiles are parts of the sentence, which is queued itself
    expect(lessons.some((r) => r.ref.includes('payload.words['))).toBe(false);
    // several tasks share one file: each keeps its own id and level
    expect(new Set(rowsOf('writing').map((r) => r.owner_id)).size).toBeGreaterThan(1);
    expect(rowsOf('wordlists')).toEqual([]);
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
