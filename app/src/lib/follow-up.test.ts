import { describe, it, expect } from 'vitest';
import { handOver, takeOver } from './follow-up';

describe('the hand-over to the tutor', () => {
  it('works once, for the same account only', () => {
    handOver('why', 'a');
    expect(takeOver('a')).toBe('why');
    expect(takeOver('a')).toBeNull();
    handOver('why', 'a');
    expect(takeOver('b')).toBeNull();
    expect(takeOver('a')).toBeNull();
  });
});
