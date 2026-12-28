import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extend, readSession, saveSession, stepAt, stepHref, type Segment, type Session } from './session';

const MIN = 60_000;

describe('extend', () => {
  it('counts the time between two signs of work, and starts again after a time away or a long silence', () => {
    let s: Segment[] = extend([], 0, true);
    s = extend(s, 4 * MIN, false);
    expect(s).toEqual([[0, 4 * MIN]]);
    s = extend(s, 6 * MIN, true); // the tab was hidden
    s = extend(s, 7 * MIN, false);
    s = extend(s, 13 * MIN, false); // six minutes without a sign
    expect(s).toEqual([[0, 4 * MIN], [6 * MIN, 7 * MIN], [13 * MIN, 13 * MIN]]);
  });

  it('does not go back when the clock does', () => {
    expect(extend([[5 * MIN, 9 * MIN]], 8 * MIN, false)).toEqual([[5 * MIN, 9 * MIN], [8 * MIN, 8 * MIN]]);
  });
});

const steps = ['/review?limit=3', '/learn/a?from=next', '/learn/b#b-ex9'].map((href) => ({ kind: 'lesson' as const, name: 'x', href, minutes: 1 }));
const session: Session = { id: 'ID', userId: 'me', steps, at: 1, offset: 0, segments: [[0, Date.now()]] };

it('puts the session in the address of each step, and the summary after the last', () => {
  expect([0, 1, 2, 3].map((i) => stepHref(session, i))).toEqual([
    '/review?limit=3&session=ID',
    '/learn/a?from=next&session=ID',
    '/learn/b?session=ID#b-ex9',
    '/session?session=ID'
  ]);
  expect(['/review', '/learn/b', '/learn/c'].map((p) => stepAt(session, p))).toEqual([0, 2, -1]);
});

describe('what the tab keeps', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k)
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is only for the learner who began it, and not for ever', () => {
    saveSession(session);
    expect(readSession('me')).toEqual(session);
    expect(readSession('someone else')).toBeNull();
    expect(readSession('me')).toBeNull(); // thrown away
    saveSession({ ...session, segments: [[0, Date.now() - 13 * 60 * MIN]] });
    expect(readSession('me')).toBeNull();
  });

  it('may be nothing', () => {
    vi.stubGlobal('sessionStorage', undefined);
    expect(saveSession(session)).toBe(false);
    expect(readSession('me')).toBeNull();
  });
});
