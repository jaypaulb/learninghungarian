import { describe, expect, it } from 'vitest';
import { byMeaning, courseVocab, levelOfRank, pickEntry } from '../../../../scripts/dict/build-levels.mjs';
import { LEVELS, readLevelsFile, readThemes } from '../../../../scripts/dict/levels.mjs';
import { allowedLemmas } from './levels';

const rows = readLevelsFile();
const entry = (lemma: string, pos: string, gloss = '') => ({ lemma, pos, gloss });

describe('the committed level lists', () => {
  it('have about 5,000 words, none above B2, each word and part of speech once', () => {
    expect(rows.length).toBeGreaterThanOrEqual(5000);
    expect(rows.every((r) => (LEVELS as string[]).includes(r.level))).toBe(true);
    expect(new Set(rows.map((r) => `${r.lemma}\t${r.pos}`)).size).toBe(rows.length);
  });

  it('put hold (moon), cica (kitty) and every theme word at A1', () => {
    const a1 = allowedLemmas('A1');
    const themes = readThemes('content/wordlists/themes').map((t) => t.word);
    // A listed capitalised or inflected word is in the list under the dictionary's spelling.
    expect(themes.filter((w) => !a1.has(w))).toEqual([]);
    expect(a1.has('hold') && a1.has('cica')).toBe(true);
  });

  it('put every single-word vocab: item of the A1 lessons at A1', () => {
    const a1 = new Set(rows.filter((r) => r.level === 'A1').map((r) => r.lemma));
    const words = courseVocab('content')
      .filter((c) => c.level === 'A1' && !c.front.includes(' '))
      .map((c) => c.front);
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
