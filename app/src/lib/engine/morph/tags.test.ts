import { describe, expect, it } from 'vitest';
import { CANONICAL_TAGS, CASES, PERSONS, entryForms, formPageOf, mapTags, pageOf } from './tags';

// One source tag set for every canonical tag.
const person = { '1': 'first-person', '2': 'second-person', '3': 'third-person' } as Record<string, string>;
const source: Record<string, string[]> = {
  sg: ['singular'],
  pl: ['plural'],
  ...Object.fromEntries(CASES.map((c) => [c, [c]])),
  ...Object.fromEntries(
    PERSONS.map((p) => [p, [person[p[0]], p.endsWith('sg') ? 'singular' : 'plural']])
  ),
  ...Object.fromEntries(
    PERSONS.map((p) => [`poss-${p}`, ['possessive', person[p[0]], p.endsWith('sg') ? 'singular' : 'plural']])
  ),
  'object-2nd': ['object-second-person'],
  'adverbial-participle': ['adverbial', 'participle'],
  'verbal-noun': ['noun-from-verb']
};

describe('mapTags', () => {
  it.each(CANONICAL_TAGS)('produces %s', (tag) => {
    expect(mapTags(source[tag] ?? [tag])).toEqual({ tags: [tag], rawTags: [] });
  });

  it('keeps the possessor number and the owned number apart', () => {
    const { tags } = mapTags(['first-person', 'plural', 'possessed-single', 'possessive']);
    expect(tags.sort()).toEqual(['poss-1pl', 'sg']);
  });

  it('keeps what it does not know', () => {
    expect(mapTags(['past', 'gibberish'])).toEqual({ tags: ['past'], rawTags: ['gibberish'] });
  });
});

describe('entryForms', () => {
  const template = (args: Record<string, string>) => ({ inflection_templates: [{ name: 'hu-conj', args }] });
  const read = (entry: Parameters<typeof entryForms>[0]) =>
    entryForms(entry).map((f) => `${f.form} ${f.tags}${f.uncertain ? ' ?' : ''}`);

  it('reads a verb from the template cells, not from the printed table', () => {
    const entry = {
      ...template({ '13': 'olvasom', '54': 'olvasd or', '55': 'olvassad', '7': 'olvaslak' }),
      forms: [{ form: 'olvasom', source: 'conjugation', tags: ['second-person', 'singular'] }]
    };
    expect(read(entry)).toEqual([
      'olvaslak 1sg,object-2nd,present',
      'olvasom 1sg,definite,present',
      'olvasd 2sg,definite,present,subjunctive',
      'olvassad 2sg,definite,present,subjunctive'
    ]);
  });

  it('keeps two analyses of one spelling', () => {
    expect(read(template({ '16': 'kérjük', '57': 'kérjük' }))).toEqual([
      'kérjük 1pl,definite,present',
      'kérjük 1pl,definite,present,subjunctive'
    ]);
  });

  it('gives an intransitive verb no definite or -lak cells', () => {
    expect(read(template({ intrans: 'y', '6': 'megyek', '7': 'x', '13': 'y' }))).toEqual(['megyek 1sg,indefinite,present']);
  });

  it('gives an impersonal verb the third person only', () => {
    expect(read(template({ intrans: 'y', impers: 'y', '4': 'x', '6': 'y', '9': 'történik' }))).toEqual([
      'történik 3sg,indefinite,present'
    ]);
  });

  it('reads the causative only where the template declares one', () => {
    expect(read(template({ '83': 'mos' }))).toEqual([]);
    expect(read(template({ caus: 'at', '83': 'adat' }))).toEqual(['adat causative']);
    expect(read(template({ fullcaus: 'etet', '83': 'etet' }))).toEqual(['etet causative']);
  });

  it('renumbers the templates that skip cell 192', () => {
    expect(read(template({ '193': 'ehetéd', '197': 'eheték' }))).toEqual([
      'ehetéd 2sg,archaic,definite,past,potential',
      'eheték 3pl,archaic,definite,past,potential'
    ]);
    expect(read(template({ '192': 'x', '193': 'eheté' }))[1]).toBe('eheté 3sg,archaic,definite,past,potential');
  });

  it('tells the number of the owner from the number of the thing owned', () => {
    const cell = (form: string) => ({ form, source: 'declension', tags: ['error-unrecognized-form', 'singular'] });
    expect(read({ forms: [cell('házé'), cell('házéi')] })).toEqual([
      'házé nonattributive-possessive,possessed-sg,sg',
      'házéi nonattributive-possessive,possessed-pl,sg'
    ]);
  });

  it('flags what it cannot analyse', () => {
    expect(read({ forms: [{ form: 'x', source: 'declension', tags: ['gibberish'] }] })).toEqual(['x  ?']);
  });
});

describe('formPageOf', () => {
  const senses = [{ tags: ['form-of', 'inessive', 'singular'], form_of: [{ word: 'ház' }] }];

  it('gives the word a page is a form of, with the other spellings of the page', () => {
    const page = { word: 'házban', senses, forms: [{ form: 'házba', tags: ['alternative'] }] };
    expect(formPageOf(page)?.map((r) => `${r.lemma} ${r.form.form} ${r.form.tags}`)).toEqual([
      'ház házban inessive,sg',
      'ház házba alternative,inessive,sg'
    ]);
  });

  it('leaves a word with its own table, or with a meaning of its own, alone', () => {
    expect(formPageOf({ word: 'nagyobb', senses, forms: [{ form: 'nagyobbat', source: 'declension' }] })).toBeNull();
    expect(formPageOf({ word: 'vár', senses: [...senses, {}] })).toBeNull();
  });
});

describe('pageOf', () => {
  const table = [{ form: 'x', source: 'declension' }];
  const of = (gloss: string, extra: object = {}) => pageOf({ word: 'w', senses: [{ glosses: [gloss] }], ...extra });
  const said = (gloss: string, tags: string[], ...words: string[]) => ({ glosses: [gloss], tags, form_of: words.map((word) => ({ word })) });

  it('reads the meaning where the source has no form_of', () => {
    expect(of('third-person singular single-possession possessive of kar (“faculty”)', { forms: table })).toEqual(['kar']);
    expect(of('alternative form of falvak, nominative plural of falu')).toEqual(['falu']);
  });

  it('trusts form_of, splits "or" and drops the prose beside it', () => {
    const page = (...s: ReturnType<typeof said>[]) => pageOf({ word: 'w', senses: s });
    expect(page(said('comparative degree of rég or régen: earlier', ['comparative'], 'rég or régen'))).toEqual(['rég', 'régen']);
    expect(page(said('present participle of átkel, crossing', ['participle'], 'átkel', 'crossing'))).toEqual(['átkel']);
  });

  it('leaves words as words', () => {
    // A suffix that describes forms, and a meaning that only mentions one.
    expect(of('Forms the plural of nouns')).toBeNull();
    expect(of('a house, the plural of which is irregular')).toBeNull();
    for (const [gloss, tag] of [['potential form of tesz', 'potential'], ['verbal noun of javít', 'noun-from-verb'], ['diminutive of hely', 'diminutive'], ['dialectal form of juhar', 'dialectal']])
      expect(pageOf({ word: 'w', senses: [said(gloss, [tag], 'x')], forms: table })).toBeNull();
    expect(of('comparative degree of nagy', { forms: table })).toBeNull();
    expect(pageOf({ word: 'w', senses: [{ glosses: ['plural of x'] }, { glosses: ['a word'] }] })).toBeNull();
    expect(pageOf({ word: 'w', senses: [] })).toEqual([]);
  });
});
