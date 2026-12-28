import { afterEach, describe, expect, it, vi } from 'vitest';
import { bucketCount, record, tooMany } from './rate-limit';

describe('rate limit', () => {
  afterEach(() => void vi.useRealTimers());

  it('forgets an address once the longest window has passed, and no sooner', () => {
    vi.useFakeTimers({ now: 0 });
    delete process.env.AUTH_RATE_LIMIT;
    expect(tooMany('slow', 1, 60 * 60_000)).toBe(false);
    record('slow');
    record('quick');
    vi.setSystemTime(30 * 60_000);
    expect(tooMany('slow', 1, 60 * 60_000)).toBe(true);
    expect(bucketCount()).toBe(2);
    vi.setSystemTime(61 * 60_000);
    record('new');
    expect(bucketCount()).toBe(1);
  });
});
