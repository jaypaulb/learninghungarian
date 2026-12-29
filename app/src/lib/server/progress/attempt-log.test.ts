import { describe, it, expect } from 'vitest';
import { clampOccurredAt, readEventOptions } from './attempt-log';

const userId = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const eventId = '3f2b8c1e-5a77-4c0e-9d53-0a1b2c3d4e5f';

describe('readEventOptions', () => {
  it('accepts a body without event fields, so old callers keep working', () => {
    expect(readEventOptions({ exerciseId: 'x', result: 'correct' }, userId)).toEqual({});
    expect(readEventOptions({ eventId: null, accountId: null, occurredAt: null, answer: null, ms: null }, userId)).toEqual({});
  });

  it('keeps accepting older event IDs and compact ISO offsets', () => {
    const eventId = '12345678-1234-1234-1234-123456789abc';
    expect(readEventOptions({ eventId, occurredAt: '2026-12-27T11:00+0100' }, userId)).toEqual({
      eventId,
      occurredAt: new Date('2026-12-27T10:00:00Z')
    });
  });

  it('reads every field', () => {
    const body = {
      eventId,
      accountId: userId,
      occurredAt: '2026-12-27T10:00:00.000Z',
      answer: 'szia',
      ms: 1200,
      selfGraded: 'easy'
    };
    expect(readEventOptions(body, userId)).toEqual({
      eventId,
      occurredAt: new Date('2026-12-27T10:00:00.000Z'),
      answerText: 'szia',
      durationMs: 1200,
      selfGraded: 'easy'
    });
  });

  it.each([
    { eventId: 'not-a-uuid' },
    { eventId: '' },
    { eventId: 7 },
    { accountId: 'me' },
    { occurredAt: 'yesterday' },
    { occurredAt: '2026-12-27T12:00:00+99:99' },
    { occurredAt: 1798412020408 },
    { answer: 5 },
    { ms: -1 },
    { ms: 1.5 },
    { ms: NaN },
    { ms: 2 ** 31 },
    { selfGraded: 'good' }
  ])('refuses %j', (body) => {
    expect(() => readEventOptions(body, userId)).toThrow(expect.objectContaining({ status: 400 }));
  });

  it('refuses an answer that was given in another account', () => {
    expect(() => readEventOptions({ eventId, accountId: eventId }, userId)).toThrow(
      expect.objectContaining({ status: 409, body: expect.objectContaining({ code: 'wrong_account' }) })
    );
  });
});

describe('clampOccurredAt', () => {
  const now = new Date('2026-12-27T12:00:00Z');
  it.each([
    ['2026-12-20T08:00:00Z', '2026-12-20T08:00:00.000Z'], // kept
    ['2027-01-05T00:00:00Z', '2026-12-27T12:00:00.000Z'], // in the future
    ['2026-01-01T00:00:00Z', '2026-11-27T12:00:00.000Z'] // more than 30 days old
  ])('%s becomes %s', (at, expected) => {
    expect(clampOccurredAt(new Date(at), now).toISOString()).toBe(expected);
  });
});
