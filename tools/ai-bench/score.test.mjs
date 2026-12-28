// Run: node --test tools/ai-bench/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorsFound, essayScore, scoreCorrection, scoreExplain, scoreLeaveAlone, summarise } from './score.mjs';

const copula = { sentence: 'Ő tanár van.', accepted: ['Ő tanár.'] };

test('correction: an accepted sentence counts, whatever the formatting', () => {
  assert.deepEqual(scoreCorrection(copula, 'Drop **van**.\nFINAL: **„Ő tanár.”**'), { right: true, outcome: 'fixed' });
  assert.deepEqual(scoreCorrection(copula, 'x\n**FINAL:** ő tanár'), { right: true, outcome: 'fixed' });
});

test('correction: repeating the wrong sentence is not a correction', () => {
  assert.deepEqual(scoreCorrection(copula, 'Ő tanár **van**. is fine.\nFINAL: Ő tanár van.'), { right: false, outcome: 'missed' });
});

test('correction: part of a longer word does not count, and accents matter', () => {
  const c = { sentence: 'Látok egy ház.', accepted: ['Látok egy házat.'] };
  assert.equal(scoreCorrection(c, 'FINAL: Látok egy házatok.').outcome, 'wrong');
  assert.equal(scoreCorrection(c, 'FINAL: Látok egy házatok.').right, false);
  assert.equal(scoreCorrection(c, 'FINAL: Latok egy hazat.').right, false);
});

test('correction: the wrong sentence can be the start of the right one', () => {
  const c = { sentence: 'Kérek egy kávé.', accepted: ['Kérek egy kávét.'] };
  assert.deepEqual(scoreCorrection(c, 'FINAL: Kérek egy kávét.'), { right: true, outcome: 'fixed' });
});

test('correction: a hedge is right by the headline rule but not fixed', () => {
  assert.deepEqual(scoreCorrection(copula, 'Ő tanár. would do too.\nFINAL: Ő egy tanárnő.'), { right: true, outcome: 'wrong' });
  assert.deepEqual(scoreCorrection(copula, 'Say Ő tanár.'), { right: true, outcome: 'no-final' });
});

test('leave alone: only the unchanged sentence is right', () => {
  const c = { sentence: 'Nem kávét kérek, hanem teát.' };
  assert.equal(scoreLeaveAlone(c, 'Correct!\nFINAL: Nem kávét kérek, hanem teát.').right, true);
  assert.equal(scoreLeaveAlone(c, 'FINAL: Nem kérek kávét, hanem teát.').outcome, 'changed');
  assert.equal(scoreLeaveAlone(c, '').outcome, 'no-final');
});

test('explain: share of the facts present', () => {
  const c = { facts: [{ fact: 'a', any: ['\\bdefinite'] }, { fact: 'b', any: ['\\bindefinite'] }] };
  assert.deepEqual(scoreExplain(c, 'It is *indefinite*.'), { share: 0.5, missing: ['a'] });
});

test('explain: word edges work next to accented letters', () => {
  const c = { facts: [{ fact: 'a', any: ['\\bén\\b'] }] };
  assert.equal(scoreExplain(c, 'The subject is én.').share, 1);
  assert.equal(scoreExplain(c, 'The kitchen is a legény.').share, 0);
});

test('essay: score line and planted errors', () => {
  assert.equal(essayScore('Good.\n**SCORE:** 72'), 72);
  assert.equal(essayScore('SCORE: 72/100'), 72);
  assert.equal(essayScore('SCORE: 720'), null);
  assert.equal(errorsFound({ errors: [{ any: ['beteg(?! van)'] }, { any: ['pizzát'] }] }, 'mert beteg van; pizzát'), 0.5);
});

test('summary: a failed call counts as wrong and an unscored essay has no gap', () => {
  const s = summarise([
    { category: 'correction', id: '1', tag: 't', right: true, outcome: 'fixed', seconds: 1, inputTokens: 10, outputTokens: 10 },
    { category: 'correction', id: '2', tag: 't', error: 'HTTP 500' },
    { category: 'essay', id: 'e', score: 70, errorsFound: 1, seconds: 3, inputTokens: 10, outputTokens: 30 },
    { category: 'essay', id: 'e', score: 64, errorsFound: 0, seconds: 3, inputTokens: 10, outputTokens: 30 },
    { category: 'essay', id: 'f', score: 64, errorsFound: 0, seconds: 3, inputTokens: 10, outputTokens: 30 },
    { category: 'essay', id: 'f', score: null, errorsFound: 0, seconds: 3, inputTokens: 10, outputTokens: 30 }
  ]);
  assert.equal(s.correction, 0.5);
  assert.equal(s.byTag.t, '1/2');
  assert.equal(s.failed, 1);
  assert.equal(s.essayMeanGap, 6);
  assert.equal(s.essayPairs, 1);
});
