import { describe, expect, it } from 'vitest';
import { countWords, segments } from './writing';

const fix = (original: string) => ({ original, corrected: 'x', reason: '', skill: null });

describe('countWords', () => {
  it('counts words and numbers, not punctuation on its own', () => {
    expect(countWords('  Szia!  7 órakor – jó?\n\nIgen ')).toBe(5);
    expect(countWords('')).toBe(0);
  });
});

describe('segments', () => {
  it('marks each quotation once, in the order of the text, and skips an overlap', () => {
    expect(segments('én vagyok én', [fix('vagyok'), fix('én'), fix('én vagyok'), fix('én')])).toEqual([
      { text: 'én', correction: 1 },
      { text: ' ' },
      { text: 'vagyok', correction: 0 },
      { text: ' ' },
      { text: 'én', correction: 3 }
    ]);
  });
});
