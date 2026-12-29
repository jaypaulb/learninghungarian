import { describe, expect, it } from 'vitest';
import { CANONICAL_TAGS, PERSONS } from './tags';
import { UD_TAGS, udTags } from './ud-tags';

// Canonical tags that Universal Dependencies has no feature for.
const NO_UD = ['dated', 'literary', 'alternative'];
const person = (p: string) => ({ Person: p[0], Number: p.endsWith('sg') ? 'Sing' : 'Plur' });

const produced = new Set([
  ...Object.keys(UD_TAGS).flatMap((key) => udTags(Object.fromEntries([key.split('=')]), 'X')),
  ...udTags({ Case: 'Ess' }, 'NOUN', 'tanárként'),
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

  // What a wrong mapping would mislead a learner about: written out, not derived from the map.
  it.each([
    ...Object.entries({
      Nom: 'nominative', Acc: 'accusative', Dat: 'dative', Gen: 'dative', Ins: 'instrumental', Cau: 'causal-final',
      Tra: 'translative', Ter: 'terminative', Ine: 'inessive', Sup: 'superessive', Ade: 'adessive', Ill: 'illative',
      Sbl: 'sublative', All: 'allative', Ela: 'elative', Del: 'delative', Abl: 'ablative'
    }).map(([value, tag]) => [{ Case: value }, 'NOUN', [tag]]),
    ...PERSONS.map((p) => [person(p), 'VERB', [p]]),
    ...PERSONS.map((p) => [{ 'Person[psor]': p[0], 'Number[psor]': person(p).Number }, 'NOUN', [`poss-${p}`]]),
    [{ Definite: 'Def' }, 'VERB', ['definite']],
    [{ Definite: 'Ind' }, 'VERB', ['indefinite']],
    [{ Definite: '2' }, 'VERB', ['object-2nd']],
    [{ Mood: 'Ind', Tense: 'Past' }, 'VERB', ['past']],
    [{ Mood: 'Cnd', Tense: 'Pres' }, 'VERB', ['conditional', 'present']],
    [{ Mood: 'Imp', Tense: 'Pres' }, 'VERB', ['present', 'subjunctive']]
  ] as [Record<string, string>, string, string[]][])('reads %o on a %s as %s', (feats, pos, tags) => {
    expect(udTags(feats, pos)).toEqual(tags);
  });

  it('tells the two essives apart by the ending', () => {
    expect(udTags({ Case: 'Ess' }, 'NOUN', 'Tanárként')).toEqual(['essive-formal']);
    expect(udTags({ Case: 'Ess' }, 'ADJ', 'rosszul')).toEqual(['essive-modal']);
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
