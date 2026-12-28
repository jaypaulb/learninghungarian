import { describe, expect, it } from 'vitest';
import { contextFor, lookupFor, pieces } from './split';

const words = (text: string) => pieces(text).filter((p) => p.word);
const joined = (text: string) => pieces(text).map((p) => p.text).join('');

describe('pieces', () => {
  it('gives the text back exactly', () => {
    for (const text of ['Jó napot kívánok! Egy kávét kérek.', ' „Ki ez?” — Ő Anna (tanár);  igen…\n', 'ír / megír', '']) {
      expect(joined(text)).toBe(text);
    }
  });

  it('makes a word of letters only, and says where it starts', () => {
    const text = 'Ki ez? — „Ő” 2 e-mail: a -ban–ben.';
    expect(words(text).map((w) => w.text)).toEqual(['Ki', 'ez', 'Ő', 'e-mail', 'a', '-ban', 'ben']);
    for (const w of words(text)) expect(text.slice(w.at, w.at + w.text.length)).toBe(w.text);
  });
});

describe('a time in digits', () => {
  it('stays one word with its ending', () => {
    expect(words('Jön 10:00-kor, nem 9.30-kor: jó.').map((w) => w.text)).toEqual(['Jön', '10:00-kor', 'nem', '9.30-kor', 'jó']);
    expect(joined('10:00-kor.')).toBe('10:00-kor.');
  });
});

describe('contextFor', () => {
  it('leaves a short line alone and replaces line breaks', () => {
    expect(contextFor('Ki ez?\nAnna.', 7)).toEqual({ context: 'Ki ez? Anna.', offset: 7 });
  });

  it('cuts a long text around the word', () => {
    const text = `${'a '.repeat(400)}ház ${'b '.repeat(400)}`;
    const { context, offset } = contextFor(text, 800);
    expect(context.length).toBe(500);
    expect(context.slice(offset, offset + 3)).toBe('ház');
  });
});

describe('lookupFor', () => {
  it('takes a(z) as one word and asks for az', () => {
    const text = 'Hol van a(z) alma? A(z) körte.';
    expect(joined(text)).toBe(text);
    const [, , a, , capital] = words(text);
    expect(a.text).toBe('a(z)');
    expect(lookupFor(text, a)).toEqual({ word: 'az', context: 'Hol van az alma? A(z) körte.', offset: 8 });
    expect(lookupFor(text, capital).word).toBe('Az');
  });
});
