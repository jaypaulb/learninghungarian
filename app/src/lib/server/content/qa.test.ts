import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collector, exerciseStrings } from '../../../../scripts/content-strings.mjs';
import { contentTypes, requireQaHooks } from '../../../../scripts/content-types.mjs';
import {
  checkAnswerKeys,
  checkCitations,
  checkConsistency,
  checkNumerals,
  checkRecognition,
  checkSpelling,
  checkTranslations,
  checkUnmarked,
  parseAllowlist,
  words
} from '../../../../scripts/qa-checks.mjs';

const item = (type: string, payload: object, id?: string, file = 'a.yaml') => ({ file, at: 'x', type, id, payload });
const text = (t: string, kind: 'answer' | 'option' = 'answer') => ({ file: 'a.yaml', at: 'x', text: t, kind });

describe('content checks', () => {
  it.each([
    ['tiles that cannot build the answer', 'sentence_build', { words: ['van', 'Itt'], answer: 'Itt volt' }],
    ['a correctIndex outside the options', 'mcq', { options: ['a', 'b'], correctIndex: 2 }],
    ['a correctIndex between two options', 'mcq', { options: ['a', 'b'], correctIndex: 0.5 }],
    ['two options that read the same', 'mcq', { options: ['Ház', 'ház.'], correctIndex: 0 }],
    ['a meaning question with a repeated option', 'listening', { mode: 'meaning', options: ['a', 'a'], correctIndex: 0 }],
    ['a correct that is no option', 'dropdown', { options: ['a', 'b'], correct: 'c' }],
    ['a prompt without a blank', 'fill_blank', { prompt: 'Itt van.', answer: 'van' }],
    ['a prompt with two blanks', 'fill_blank', { prompt: '___ ___', answer: 'van' }]
  ])('reports %s', (_, type, payload) => {
    expect(checkAnswerKeys([item(type, payload)])).toMatchObject([{ severity: 'error', check: 'answer-key' }]);
  });

  it('reports a section, page or unit number that is not on the verified list', () => {
    const verified = 'Rulebook, 12th edition | §291 # https://example.com/rules\n';
    const run = (...sources: string[]) => checkCitations([{ file: 'a.yaml', doc: { frames: [{ sources }] } }], verified);
    expect(run('Rulebook, 12th edition, §291 (numbers)', 'Grammar (2nd ed.), chapter "The case system"', 'This course, lesson a1-numbers (Numbers 0–100)')).toEqual([]);
    for (const made of ['§2.5', 'p. 34', 'pp. 3-4', 'page 7', 'section 4', 'chapter 6', 'ch. 1', 'unit 1-2', '12. fejezet', '6.2'])
      expect(run(`Grammar, ${made}`), made).toMatchObject([{ severity: 'error', check: 'citation', at: 'frames[0].sources' }]);
    // A verified number is verified for its own book only.
    expect(run('Grammar, §291', 'Rulebook, 12th edition, §292')).toHaveLength(2);
    expect(checkCitations([], 'Rulebook | §1')).toMatchObject([{ severity: 'error' }]);
  });

  it('takes tiles in any order, and warns about a comma', () => {
    expect(checkAnswerKeys([item('sentence_build', { words: ['van.', 'Itt', 'egy ház'], answer: 'Itt egy ház van.' })])).toEqual([]);
    expect(checkAnswerKeys([item('transform', { answer: 'Nem, hanem' })])).toMatchObject([{ severity: 'warning' }]);
  });

  it('reports one srs id with two payloads', () => {
    const a = item('srs', { front: 'ház', back: 'house' }, 'vocab:haz');
    expect(checkConsistency([a, item('srs', { back: 'house', front: 'ház' }, 'vocab:haz', 'b.yaml')])).toEqual([]);
    expect(checkConsistency([a, item('srs', { front: 'ház', back: 'home' }, 'vocab:haz', 'b.yaml')])).toMatchObject([
      { severity: 'error', file: 'b.yaml' }
    ]);
  });

  it('warns about an example without English', () => {
    expect(checkTranslations([item('example', { hungarian: 'Szia!' })])).toMatchObject([{ severity: 'warning' }]);
  });

  it('splits words, without endings, numbers or blanks', () => {
    expect(words('A ház___ban -ben 3-kor e-mailt, BudapestEN ___')).toEqual(['A', 'e-mailt', 'Budapesten']);
  });

  it('reports unknown spellings unless allowed there, and wants a reason', async () => {
    const spell = async (list: string[]) => ({ unknown: list.filter((w) => ['hazz', 'Paul', 'vízet', 'miau'].includes(w)) });
    const names = parseAllowlist('# names\nPaul # a name\nmiau @ list.txt # a sound word\nhazz\n');
    expect(names.errors).toMatchObject([{ severity: 'error', at: 'line 4' }]);
    const allowed = { names: names.words, wrongOptions: new Set(['vízet']) };
    // A deliberate mistake passes as a wrong choice, and nowhere else: not as the right one, however often it is also an option.
    expect(await checkSpelling([text('vízet', 'option'), text('Paul miau'.slice(0, 4))], spell, allowed)).toEqual([]);
    expect(await checkSpelling([text('vízet', 'option'), text('Kérek vízet.')], spell, allowed)).toMatchObject([{ word: 'vízet' }]);
    expect(await checkSpelling([text('miau')], spell, allowed)).toMatchObject([{ word: 'miau' }]);
    expect(await checkSpelling([{ ...text('miau'), file: 'list.txt' }], spell, allowed)).toEqual([]);
  });

  it('only warns about a word the dictionary lacks, and tries its lemma first', async () => {
    const known = async (list: string[]) => new Set(list.filter((w) => w === 'könyv' || w === 'van'));
    const lemmas = async () => new Map([['könyvemet', 'könyv']]);
    const strings = [text('könyvemet van blabla')];
    expect(await checkRecognition(strings, known, lemmas)).toMatchObject([{ severity: 'warning', word: 'blabla' }]);
    expect(await checkRecognition(strings, known, null)).toHaveLength(2);
  });

  it('warns about a Hungarian sentence that English text shows bare, with its line', async () => {
    const hungarian = new Set(['kérném', 'a', 'számlát', 'fáj', 'fejem', 'mit', 'fogsz', 'csinálni', 'egy', 'kávét']);
    const known = async (list: string[]) => new Set(list.filter((w) => hungarian.has(w.toLowerCase())));
    const english = "Say: Kérném a számlát (the bill). 'Fáj a fejem.' means it hurts.\nAsk Mit fogsz\ncsinálni? or egy kávét";
    const c = collector('a.yaml');
    c.en(english, 'blocks[0].text');
    const found = await checkUnmarked(c.list, known, null, () => `text: >-\n  ${english}`);
    expect(found.map((f) => f.message)).toEqual([
      'line 2: Hungarian sentence neither quoted nor marked: "Kérném a számlát"',
      'line 3: Hungarian sentence neither quoted nor marked: "Mit fogsz csinálni?"'
    ]);
    // Listed: queued with the English around it, and no warning. An entry in no text is one.
    const listed = collector('a.yaml');
    listed.mark(['Kérném a számlát', 'Mit fogsz csinálni?', 'Nincs itt.']);
    listed.en(english, 'blocks[0].text');
    listed.unmet();
    const queued = listed.list.filter((s) => s.marked);
    expect(queued.map((s) => [s.at, s.en ? 'with English' : ''])).toEqual([
      ['blocks[0].text', 'with English'],
      ['blocks[0].text', 'with English'],
      ['hungarianInEnglish[2]', '']
    ]);
    expect((await checkUnmarked(listed.list, known, null, () => '')).map((f) => f.message)).toEqual([
      'listed sentence is in no English text of the page: "Nincs itt."'
    ]);
    const nested = collector('a.yaml');
    nested.mark(['Fáj a', 'Fáj a fejem']);
    nested.en('Fáj a fejem', 'blocks[0].text');
    expect(await checkUnmarked(nested.list, known, null, () => '')).toEqual([]);
  });

  it('does not take a word list, a name or an English "is" for a Hungarian sentence', async () => {
    const known = async (list: string[]) => new Set(list);
    const c = collector('a.yaml');
    c.en('New words: táska, táskám. Meet Szabó Éva. (Péter is) (I, Péter.) Ön is', 'blocks[0].text');
    expect(await checkUnmarked(c.list, known, null, () => '')).toEqual([]);
  });

  it('warns about a plural after a numeral, not about possessives or wrong options', async () => {
    const forms = async () => [
      { form: 'házak', tags: ['nominative', 'pl'] },
      { form: 'napjai', tags: ['pl', 'poss-3sg'] },
      { form: 'napjai', tags: ['nominative', 'pl'] }
    ];
    expect(await checkNumerals([text('három házak'), text('25 házak')], forms)).toHaveLength(2);
    expect(await checkNumerals([text('a hét napjai'), text('két házak', 'option'), text('sok házak')], forms)).toEqual([]);
  });

  it('reads an exercise as the learner completes it, in the language it is given', () => {
    const c = collector('a.yaml');
    exerciseStrings(c, { type: 'dropdown', payload: { prompt: 'Budapest___ élek. (I live.)', options: ['-en', '-ban'], correct: '-en' } }, 'a');
    exerciseStrings(c, { type: 'dialogue', payload: { gaps: [{ before: 'Jól', answer: 'vagyok', after: ', köszönöm.' }] } }, 'b');
    const payload = { prompt: "'Hany ora?' means:", options: ['amit', 'amitt'], correctIndex: 0 };
    exerciseStrings(c, { type: 'mcq', lang: { prompt: 'quoted', options: 'hu' }, payload }, 'c');
    // No accent anywhere, and nothing is guessed from that.
    expect(c.list.map((s) => [s.text, s.kind])).toEqual([
      ['Budapesten élek.', 'teaching'],
      ['Jól vagyok, köszönöm.', 'teaching'],
      ['Hany ora?', 'teaching'],
      ['amit', 'answer'],
      ['amitt', 'option']
    ]);
    expect(() => exerciseStrings(c, { type: 'mcq', payload }, 'd')).toThrow('say which language');
  });

  it('leaves an English choice out of a Hungarian prompt', () => {
    const c = collector('a.yaml');
    exerciseStrings(c, { type: 'dropdown', lang: { options: 'en' }, payload: { prompt: 'A kávé ___.', options: ['tasty', 'cold'], correct: 'tasty' } }, 'a');
    expect(c.list.map((s) => s.text)).toEqual(['A kávé ___.']);
  });

  it('covers every content type, and the content has no structural fault', () => {
    const found = contentTypes.map((type) => ({ type, docs: type.discover('content', { includeDrafts: true }) }));
    // Every type has both hooks and every string a language (a missing one throws).
    contentTypes.forEach(requireQaHooks);
    for (const { type, docs } of found) expect(type.hungarianStrings(docs), type.name).toBeInstanceOf(Array);
    const items = found.flatMap(({ type, docs }) => type.items(docs));
    expect(items.some((i) => i.file.endsWith('placement.yaml'))).toBe(true);
    expect([...checkAnswerKeys(items), ...checkConsistency(items)].filter((f) => f.severity === 'error')).toEqual([]);
  });

  it('lets a listed name carry a case ending, and nothing else', async () => {
    const all = async (list: string[]) => ({ unknown: list });
    const found = await checkSpelling([text('Davidnek Sammel Galwaybe Davidka cafét Daniel')], all, { names: new Set(['David', 'Sam', 'Galway', 'café', 'Dan']) });
    expect(found.map((f) => f.word)).toEqual(['Davidka', 'cafét', 'Daniel']);
  });

  it('names the type, both hooks and the documentation when a hook is missing', () => {
    expect(() => requireQaHooks({ name: 'stories', items: () => [] })).toThrow(
      /"stories" has no hungarianStrings hook.*hungarianStrings\(docs\) and items\(docs\).*content-authoring\.md, "Adding a content type"/
    );
  });

  it('checks a drill by its parts, and a choice sentence whole', () => {
    const drills = contentTypes.find((t) => t.name === 'drills')!;
    const docs = [
      {
        file: 'd.yaml',
        title: 'Where',
        frames: [
          { id: 'a', ask: 'form', hu: 'A(z) ___ vagyok.', en: 'I am in the ___.', fillers: { bolt: 'shop' } },
          { id: 'b', ask: 'choice', hu: 'A(z) ___ vagyok.', en: 'In it.', options: ['boltban', 'bolton'], answer: 'boltban' }
        ]
      }
    ];
    const found = drills.hungarianStrings(docs).map((s) => [s.text, s.kind]);
    expect(found).toEqual([
      ['A ___ vagyok.', 'teaching'],
      ['bolt', 'answer'],
      ['A boltban vagyok.', 'answer'],
      ['boltban', 'answer'],
      ['bolton', 'option']
    ]);
    expect(drills.items(docs)).toMatchObject([{ type: 'mcq', payload: { correctIndex: 0 } }]);
  });

  it('exits 1 on a bad key and 2 when nothing is wrong but not all was checked', () => {
    const dir = mkdtempSync(join(tmpdir(), 'content-qa-'));
    const run = (correct: string) => {
      writeFileSync(
        join(dir, 'placement.yaml'),
        `items:\n  - { id: x, type: dropdown, payload: { prompt: "___ van.", options: [Itt, Ott], correct: ${correct} } }\n`
      );
      const env = { ...process.env, CONTENT_DIR: dir, NLP_BASE_URL: '', DATABASE_URL: '' };
      return spawnSync('node', ['scripts/content-qa.mjs'], { env, encoding: 'utf8' });
    };
    const bad = run('Hol');
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('"Hol" is not one of the options');
    const partial = run('Itt');
    expect(partial.status).toBe(2);
    expect(partial.stdout).toContain('spelling was NOT checked');
    expect(partial.stdout).toContain('words and numerals were NOT checked');
  }, 60_000);
});
