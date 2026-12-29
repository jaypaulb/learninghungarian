import { expect, it } from 'vitest';
import { question } from './question';

const payload = { prompt: 'A híd megsérült, ebből ___ a forgalom leállt.', answer: 'kifolyólag' };

it('keeps the first-letter clue of a printed fill-in beside its translation', () => {
  const translation = 'As a consequence, traffic stopped.';
  const hint = 'the word starts with ki-';
  expect(question({ type: 'fill_blank', payload: { ...payload, translation, hint } }).hint).toBe(`${translation}\n${hint}`);
  expect(question({ type: 'fill_blank', payload: { ...payload, hint } }).hint).toBe(hint);
  expect(question({ type: 'fill_blank', payload }).hint).toBeFalsy();
});
