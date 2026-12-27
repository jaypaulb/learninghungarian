import { describe, expect, it } from 'vitest';
import { destinationsFor, isCurrent, menuFor } from './features';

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
