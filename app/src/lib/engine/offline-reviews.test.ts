import { expect, it } from 'vitest';
import { NEW_CARD } from '#lib/engine/scheduler.ts';
import { dueOffline } from './offline-reviews';

const now = new Date('2026-01-03T09:00:00Z');
const card = { srsItemId: 'item', skill: 'reading', direction: 'recognition', modality: 'text', state: NEW_CARD };
const other = { ...card, modality: 'audio' };
const wrong = {
  at: now.getTime(), url: '/api/review', eventId: 'first', accountId: 'owner',
  body: { ...card, result: 'wrong', occurredAt: now.toISOString() }
};

it('leaves a missed card due, up to the daily limit, and sets the whole word aside on lapse eight', () => {
  expect(dueOffline([card, other], [wrong], now, 2)).toMatchObject([{ state: { lapses: 1 } }]);
  expect(dueOffline([card, other], [wrong], now, 1)).toEqual([]);
  const slipping = { ...card, state: { ...NEW_CARD, lapses: 7 } };
  expect(dueOffline([other, slipping], [wrong], now, 2)).toEqual([]);
});

it('applies pending events in time order and brings the card back when due', () => {
  const later = new Date(now.getTime() + 1000);
  const known = { ...wrong, eventId: 'second', body: { ...wrong.body, result: 'correct', occurredAt: later.toISOString() } };
  expect(dueOffline([card, other], [known, wrong], later)).toEqual([other]);
  expect(dueOffline([card], [known, wrong], new Date('2027-01-05'))).toMatchObject([{ state: { reps: 1, lapses: 1 } }]);
});
