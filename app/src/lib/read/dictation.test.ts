import { describe, expect, it } from 'vitest';
import { markDictation, storableAnswer } from './dictation';

const marks = (typed: string, sentence: string) => markDictation(typed, sentence).words.map((w) => w.result);

describe('markDictation', () => {
  it('ignores capitals, punctuation and dashes', () => {
    expect(markDictation('ki ez ő anna', 'Ki ez? — Ő Anna.').result).toBe('correct');
  });
  it.each([
    ['–Igen, kérek!', '– Igen, kérek!'],
    ['Igen,kérek!', '– Igen, kérek!'],
    ['- igen kérek', '– Igen, kérek!'],
    ['igen kérek', 'Igen, kérek! –'],
    ['ez finom', '„Ez finom”'],
    ['"Ez finom"', 'Ez finom.'],
    ['ki ez', 'Ki…ez?'],
    ['3,5', '3,5.']
  ])('takes %s for %s', (typed, sentence) => {
    expect(markDictation(typed, sentence)).toMatchObject({ result: 'correct', extra: [] });
  });
  it('keeps the decimal comma, and takes digits for a number word', () => {
    expect(markDictation('35', '3,5').result).toBe('wrong');
    expect(marks('Kérek 3 kávét', 'Kérek három kávét.')).toEqual(['correct', 'correct', 'correct']);
    expect(marks('Kérek 2 almát', 'Kérek két almát.')).toEqual(['correct', 'correct', 'correct']);
    expect(marks('Kérek 4 kávét', 'Kérek három kávét.')).toEqual(['correct', 'wrong', 'correct']);
  });
  it('stores only an answer that is short and well formed', () => {
    expect(storableAnswer('€'.repeat(333) + 'a')).toBe(true); // 1000 bytes
    expect(storableAnswer('€'.repeat(334))).toBe(false);
    expect(storableAnswer('a'.repeat(501))).toBe(false);
    for (const bad of ['a\0', 'a\ud800']) expect(storableAnswer(bad)).toBe(false);
    expect(storableAnswer('😀')).toBe(true);
  });
  it('marks a missing accent as accents only', () => {
    expect(marks('Kerek egy kávét', 'Kérek egy kávét.')).toEqual(['accent', 'correct', 'correct']);
    expect(markDictation('Kerek egy kávét', 'Kérek egy kávét.').result).toBe('accent');
  });
  it('keeps the other words right when one is left out, added or wrong', () => {
    expect(marks('Kérek kávét és két almát', 'Kérek egy kávét és két almát.')).toEqual(['correct', 'wrong', 'correct', 'correct', 'correct', 'correct']);
    expect(markDictation('Kérek egy egy kávét', 'Kérek egy kávét.')).toMatchObject({ extra: ['egy'], result: 'wrong' });
    expect(markDictation('Kérek egy almát', 'Kérek egy kávét.')).toMatchObject({ extra: [], result: 'wrong' });
  });
  it('marks everything wrong for an empty answer', () => {
    expect(marks('', 'Kérek egy kávét.')).toEqual(['wrong', 'wrong', 'wrong']);
  });
});
