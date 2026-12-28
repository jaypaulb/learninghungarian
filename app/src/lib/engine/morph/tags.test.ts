import { describe, expect, it } from 'vitest';
import { CANONICAL_TAGS, CASES, PERSONS, entryForms, mapTags } from './tags';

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

/** A verb table as the extract gives it: person tags shifted by one column, formal duplicates. */
const shifted = (words: string[], ...extra: string[]) => {
  const columns = [
    ['second-person', 'singular'],
    ['third-person', 'singular'],
    ['first-person', 'plural'],
    ['second-person', 'plural'],
    ['third-person', 'plural'],
    []
  ];
  return words.map((form, i) => ({
    form,
    source: 'conjugation',
    tags: ['error-unrecognized-form', ...columns[i], ...extra]
  }));
};

describe('entryForms on a shifted verb table', () => {
  const table = [
    { form: 'hu-conj-ok', source: 'conjugation', tags: ['inflection-template'] },
    ...shifted(['olvasok', 'olvasol', 'olvas', 'olvasunk', 'olvastok', 'olvasnak'], 'indefinite'),
    ...shifted(['olvasom', 'olvasod', 'olvassa', 'olvassuk', 'olvassátok', 'olvassák'], 'definite')
  ];
  const tagsOf = (source: typeof table, form: string) => entryForms(source).find((f) => f.form === form)?.tags;

  it('reads person from the order of the cells', () => {
    expect(tagsOf(table, 'olvasom')).toEqual(['1sg', 'definite', 'present']);
    expect(tagsOf(table, 'olvas')).toEqual(['3sg', 'indefinite', 'present']);
    expect(tagsOf(table, 'olvassák')).toEqual(['3pl', 'definite', 'present']);
  });

  it('does not guess when a cell is missing', () => {
    const cut = entryForms(table.slice(0, -1)).filter((f) => f.tags.includes('definite'));
    expect(cut).toHaveLength(5);
    expect(cut.every((f) => f.tags.length === 1 && f.rawTags.includes('unaligned-table-cell'))).toBe(true);
  });
});
