import { expect, it } from 'vitest';
import { cardsWhen } from './table-width';

it('shows a table as cards only where it is too wide', () => {
  expect(cardsWhen({ headers: ['Word', 'Meaning', 'With -ban or -ben'], rows: [['étterem', 'restaurant', 'étteremben']], audioColumns: [2] })).toBeNull();
  expect(cardsWhen({ headers: ['Word', 'Meaning', 'In', 'On'], rows: [['szekrény', 'cupboard', 'szekrényben', 'szekrényen']], audioColumns: [2, 3] })).toBe('phone');
  const persons = ['tanítottam', 'tanítottál', 'tanított', 'tanítottunk', 'tanítottatok', 'tanítottak'];
  expect(cardsWhen({ headers: ['Verb', 'Meaning', 'I', 'you', 'he, she', 'we', 'you (plural)', 'they'], rows: [['tanít', 'teach', ...persons]], audioColumns: [2, 3, 4, 5, 6, 7] })).toBe('always');
});

it('counts words, not lines: a long sentence wraps', () => {
  expect(cardsWhen({ headers: ['Name', 'Lived'], rows: [['A sentence that is much wider than a phone when it stands on one line', '1823–1849']] })).toBeNull();
});
