import { describe, expect, it } from 'vitest';
import { fromAlignment, validTimes, wordTimes } from '../../../../scripts/audio-timings-lib.mjs';

/** One timed unit for each character, 100 ms each from `from` seconds. */
const chars = (text: string, from = 0) => [...text].map((c, i) => ({ text: c, start: from + i / 10, end: from + (i + 1) / 10 }));

describe('wordTimes', () => {
  it('gives each word its start and end in ms, whatever stands between them', () => {
    expect(wordTimes(['Hol', 'van'], chars('– Hol van?'))).toEqual([200, 500, 600, 900]);
  });

  it('takes units of more than one character', () => {
    expect(wordTimes(['Jó', 'napot'], [{ text: 'Jó', start: 0.3, end: 0.5 }, { text: ' ', start: 0.5, end: 0.6 }, { text: 'napot!', start: 0.6, end: 1.1 }])).toEqual([300, 500, 600, 1100]);
  });

  it('keeps a word whose letters were heard a little differently', () => {
    expect(wordTimes(['Kérek', 'kávét'], chars('kérek kávét'.replace('é', 'e')))).toEqual([0, 500, 600, 1100]);
  });

  it('gives nothing when a word was not heard, so that the sentence alone is highlighted', () => {
    expect(wordTimes(['Kérek', 'egy', 'kávét'], chars('kérek kávét'))).toBeNull();
    expect(wordTimes(['nyolckor'], chars('8:00-kor'))).toBeNull();
    expect(wordTimes([], [])).toBeNull();
  });

  it('gives nothing when the times are not in order', () => {
    expect(wordTimes(['a', 'b'], [{ text: 'a', start: 1, end: 1.1 }, { text: 'b', start: 0.2, end: 0.3 }])).toBeNull();
  });
});

describe('validTimes', () => {
  it.each([
    ['the same start twice', [400, 800, 400, 500]],
    ['an end that goes back', [400, 800, 500, 600]],
    ['an end before its start', [400, 300, 500, 600]],
    ['two words from one moment', [400, 400, 400, 500]]
  ])('refuses %s', (_, ms) => {
    expect(validTimes(ms, 2)).toBe(false);
  });

  it('takes a word that starts where the one before it ends', () => {
    expect(validTimes([400, 500, 500, 800], 2)).toBe(true);
  });

  it('is asked before new times are given out', () => {
    expect(wordTimes(['a', 'b'], [{ text: 'a', start: 0.4, end: 0.8 }, { text: 'b', start: 0.5, end: 0.9 }])).toBeNull();
  });
});

describe('fromAlignment', () => {
  it('moves the times of a new take behind the silence put before it', () => {
    const alignment = { characters: ['J', 'ó'], character_start_times_seconds: [0, 0.1], character_end_times_seconds: [0.1, 0.3] };
    expect(wordTimes(['Jó'], fromAlignment(alignment, 0.3))).toEqual([300, 600]);
  });
});
