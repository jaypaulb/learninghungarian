import { describe, expect, it } from 'vitest';
import { courseVocab, levelOfRank, pickEntry, unreviewed } from '../../../../scripts/dict/build-levels.mjs';
import { LEVELS, byMeaning, readLabelledLists, readLevelsFile, readThemes } from '../../../../scripts/dict/levels.mjs';
import { allowedLemmas } from './levels';

const rows = readLevelsFile();
const levelled = rows.filter((r) => r.level);
const entry = (lemma: string, pos: string, gloss = '') => ({ lemma, pos, gloss });

describe('the committed level lists', () => {
  it('have about 5,000 levelled words, none above B2, each word and part of speech once', () => {
    expect(levelled.length).toBeGreaterThanOrEqual(5000);
    expect(levelled.every((r) => (LEVELS as string[]).includes(r.level!))).toBe(true);
    expect(new Set(rows.map((r) => `${r.lemma}\t${r.pos}`)).size).toBe(rows.length);
  });

  it('keep the rank of every ranked word, levelled or not', () => {
    const ranks = [...new Set(rows.flatMap((r) => (r.rank ? [r.rank] : [])))];
    expect(ranks.length).toBeGreaterThan(10_000);
    expect(Math.max(...ranks)).toBe(ranks.length);
    expect(rows.some((r) => !r.level && r.rank! > 5000)).toBe(true);
  });

  it('give an excluded word its rank and no level', () => {
    const { excluded } = readLabelledLists('content/wordlists');
    expect(excluded.has('kurva')).toBe(true);
    expect(levelled.filter((r) => excluded.has(r.lemma))).toEqual([]);
    expect(allowedLemmas('B2').has('kurva')).toBe(false);
    expect(rows.find((r) => r.lemma === 'kurva' && r.rank)).toBeDefined();
  });

  it('put hold (moon), cica (kitty) and every theme word at A1', () => {
    const a1 = allowedLemmas('A1');
    const themes = readThemes('content/wordlists/themes').map((t) => t.word);
    // A listed capitalised or inflected word is in the list under the dictionary's spelling.
    expect(themes.filter((w) => !a1.has(w))).toEqual([]);
    expect(a1.has('hold') && a1.has('cica')).toBe(true);
  });

  it('put every single-word vocab: item of the A1 lessons at A1', () => {
    const a1 = allowedLemmas('A1');
    const words = courseVocab('content')
      .filter((c) => c.level === 'A1' && !c.front.includes(' '))
      // vagyok (I am) has no entry of its own: it is a form of van.
      .map((c) => (c.front === 'vagyok' ? 'van' : c.front));
    expect(words.length).toBeGreaterThan(20);
    expect(words.filter((w) => !a1.has(w))).toEqual([]);
  });

  it('grow with the level', () => {
    const sizes = LEVELS.map((l) => allowedLemmas(l as 'A1').size);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(allowedLemmas('A1').size).toBeLessThan(allowedLemmas('B2').size);
  });
});

describe('the builder', () => {
  it('names the labelled words that are on neither reviewed list', () => {
    const lists = { excluded: new Set(['b']), kept: new Set(['c']) };
    expect(unreviewed(['d', 'c', 'b', 'a', 'a'], new Set(['a', 'b', 'c', 'e']), lists)).toEqual(['a']);
  });

  it('turns a rank into a level', () => {
    expect([1, 600, 601, 1500, 1501, 3000, 3001, 5000, 5001].map(levelOfRank)).toEqual([
      'A1', 'A1', 'A2', 'A2', 'B1', 'B1', 'B2', 'B2', undefined
    ]);
  });

  it('gives an ambiguous form to the word the language service names', () => {
    const volt = [entry('volt', 'noun'), entry('van', 'verb'), entry('volt', 'adj')];
    expect(pickEntry(volt, { lemma: 'van', pos: 'AUX' })?.lemma).toBe('van');
    expect(pickEntry(volt, { lemma: 'volt', pos: 'ADJ' })?.pos).toBe('adj');
    expect(pickEntry(volt, { lemma: 'valami', pos: 'NOUN' })).toBeNull();
    // One word only: the service is not needed, and a letter of the alphabet does not count.
    expect(pickEntry([entry('a', 'character'), entry('a', 'article')], undefined)?.pos).toBe('article');
  });

  it('chooses among homographs by the meaning taught', () => {
    const fej = [entry('fej', 'verb', 'to milk'), entry('fej', 'noun', 'head')];
    expect(byMeaning(fej, 'head (the body part)')).toEqual([fej[1]]);
    expect(byMeaning(fej, 'something else')).toEqual(fej);
  });
});
