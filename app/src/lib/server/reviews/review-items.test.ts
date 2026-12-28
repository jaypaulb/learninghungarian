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
});
