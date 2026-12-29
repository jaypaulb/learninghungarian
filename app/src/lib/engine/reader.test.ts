import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { blocksOf, defaultMode, paragraphsOf, senseKey, wordKey } from './reader';

const token = (t: string, more = {}) => ({ t, g: 'x', lemma: t.toLowerCase(), ...more });

describe('the word blocks of a sentence', () => {
  const shown = (hu: string, words: string[]) => blocksOf(hu, words.map((w) => token(w))).map((b) => [b.before, b.token.t, b.after, b.at]);

  it('keeps punctuation with the word it touches, and a dash with the word after it', () => {
    expect(shown('– Jaj, béka! – mondja a kutya.', ['Jaj', 'béka', 'mondja', 'a', 'kutya'])).toEqual([
      ['–', 'Jaj', ',', 2],
      ['', 'béka', '!', 7],
      ['–', 'mondja', '', 15],
      ['', 'a', '', 22],
      ['', 'kutya', '.', 24]
    ]);
    expect(shown('„Jaj” (béka)!', ['Jaj', 'béka'])).toEqual([['„', 'Jaj', '”', 1], ['(', 'béka', ')!', 7]]);
    expect(shown('Jaj…béka', ['Jaj', 'béka'])).toEqual([['', 'Jaj', '…', 0], ['', 'béka', '', 4]]);
  });

  it('finds a word that is also part of the word before it', () => {
    expect(shown('kutya a', ['kutya', 'a']).map((b) => b[3])).toEqual([0, 6]);
  });

  it('loses nothing of a fixture story', () => {
    const { sentences } = parse(readFileSync('content/stories/A1/reader-test.yaml', 'utf8'));
    for (const s of sentences)
      expect(blocksOf(s.hu, s.tokens).map((b) => b.before + (b.before === '—' ? ' ' : '') + b.token.t + b.after).join(' ')).toBe(s.hu);
  });
});

describe('what meetings are counted by', () => {
  it('is the word and its meaning, with a verb prefix spelt as in the dictionary', () => {
    expect(wordKey(token('Vár', { g: ' To  Wait ' }))).toBe('vár|to wait');
    expect(wordKey(token('vár', { g: 'castle' }))).toBe('vár|castle');
    expect(wordKey(token('meg', { pos: 'prefix' }))).toBe('meg-|x');
    expect(senseKey('A\u0301')).toBe('á');
  });

  it('is nothing for names and sounds, also with a lemma', () => {
    expect(wordKey(token('Anna', { name: true }))).toBeNull();
    expect(wordKey(token('miau', { sound: true }))).toBeNull();
  });
});

it('opens A1 and A2 with English under the words, B1 and B2 without', () => {
  expect(['A1', 'A2', 'B1', 'B2'].map(defaultMode)).toEqual(['interlinear', 'interlinear', 'tap', 'tap']);
});

it('makes a paragraph of each turn, and of at most five sentences of the narrator', () => {
  const s = (hu: string, speaker: string | null = null) => ({ hu, speaker });
  const all = [...'123456'].map((n) => s(n)).concat(s('– a'), s('– b'), s('7'), s('x', 'a'), s('y', 'a'), s('z', 'b'));
  expect(paragraphsOf(all).map((p) => p.map((x) => x.hu).join(' '))).toEqual(['1 2 3 4 5', '6', '– a', '– b', '7', 'x y', 'z']);
  expect(paragraphsOf([s('1'), { ...s('2'), image: {} }, s('3')]).map((p) => p.length)).toEqual([1, 2]);
});

it('uses marks instead of guessed breaks, keeping pictures at paragraph starts', () => {
  const all = [...'1234567'].map((hu) => ({ hu, speaker: null, paragraph: hu === '7' }));
  expect(paragraphsOf([...all, { hu: '–', speaker: 'a' }]).map((p) => p.length)).toEqual([6, 2]);
  expect(paragraphsOf([{ ...all[0], paragraph: true }, { ...all[1], image: {} }]).map((p) => p.length)).toEqual([1, 1]);
});
