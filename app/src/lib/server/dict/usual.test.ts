import { describe, expect, it } from 'vitest';
import { parseUsual, placeForms, readUsual } from '../../../../scripts/dict/usual.mjs';

const usual = readUsual();
/** A cell as the source gives it, then what the importer makes of it: "form", or "(form)" for a rare one. */
const read = (word: string, tags: string, source: string) =>
  placeForms(source.split(' ').map((form) => ({ form, tags: tags.split(' ').sort() })), usual.get(word))
    .sort((a, b) => Number(a.tags.includes('rare')) - Number(b.tags.includes('rare')) || a.position - b.position)
    .map((f) => (f.tags.includes('rare') ? `(${f.form})` : f.form))
    .join(' ');

describe('the usual form of a cell with several', () => {
  // Word, cell, the forms in the order of the source, and what is expected. Meanings: word, time, village,
  // happy, door, power, to defend, to come, library, boy, east, to work.
  it.each([
    ['szó\tnoun', 'nominative pl', 'szavak szók', 'szavak (szók)'],
    ['szó\tnoun', 'pl', 'szavak szók', 'szavak (szók)'],
    ['szó\tnoun', 'accusative pl', 'szavakat szókat', 'szavakat (szókat)'],
    ['idő\tnoun', 'poss-3sg sg', 'idője ideje', 'ideje (idője)'],
    ['falu\tnoun', 'nominative pl', 'faluk falvak', 'falvak faluk'],
    ['boldog\tadj', 'nominative pl', 'boldogak boldogok', 'boldogok (boldogak)'],
    ['ajtó\tnoun', 'poss-3sg sg', 'ajtója ajtaja', 'ajtaja ajtója'],
    ['erő\tnoun', 'poss-3sg sg', 'erője ereje', 'ereje (erője)'],
    ['véd\tverb', 'infinitive', 'védni védeni', 'védeni (védni)'],
    ['jön\tverb', '2sg indefinite present subjunctive', 'jöjj jöjjél gyere', 'gyere jöjj jöjjél'],
    ['könyvtár\tnoun', 'accusative sg', 'könyvtárt könyvtárat', 'könyvtárat könyvtárt'],
    // Two meanings, two forms: his son, his boyfriend. Both stay.
    ['fiú\tnoun', 'poss-3sg sg', 'fia fiúja', 'fia fiúja'],
    // The source marks the usual form of a verb itself, whatever people write.
    ['dolgozik\tverb', '1sg indefinite present', 'dolgozom dolgozok', 'dolgozom dolgozok']
  ])('%s, %s', (word, tags, source, expected) => {
    expect(read(word, tags, source)).toBe(expected);
  });

  it('leaves the forms of another word spelled the same alone', () => {
    // szók is the plural of the note szó (sol), whose table has no szavak.
    expect(read('szó\tnoun', 'nominative pl', 'szók szó-k')).toBe('szók szó-k');
  });

  it('refuses a malformed list', () => {
    const file = (...lines: string[]) => ['lemma\tpos\ttags\tforms\trare\tsource', ...lines].join('\n');
    expect(parseUsual(file('a\tnoun\tpl\tb c\t\treview'))).toHaveLength(1);
    for (const bad of ['a\tnoun\tpl\tb\t\treview', 'a\tnoun\tpl\tb\tb\treview', 'a\tnoun\tpl\t\tc\treview', 'a\tnoun\tpl\tb c\t\tguess']) {
      expect(() => parseUsual(file(bad))).toThrow('bad or repeated line');
    }
    expect(() => parseUsual(file('a\tnoun\tpl\tb c\t\treview', 'a\tnoun\tpl\tc b\t\treview'))).toThrow('bad or repeated line');
    expect(() => parseUsual('lemma')).toThrow('header');
  });
});
