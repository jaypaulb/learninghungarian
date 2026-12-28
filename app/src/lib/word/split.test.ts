import { describe, expect, it } from 'vitest';
import { contextFor, runs } from './split';

const words = (text: string) => runs(text).flatMap((r) => (typeof r === 'string' ? [] : r.filter((p) => p.word)));
const joined = (text: string) => runs(text).map((r) => (typeof r === 'string' ? r : r.map((p) => p.text).join(''))).join('');

describe('runs', () => {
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
