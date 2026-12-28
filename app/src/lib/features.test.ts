import { describe, expect, it } from 'vitest';
import { destinationsFor, hasOffline, isCurrent, isSwitchedOff, menuFor } from './features';

const menu = (features?: string) => {
  const { primary, overflow } = menuFor(destinationsFor(features));
  return [primary.map((d) => d.id), overflow.map((d) => d.id)];
};

describe('feature switches', () => {
  it('shows only the areas that are always on when nothing is switched on', () => {
    expect(menu(undefined)).toEqual([['today', 'learn', 'review', 'tutor'], []]);
    expect(menu('')).toEqual([['today', 'learn', 'review', 'tutor'], []]);
  });

  it('puts switched-on areas in menu order and moves the rest under More', () => {
    expect(menu(' practice, READ ')).toEqual([['today', 'learn', 'read', 'practice'], ['review', 'tutor']]);
  });

  it('ignores names it does not know', () => {
    expect(menu('reed,')).toEqual(menu(''));
  });
});

describe('isCurrent', () => {
  it('matches a page and those below it, but not a longer name or everything under /', () => {
    expect(isCurrent('/learn', '/learn')).toBe(true);
    expect(isCurrent('/learn', '/learn/a1-alphabet')).toBe(true);
    expect(isCurrent('/read', '/reading-list')).toBe(false);
    expect(isCurrent('/', '/')).toBe(true);
    expect(isCurrent('/', '/learn')).toBe(false);
  });
});

describe('isSwitchedOff', () => {
  const off = (path: string, features = '') => isSwitchedOff(path, destinationsFor(features), hasOffline(features));

  it('covers an area and everything under it, however the address is written', () => {
    for (const path of ['/read', '/read/', '/read/a-story', '/%72ead', '/%72ead/a-story']) {
      expect(off(path), path).toBe(true);
      expect(off(path, 'read'), path).toBe(false);
    }
  });

  it('covers the other addresses of an area', () => {
    expect(off('/conjugate')).toBe(true);
    expect(off('/conjugate', 'read')).toBe(true);
    expect(off('/conjugate', 'dictionary')).toBe(false);
  });

  it('covers the list of saved pages until saving for offline is switched on, which is no area of the menu', () => {
    for (const path of ['/offline', '/offline/']) {
      expect(off(path), path).toBe(true);
      expect(off(path, 'read'), path).toBe(true);
      expect(off(path, 'read, Offline '), path).toBe(false);
    }
    expect(destinationsFor('offline').filter((d) => d.enabled)).toEqual(destinationsFor('').filter((d) => d.enabled));
  });

  it('leaves everything else alone', () => {
    for (const path of ['/', '/learn/a1-alphabet', '/reading-list', '/more', '/%']) expect(off(path), path).toBe(false);
  });
});
