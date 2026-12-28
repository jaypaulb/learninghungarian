import { describe, expect, it } from 'vitest';
import { CANONICAL_TAGS, PERSONS } from './tags';
import { UD_TAGS, udTags } from './ud-tags';

// Canonical tags that Universal Dependencies has no feature for.
const NO_UD = ['literary', 'alternative'];
const person = (p: string) => ({ Person: p[0], Number: p.endsWith('sg') ? 'Sing' : 'Plur' });

const produced = new Set([
  ...Object.keys(UD_TAGS).flatMap((key) => udTags(Object.fromEntries([key.split('=')]), 'X')),
  ...udTags({ Number: 'Sing' }, 'NOUN'),
  ...udTags({ Number: 'Plur' }, 'NOUN'),
  ...PERSONS.flatMap((p) => udTags(person(p), 'VERB')),
  ...PERSONS.flatMap((p) => udTags({ 'Person[psor]': p[0], 'Number[psor]': person(p).Number }, 'NOUN'))
]);

describe('udTags', () => {
  it.each(CANONICAL_TAGS)('covers %s', (tag) => {
    expect(produced.has(tag)).toBe(!NO_UD.includes(tag));
  });

  it('produces only canonical tags', () => {
    expect([...produced].filter((t) => !CANONICAL_TAGS.includes(t))).toEqual([]);
  });

  it('reads a possessed noun and a verb with a list value', () => {
    expect(udTags({ Case: 'Ine', Number: 'Plur', 'Person[psor]': '1', 'Number[psor]': 'Sing' }, 'NOUN')).toEqual([
      'inessive',
      'pl',
      'poss-1sg'
    ]);
    expect(udTags({ Mood: 'Cnd,Pot', Number: 'Sing', Person: '3', Tense: 'Pres' }, 'VERB')).toEqual([
      '3sg',
      'conditional',
      'potential',
      'present'
    ]);
  });
});
