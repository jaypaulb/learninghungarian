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

  it('marks dated adverbial participles separately, including potential forms and irregular tables', () => {
    expect(read(template({ 5: 'ülve', '5-alt': 'ülvén', '105-alt': 'ülhetvén' }))).toEqual([
      'ülve adverbial-participle',
      'ülvén adverbial-participle,dated',
      'ülhetvén adverbial-participle,dated,potential'
    ]);
    expect(read({ forms: [{ form: 'lévén', tags: ['participle', 'adverbial'] }] })).toEqual(['lévén adverbial-participle,dated']);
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

describe('a page that is more than a form', () => {
  const page = (word: string, pos: string, gloss: string, of: string) => ({
    word,
    pos,
    senses: [{ glosses: [gloss], tags: ['form-of'], form_of: [{ word: of }] }]
  });

  // The meanings as the source has them; the first is the issue's.
  it.each([
    ['javak', 'noun', 'plural of jó (“good”): goods', 'jó'],
    ['ideig', 'noun', 'terminative singular of idő, for a time, for a while', 'idő'],
    ['futótűzként', 'noun', 'essive-formal singular of futótűz, like wildfire', 'futótűz'],
    ['fűnek-fának', 'noun', 'dative singular of fű-fa: to everybody, to everyone and their brother', 'fű-fa'],
    ['készenlétben', 'noun', 'inessive singular of készenlét: at the ready', 'készenlét'],
    ['viszonzásul', 'noun', 'essive-modal singular of viszonzás: in exchange, in return', 'viszonzás'],
    ['egyben-másban', 'noun', 'inessive of egy-más: in some ways, in certain ways', 'egy-más'],
    ['mikorra', 'adv', 'sublative of mikor, by what time, by when', 'mikor'],
    ['legjobbként', 'adj', 'essive-formal singular of legjobb, as the best', 'legjobb'],
    ['későbbre', 'adj', 'sublative singular of később: to a later point in time', 'később'],
    ['árán', 'noun', 'superessive of ára, at (the) price of', 'ára'],
    ['fűvel-fával', 'noun', 'instrumental singular of fű-fa: with everybody, with everyone and their brother, with the whole world', 'fű-fa'],
    [
      'holtáiglan',
      'adv',
      'archaic form of holtáig, terminative singular of holta (“his/her death”): till his/her/its death, forever (all his/her life, while he/she lives)',
      'holta'
    ],
    ['holtiglan', 'adv', "archaic form of halálig, terminative singular of holt: till death, forever (all one's life, while one lives)", 'holt']
  ])('keeps %s as a word', (word, pos, gloss, of) => {
    expect(formPageOf(page(word, pos, gloss, of))).toBeNull();
    expect(pageOf(page(word, pos, gloss, of))).toBeNull();
  });

  it.each([
    ['jók', 'noun', 'nominative plural of jó', 'jó'],
    ['bolyhok', 'noun', 'nominative plural of bolyh or boholy', 'bolyh'],
    ['minket', 'pron', 'accusative of mi (“we”): us (as the direct object of a verb)', 'mi'],
    ['ezek', 'det', 'nominative plural of ez: these', 'ez'],
    ['evő', 'verb', 'present participle of eszik: eating', 'eszik']
  ])('leaves %s as a form of its word', (word, pos, gloss, of) => {
    expect(pageOf(page(word, pos, gloss, of))).toEqual([of]);
  });
});

describe('two possessives of one word that mean different things', () => {
  const kept = (word: string, gloss: string, of: string) => {
    const entry = { word, pos: 'noun', senses: [{ glosses: [gloss], tags: ['form-of'], form_of: [{ word: of }] }] };
    return [formPageOf(entry), pageOf(entry)];
  };

  it.each([
    ['borja', 'third-person singular single-possession possessive of borjú, a cow’s calf', 'borjú'],
    ['borjúja', 'third-person singular single-possession possessive of borjú, a calf owned by a person', 'borjú'],
    ['karja', 'third-person singular single-possession possessive of kar (“arm, lever”)', 'kar']
  ])('keeps %s as a word', (word, gloss, of) => {
    expect(kept(word, gloss, of)).toEqual([null, null]);
  });

  it('leaves the verb spelled like one of them alone', () => {
    const verb = { word: 'nője', pos: 'verb', senses: [{ glosses: ['third-person singular subjunctive present definite of nő'], tags: ['form-of'], form_of: [{ word: 'nő' }] }] };
    expect(formPageOf(verb)).not.toBeNull();
  });

  it('leaves a possessive that is only translated as a form of its word', () => {
    expect(kept('lánya', 'third-person singular single-possession possessive of lány: one’s daughter', 'lány')[1]).toEqual(['lány']);
  });
});

describe('a table that is wrong in the source', () => {
  it('gives végi (final) the front vowel of vég (end)', () => {
    const forms = ['végi', 'végiek', 'véginak', 'végiekat', 'végival', 'végiekon', 'végiból', 'végiért', 'végiéi'];
    const read = entryForms({ word: 'végi', forms: forms.map((form) => ({ form, source: 'declension', tags: ['dative'] })) });
    expect(read.map((f) => f.form)).toEqual(['végi', 'végiek', 'véginek', 'végieket', 'végivel', 'végieken', 'végiből', 'végiért', 'végiéi']);
  });
});
