import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CASES, PERSONS, entryForms } from '../../engine/morph/tags';

// Importer output against the hand-written paradigms: nothing missing, nothing extra.
const sample = readFileSync('scripts/dict/sample-hu.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));

function gold(file: string) {
  const words: Record<string, Record<string, string[]>> = {};
  let current: Record<string, string[]> = {};
  for (const line of readFileSync(`src/lib/server/dict/${file}`, 'utf8').split('\n')) {
    if (line.startsWith('= ')) current = words[line.slice(2)] = {};
    else if (line && !line.startsWith('#')) {
      const [label, ...cells] = line.split(' ');
      current[label] = cells;
    }
  }
  return words;
}

/** "form tag,tag" for every variant of every cell. */
function analyses(cells: string[] | undefined, tags: string[][]) {
  if (!cells) return [];
  expect(cells).toHaveLength(tags.length);
  return cells.flatMap((cell, i) =>
    // "~form" is correct Hungarian that Wiktionary does not list: it must not appear from anywhere.
    cell === '-' ? [] : cell.split('|').filter((f) => !f.startsWith('~')).map((form) => {
      const dated = form.startsWith('*');
      return `${dated ? form.slice(1) : form} ${(dated ? [...tags[i], 'dated'] : [...tags[i]]).sort()}`;
    })
  );
}

const produced = (word: string, pos: string, keep: (tags: string[]) => boolean) => [
  ...new Set(
    sample
      .filter((e) => e.word === word && e.pos === pos)
      .flatMap((e) => entryForms(e))
      .filter((f) => !f.uncertain && keep(f.tags))
      .map((f) => `${f.form} ${f.tags}`)
  )
];

describe('gold set: verbs', () => {
  const moods = { ind: ['present'], past: ['past'], cond: ['conditional', 'present'], subj: ['subjunctive', 'present'] };
  const participles = ['present', 'past', 'future', 'adverbial'].map((t) => [`${t}-participle`]);
  it.each(Object.entries(gold('gold-verbs.txt')))('%s', (verb, lines) => {
    const expected = Object.entries(moods).flatMap(([name, mood]) => [
      ...analyses(lines[`${name}.i`], PERSONS.map((p) => [p, 'indefinite', ...mood])),
      ...analyses(lines[`${name}.d`], PERSONS.map((p) => [p, 'definite', ...mood])),
      ...analyses(lines[`${name}.l`], [['1sg', 'object-2nd', ...mood]])
    ]);
    expected.push(...analyses(lines.inf, [['infinitive'], ...PERSONS.map((p) => ['infinitive', p])]));
    expected.push(...analyses(lines.part, participles));
    // The archaic tenses and the derived verbs are outside the gold set.
    const covered = (tags: string[]) =>
      !tags.some((t) => ['archaic', 'potential', 'causative', 'future', 'verbal-noun', 'alternative'].includes(t)) ||
      tags.includes('future-participle');
    expect(produced(verb, 'verb', covered).sort()).toEqual(expected.sort());

    // The derived and archaic analyses that the set above leaves out.
    const only = (...wanted: string[]) => (tags: string[]) => wanted.every((t) => tags.includes(t));
    const check = (cells: string[] | undefined, tags: string[][], keep: (tags: string[]) => boolean) =>
      expect(produced(verb, 'verb', keep).sort()).toEqual(analyses(cells, tags).sort());
    check(lines.caus, [['causative']], only('causative'));
    check(
      lines.acond,
      [['1pl', 'definite', 'archaic', 'conditional', 'present']],
      (tags) => only('archaic', 'conditional')(tags) && !tags.includes('potential')
    );
    if (lines.apot) {
      const past = PERSONS.map((p) => [p, 'definite', 'past', 'archaic', 'potential']);
      check(lines.apot, past, only('definite', 'past', 'archaic', 'potential'));
    }
  });
});

describe('gold set: nouns', () => {
  // The source tabulates no -kor form.
  const tabulated = CASES.filter((c) => c !== 'temporal');
  it.each(Object.entries(gold('gold-nouns.txt')))('%s', (noun, lines) => {
    const expected = [
      ...analyses(lines.sg, tabulated.map((c) => [c, 'sg'])),
      ...analyses(lines.pl, tabulated.map((c) => [c, 'pl'])),
      ...analyses(lines.psg, PERSONS.map((p) => [`poss-${p}`, 'sg'])),
      ...analyses(lines.ppl, PERSONS.map((p) => [`poss-${p}`, 'pl'])),
      ...analyses(
        lines.e,
        ['sg', 'pl'].flatMap((n) => ['possessed-sg', 'possessed-pl'].map((o) => [n, o, 'nonattributive-possessive']))
      )
    ];
    const covered = (tags: string[]) =>
      tags.some((t) => CASES.includes(t) || t.startsWith('poss-') || t === 'nonattributive-possessive');
    expect(produced(noun, 'noun', covered).sort()).toEqual(expected.sort());
  });
});
