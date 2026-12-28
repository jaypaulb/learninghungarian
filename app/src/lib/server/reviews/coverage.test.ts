import { describe, it, expect } from 'vitest';
import { minutesLeft } from './coverage';

const at = (reviewerId: string, seconds: number) => ({ reviewerId, at: new Date(seconds * 1000) });

describe('minutesLeft', () => {
  it('counts the gaps between one reviewer’s answers, and not the breaks', () => {
    // two gaps of 30 s: two answers a minute. The hour's break and the other reviewer's start add nothing.
    const reviews = [at('a', 0), at('a', 30), at('a', 60), at('a', 3660), at('b', 45)];
    expect(minutesLeft(reviews, 100)).toBe(50);
  });
  it('has nothing to say from single answers', () => {
    expect(minutesLeft([at('a', 0), at('b', 10)], 100)).toBeNull();
    expect(minutesLeft([], 100)).toBeNull();
  });
});
