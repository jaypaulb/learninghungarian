import { describe, expect, it } from 'vitest';
import { placement } from './placement';

describe('placement stepping rule', () => {
  it('starts at A2', () => expect(placement([])).toEqual({ done: false, level: 'A2' }));
  it('moves up on two or three right, down on none or one', () => {
    expect(placement([2])).toEqual({ done: false, level: 'B1' });
    expect(placement([3])).toEqual({ done: false, level: 'B1' });
    expect(placement([1])).toEqual({ done: false, level: 'A1' });
    expect(placement([0])).toEqual({ done: false, level: 'A1' });
  });
  it('all right reaches B2', () => expect(placement([3, 3, 3])).toEqual({ done: true, level: 'B2' }));
  it('all wrong ends at A1', () => expect(placement([0, 0])).toEqual({ done: true, level: 'A1' }));
  it('mixed patterns end at the highest passed level', () => {
    expect(placement([3, 1])).toEqual({ done: true, level: 'A2' });
    expect(placement([1, 3])).toEqual({ done: true, level: 'A1' });
    expect(placement([2, 2, 1])).toEqual({ done: true, level: 'B1' });
  });
});
