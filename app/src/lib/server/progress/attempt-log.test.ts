import { describe, it, expect } from 'vitest';
import { clampOccurredAt, parseEventOptions } from './attempt-log';

const eventId = '3f2b8c1e-5a77-4c0e-9d53-0a1b2c3d4e5f';

describe('parseEventOptions', () => {
  it('accepts a body without event fields, so old callers keep working', () => {
    expect(parseEventOptions({ exerciseId: 'x', result: 'correct' })).toEqual({});
    expect(parseEventOptions({ eventId: null, occurredAt: null, answer: null, ms: null })).toEqual({});
  });

  it('reads every field', () => {
    expect(parseEventOptions({ eventId, occurredAt: '2026-12-27T10:00:00.000Z', answer: 'szia', ms: 1200 })).toEqual({
      eventId,
      occurredAt: new Date('2026-12-27T10:00:00.000Z'),
      answerText: 'szia',
      durationMs: 1200
    });
  });

  it.each([
    { eventId: 'not-a-uuid' },
    { eventId: '' },
    { eventId: 7 },
    { occurredAt: 'yesterday' },
    { occurredAt: 1798412020408 },
    { answer: 5 },
    { ms: -1 },
    { ms: 1.5 },
    { ms: NaN },
    { ms: 2 ** 31 }
  ])('refuses %j', (body) => {
    expect(parseEventOptions(body)).toBeNull();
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
