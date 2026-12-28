import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errors, numberToWords, words } from './compare.mjs';

test('numbers as Hungarian words', () => {
  const cases = { 0: 'nulla', 2: 'kettő', 10: 'tíz', 11: 'tizenegy', 20: 'húsz', 22: 'huszonkettő', 100: 'száz', 200: 'kétszáz', 1000: 'ezer', 2026: 'kétezerhuszonhat', 9999: 'kilencezerkilencszázkilencvenkilenc' };
  for (const [n, w] of Object.entries(cases)) assert.equal(numberToWords(Number(n)), w);
});

test('case, punctuation, digits and hyphens do not count', () => {
  assert.deepEqual(words('„Jó napot!” 5-kor.'), ['jó', 'napot', 'ötkor']);
  assert.equal(errors('Tíz óra van.', '10 óra van').errors, 0);
});

test('substitutions, insertions and deletions count; accents matter', () => {
  assert.deepEqual(errors('a b c', 'a x c d'), { errors: 2, words: 3 });
  assert.deepEqual(errors('kérek egy kávét', 'kérek kavét'), { errors: 2, words: 3 });
});
