import { describe, expect, it } from 'vitest';
import { blocksOf, repeatedDash } from '#lib/engine/reader.ts';
import { LEAD, spokenAt, stretchOf } from './timings';

// three words: 0.3-0.5 s, 0.6-0.9 s, and after a pause 2.0-2.4 s
const TIMES = [300, 500, 600, 900, 2000, 2400];

describe('spokenAt', () => {
  it('is the word that has started, a moment before the sound', () => {
    expect(spokenAt(TIMES, 0)).toBe(-1);
    expect(spokenAt(TIMES, 0.3 - LEAD)).toBe(0);
    expect(spokenAt(TIMES, 0.601 - LEAD)).toBe(1); // within LEAD of the next one
    expect(spokenAt(TIMES, 0.599 - LEAD)).toBe(0);
  });

  it('goes out in a pause, and after the last word', () => {
    expect(spokenAt(TIMES, 1.05)).toBe(1); // 0.25 s past its end, counting LEAD
    expect(spokenAt(TIMES, 1.3)).toBe(-1);
    expect(spokenAt(TIMES, 2.1)).toBe(2);
    expect(spokenAt(TIMES, 3)).toBe(-1);
  });

  it('is none without times', () => {
    expect(spokenAt(undefined, 1)).toBe(-1);
  });
});

describe('stretchOf', () => {
  it('lands on the right word of a sentence whose repeated dash is left out', () => {
    const before = { hu: '– Jó napot, – mondta –, kérek egy kávét.', speaker: null };
    const hu = '– Köszönöm szépen!';
    const skip = repeatedDash({ hu, speaker: null }, before);
    expect(skip).toBe(2);
    const blocks = blocksOf(hu, [{ t: 'Köszönöm', g: '' }, { t: 'szépen', g: '' }]);
    const shown = hu.slice(skip);
    expect(blocks.map((b) => shown.slice(...stretchOf(b, skip)!))).toEqual(['Köszönöm', 'szépen']);
  });
});
