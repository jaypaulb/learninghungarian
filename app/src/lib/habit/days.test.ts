import { describe, expect, it } from 'vitest';
import { dayOf, habit, mondayOf, plusDays } from './days';

const TODAY = '2026-03-20';
/** `pattern` reads oldest to newest and ends today: `x` was active, `.` was not. */
const days = (pattern: string) => [...pattern].flatMap((c, i) => (c === 'x' ? [plusDays(TODAY, i - pattern.length + 1)] : []));
const of = (pattern: string) => habit(days(pattern), TODAY);

describe('habit', () => {
  it('counts the active days of the last seven, today included', () => {
    expect(of('xxxx.xx.x').lastSeven).toBe(5);
  });

  it('keeps the run over one day off in seven', () => {
    expect(of('xxx.xxx').run).toBe(6);
    expect(of('x.xxxxxx.xx').run).toBe(9);
  });

  it('ends the run at two days off within seven', () => {
    expect(of('xxxx..xxx').run).toBe(3);
    expect(of('xxxx.xxx.xx').run).toBe(5);
  });

  it('does not hold today against the learner while the day is not over', () => {
    expect(of('xxx.').run).toBe(3);
    expect(of('xxx..').run).toBe(3);
    expect(of('xxx...').run).toBe(0);
  });

  it('is nothing for someone who has not started', () => {
    expect(of('')).toEqual({ lastSeven: 0, run: 0 });
  });
});

describe('weeks', () => {
  it('start on Monday, UTC', () => {
    expect(mondayOf('2026-03-16')).toBe('2026-03-16');
    expect(mondayOf('2026-03-22')).toBe('2026-03-16');
    expect(dayOf(Date.parse('2026-03-22T23:59:59Z'))).toBe('2026-03-22');
  });
});
