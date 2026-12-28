import { describe, expect, it } from 'vitest';
import { markDictation } from './dictation';

const marks = (typed: string, sentence: string) => markDictation(typed, sentence).words.map((w) => w.result);

describe('markDictation', () => {
  it('ignores capitals, punctuation and dashes', () => {
    expect(markDictation('ki ez ő anna', 'Ki ez? — Ő Anna.').result).toBe('correct');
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
