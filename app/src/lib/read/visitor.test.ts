import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changeVisitorCounts, hideAfter, setHideAfter, visitorCounts } from './visitor';

const stored = new Map<string, string>();
beforeEach(() => {
  stored.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) });
});

describe('what the reader keeps in the browser', () => {
  it('adds to the counts and forgets one', () => {
    changeVisitorCounts((c) => ((c.a = 2), (c.b = 1)));
    changeVisitorCounts((c) => delete c.a);
    expect(visitorCounts()).toEqual({ b: 1 });
  });

  it('hides after 3 meetings unless one of the choices was saved', () => {
    expect(hideAfter()).toBe(3);
    setHideAfter(0);
    expect(hideAfter()).toBe(0);
    setHideAfter(5);
    expect(hideAfter()).toBe(3);
  });

  it('survives nonsense and a blocked storage', () => {
    for (const bad of ['{', '[1]', '"x"', 'null']) {
      stored.set('lh.read.words.v1', bad);
      expect(visitorCounts()).toEqual({});
    }
    stored.set('lh.read.words.v1', '{"a":"2","b":-1,"c":1.5,"d":4}');
    expect(visitorCounts()).toEqual({ d: 4 });
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error(); }, setItem: () => { throw new Error(); } });
    changeVisitorCounts((c) => (c.a = 1));
    expect([visitorCounts(), hideAfter()]).toEqual([{}, 3]);
  });
});
