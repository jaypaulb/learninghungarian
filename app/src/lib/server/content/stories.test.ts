import { describe, expect, it, vi } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { CANONICAL_TAGS } from '#lib/engine/morph/tags.ts';
import type { Story, StoryToken } from '#lib/engine/story.ts';
import type { Candidate, Candidates } from '#lib/server/dict/lookup.ts';
import type { Analysis } from '#lib/server/nlp/client.ts';
import { POSSESSIVE_WITH_CASE, POTENTIAL_PARTICIPLE, storySchema } from '../../../../scripts/content-schema.mjs';
import { contentTypes, readGrammarLevels, readStory } from '../../../../scripts/content-types.mjs';
import { passFile, passHash, requirePass, storyLists } from '../../../../scripts/story-pass.mjs';
import { numberValue } from '#lib/engine/numbers-hu.ts';
import { checkStory, storyText } from '../../../../scripts/story-check.mjs';
import services from './fixtures/story-services.json';

const SMOKE = 'content/stories/A1/smoke-test.yaml';
const fixture = (name: string) => readStory(`src/lib/server/content/fixtures/${name}.yaml`);
const type = contentTypes.find((t) => t.name === 'stories')!;

// ---- the file ----

/** The fixture story with one thing changed, and what the schema says about it. */
function problems(change: (story: any) => void): string {
  const story = parse(readFileSync(SMOKE, 'utf8'));
  change(story);
  const result = storySchema.safeParse(story);
  return result.success ? 'valid' : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
}

describe('the story file', () => {
  it('accepts the fixture', () => expect(problems(() => {})).toBe('valid'));

  it.each<[string, (s: any) => void, RegExp]>([
    ['an id that does not start with story-', (s) => (s.id = 'smoke-test'), /story-<slug>/],
    ['a level the course does not have', (s) => (s.level = 'C1'), /level/],
    ['an unknown series', (s) => (s.series = 'misc'), /series/],
    ['an exam topic that the exam does not have', (s) => (s.examTopic = 'geography'), /examTopic/],
    ['a key that is not in the format', (s) => (s.sentnces = []), /unrecognized key/i],
    ['two sentences with one id', (s) => (s.sentences[1].id = 's1'), /duplicate sentence id/],
    ['two questions with one id', (s) => (s.questions[1].id = 'q1'), /duplicate question id/],
    ['a token that is not in the sentence', (s) => (s.sentences[0].tokens[2].t = 'teát', delete s.sentences[0].tokens[2].parts), /expected the token "teát" at " kávét/],
    ['a word without a token', (s) => s.sentences[0].tokens.pop(), /no token for "almát\."/],
    ['a missing word in the middle', (s) => s.sentences[0].tokens.splice(1, 1), /expected the token "kávét"/],
    ['tokens in the wrong order', (s) => s.sentences[1].tokens.reverse(), /expected the token "finom"/],
    ['one word cut into two tokens', (s) => s.sentences[1].tokens.splice(4, 1, { t: 'fin', g: 'x', lemma: 'finom' }, { t: 'om', g: 'x', lemma: 'finom' }), /expected the token "om"/],
    ['punctuation inside a token', (s) => (s.sentences[1].tokens[4].t = 'finom!'), /without the punctuation/],
    ['parts that do not join to the word', (s) => (s.sentences[0].tokens[2].parts = ['kávé', 'at']), /parts join to "kávéat"/],
    ['no gloss', (s) => delete s.sentences[0].tokens[0].g, /tokens\.0\.g/],
    ['no lemma', (s) => delete s.sentences[0].tokens[0].lemma, /"Kérek" needs a lemma/],
    ['a name in small letters', (s) => (s.sentences[0].tokens[2].name = true), /starts with a capital/],
    ['a name that is also a sound word', (s) => Object.assign(s.sentences[0].tokens[0], { name: true, sound: true }), /not both/],
    ['decomposed accents', (s) => (s.title = s.title.normalize('NFD')), /NFC/],
    ['nine new words', (s) => (s.newWords = ['kér', 'egy', 'kávé', 'és', 'két', 'alma', 'ez', 'a', 'nagyon']), /at most 8/],
    ['a new word that the story does not use', (s) => (s.newWords = ['tea']), /"tea" is the lemma of no token/],
    ['a new word listed twice', (s) => (s.newWords = ['kávé', 'kávé']), /listed twice/],
    ['new grammar that is not a tag', (s) => (s.newGrammar = ['imperative']), /newGrammar/],
    ['two questions', (s) => s.questions.pop(), /questions/],
    ['six phrases', (s) => s.phrases.push(...s.phrases), /phrases/],
    ['a phrase without a number', (s) => delete s.phrases[0].n, /phrases\.0\.n/],
    ['two phrases with one number', (s) => (s.phrases[1].n = 1), /two phrases have the same number/],
    ['a Hungarian question at A1', (s) => (s.questions[0].lang.prompt = 'hu'), /q1: at A1 a question is asked in English/],
    ['an English question from A2', (s) => (s.level = 'A2'), /q1: at A2 a question is asked in Hungarian/],
    ['a question without a language', (s) => delete s.questions[0].lang, /questions\.0\.lang/],
    ['choices without a language', (s) => delete s.questions[0].lang.options, /which language the options are in/],
    ['a question of a type stories do not have', (s) => (s.questions[0].type = 'match'), /questions\.0\.type/],
    ['a question whose answer is missing', (s) => (s.questions[2].payload = { prompt: 'Ez ___.' }), /fill_blank/],
    ['a register outside the real-life series', (s) => (s.register = 'formal'), /only a real-life dialogue has a register/],
    ['a real-life dialogue without a register', (s) => (s.series = 'real-life'), /says its register/],
    ['another register', (s) => Object.assign(s, { series: 'real-life', register: 'polite' }), /register: Invalid/],
    ['a real-life sentence without a speaker', (s) => (Object.assign(s, { series: 'real-life', register: 'formal' }), delete s.sentences[1].speaker), /s2: every sentence of a real-life dialogue has a speaker/],
    ['a question that would move a review card', (s) => (s.questions[0].srs = 'vocab:kave'), /unrecognized key/i]
  ])('refuses %s', (_, change, message) => {
    expect(problems(change)).toMatch(message);
  });
});

describe('the stories folder', () => {
  /** A content folder with only skills and the fixture story, after a change. */
  function folder(change: (dir: string) => void) {
    const dir = mkdtempSync(join(tmpdir(), 'stories-'));
    cpSync('content/skills.yaml', join(dir, 'skills.yaml'));
    mkdirSync(join(dir, 'stories/A1'), { recursive: true });
    cpSync(SMOKE, join(dir, 'stories/A1/smoke-test.yaml'));
    change(dir);
    return dir;
  }
  const discover = (dir: string, includeDrafts = true) => type.discover(dir, { includeDrafts });
  const edit = (dir: string, change: (story: any) => void, to = 'smoke-test') => {
    const story = parse(readFileSync(join(dir, 'stories/A1/smoke-test.yaml'), 'utf8'));
    change(story);
    writeFileSync(join(dir, `stories/A1/${to}.yaml`), stringify(story));
  };

  it('leaves folders that begin with _ to the authors', () => {
    const dir = folder((d) => {
      mkdirSync(join(d, 'stories/_series'));
      writeFileSync(join(d, 'stories/_series/bedtime.md'), '# Bedtime');
      writeFileSync(join(d, 'stories/_series/not-a-story.yaml'), 'x: 1');
    });
    expect(discover(dir).map((s: Story) => s.id)).toEqual(['story-smoke-test']);
  });

  it('finds a draft only when drafts are asked for', () => {
    const dir = folder(() => {});
    expect(discover(dir).map((s: Story) => s.id)).toEqual(['story-smoke-test']);
    expect(discover(dir, false)).toEqual([]);
  });

  it.each<[string, (dir: string) => void, RegExp]>([
    ['a level that is not the folder', (d) => edit(d, (s) => ((s.level = 'A2'), delete s.questions)), /level A2 != directory A1/],
    ['a folder that is not a level', (d) => mkdirSync(join(d, 'stories/A3')), /A3: not a story level/],
    ['one id in two files', (d) => edit(d, () => {}, 'again'), /duplicate story id/],
    ['an unknown skill tag', (d) => edit(d, (s) => (s.questions[0].skills = ['juggling'])), /unknown skill tag "juggling"/]
  ])('refuses %s', (_, change, message) => {
    expect(() => discover(folder(change))).toThrow(message);
  });

  it('lists every sentence for both voices, and a phrase that no sentence says', () => {
    const strings = type.audioStrings(discover(folder(() => {})));
    expect(strings).toEqual([
      { text: 'Kérek egy kávét és két almát.', voices: 'paired' },
      { text: 'Ez a kávé nagyon finom!', voices: 'paired' },
      { text: 'Köszönöm szépen!', voices: 'paired' }
    ]);
  });

  it('lists a line of a real-life dialogue for the voice of its speaker only', () => {
    const [smoke] = discover(folder(() => {})); // its sentences have speakers too, and stay paired
    const [s1, s2] = smoke.sentences;
    const strings = type.audioStrings([{ ...smoke, series: 'real-life', sentences: [s1, { ...s2, speaker: 'b' }] }]);
    expect(strings.map((s) => s.voices)).toEqual(['single', 'male', 'paired']); // the last is a phrase that nobody says
  });

  it('takes a phrase that is a whole line of a real-life dialogue from that line, also with a digit at the end', () => {
    const strings = type.audioStrings([{ series: 'real-life', sentences: [{ hu: 'Ez 100.', speaker: 'b' }], phrases: [{ hu: 'Ez 100.' }] }]);
    expect(strings).toEqual([{ text: 'Ez 100.', voices: 'male' }]);
  });

  it.each([
    ['100 helyen', 'Van 100 helyen kávé.', true],
    ['100 helyen', 'A 100. helyen van.', false], // in the hundredth place
    ['100. helyen', 'A 100. helyen van.', true],
    ['100. helyen', 'Van 100 helyen kávé.', false],
    ['Ez 100.', 'Ez 100.', false], // a digit at the end: by its own clip only
    ['5 óra', 'Az 2,5 óra.', false],
    ['100 kávé', 'Ez 2 100 kávé.', false],
    ['Kérek egy kávét.', 'Kérek egy kávét és két almát.', true],
    ['„Két almát!”', 'Kérek egy kávét és két almát.', true],
    ['Igen kérek', 'Igen, kérek.', false],
    ['kávé', 'Kérek egy kávét.', false],
    ['Kérsz kávét?', 'Kérsz kávét? Igen.', true],
    ['Kérsz kávét?', 'Kérsz kávét.', false],
    ['Kérsz kávét.', 'Kérsz kávét?', false]
  ])('the phrase "%s" is said by "%s": %s', (phrase, hu, said) => {
    const strings = type.audioStrings([{ sentences: [{ hu }], phrases: [{ hu: phrase }] }]);
    expect(strings.map((s) => s.text)).toEqual(said ? [hu] : [hu, phrase]);
  });

  it('leaves an English choice out of a Hungarian prompt', () => {
    const docs = discover(folder(() => {}));
    const [, q] = docs[0].questions;
    q.lang = { prompt: 'hu', options: 'en' }; // as from A2
    Object.assign(q.payload, { prompt: 'A kávé ___.', options: ['tasty', 'cold'], correct: 'tasty' });
    const q2 = type.hungarianStrings!(docs).filter((s) => s.at.startsWith('questions[q2]'));
    expect(q2.map((s) => s.text)).toEqual(['A kávé ___.']);
  });

  it('gives the content checks every Hungarian text, and no English', () => {
    const docs = discover(folder((d) => edit(d, (s) => (s.newWords = ['kávé']))));
    const strings = type.hungarianStrings!(docs);
    expect(Object.fromEntries(strings.map((s) => [s.at, s.text]))).toEqual({
      title: 'Kérek egy kávét',
      'newWords[0]': 'kávé',
      'sentences[s1].hu': 'Kérek egy kávét és két almát.',
      'sentences[s2].hu': 'Ez a kávé nagyon finom!',
      'phrases[0].hu': 'Kérek egy kávét.',
      'phrases[1].hu': 'Ez a kávé nagyon finom!',
      'phrases[2].hu': 'Köszönöm szépen!',
      'questions[q2].payload.prompt': 'két', // the answer in its English sentence
      'questions[q2].payload.options[0]': 'egy',
      'questions[q2].payload.options[1]': 'két',
      'questions[q3].payload.answer': 'finom'
    });
    expect(strings.filter((s) => s.kind === 'option').map((s) => s.text)).toEqual(['egy']); // wrong on purpose
    expect(type.items!(docs).map((i) => [i.at, i.type])).toEqual([['questions[q1]', 'mcq'], ['questions[q2]', 'dropdown'], ['questions[q3]', 'fill_blank']]);
  });
});

// ---- the grammar list ----

describe('grammar-levels.yaml', () => {
  const { tags, setForms } = readGrammarLevels('content');

  it('has a line for every tag of the dictionary', () => {
    expect(tags.dated).toMatchObject({ level: null, lesson: null });
    expect(Object.keys(tags).sort()).toEqual([...CANONICAL_TAGS, POSSESSIVE_WITH_CASE, POTENTIAL_PARTICIPLE].sort());
  });

  it('names a lesson of the level it gives', () => {
    const lessons = new Map(
      contentTypes.find((t) => t.name === 'course')!.discover('content', { includeDrafts: false })
        .lessons.map((l: { id: string; file: string }) => [l.id, l.file.split('/')[1]])
    );
    for (const [name, row] of [...Object.entries(tags), ...setForms.map((f) => [f.form, f] as const)]) {
      if (row.lesson) expect(lessons.get(row.lesson), name).toBe(row.level);
    }
  });
});

// ---- the recorded pass ----

describe('the recorded pass', () => {
  const lists = storyLists();
  /** The fixture story as reviewed, in a content folder with the real lists, after a pass. */
  function reviewed() {
    const dir = mkdtempSync(join(tmpdir(), 'story-pass-'));
    cpSync('content', dir, { recursive: true });
    const file = join(dir, 'stories/A1/smoke-test.yaml');
    const story = { ...readStory(file), status: 'reviewed' as const, file };
    writeFileSync(passFile(file), `${passHash(story, lists)}\n`);
    return { dir, story };
  }
  const change = (dir: string, name: string, from: RegExp, to: string) => {
    const file = join(dir, 'wordlists', name);
    const text = readFileSync(file, 'utf8');
    expect(text).toMatch(from);
    writeFileSync(file, text.replace(from, to));
  };

  it('is needed by a story that is not a draft', () => {
    const { story } = reviewed();
    expect(() => requirePass(story)).not.toThrow();
    rmSync(passFile(story.file));
    expect(() => requirePass(story)).toThrow(/no recorded pass/);
    expect(() => requirePass({ ...story, status: 'draft' })).not.toThrow();
  });

  it('ends when the checked part of the story changes, and only then', () => {
    const { story } = reviewed();
    const [first, ...rest] = story.sentences;
    const gloss = { ...first, tokens: first.tokens.map((w, i) => (i ? w : { ...w, g: 'dog' })) };
    expect(() => requirePass({ ...story, sentences: [gloss, ...rest] })).toThrow(/has changed since it passed/);
    expect(() => requirePass({ ...story, level: 'A2' })).toThrow(/has changed/);
    expect(() => requirePass({ ...story, minutes: 9 })).not.toThrow();
  });

  it.each<[string, RegExp, string]>([
    ['levels.tsv', /\tA2\t/, '\tB1\t'],
    ['excluded.tsv', /$/, 'próbaszó\ttest word\n'],
    ['grammar-levels.yaml', /accusative: \{ level: A1, lesson: a1-accusative/, 'accusative: { level: A2, lesson: a1-accusative']
  ])('ends when %s changes', (name, from, to) => {
    const { dir, story } = reviewed();
    change(dir, name, from, to);
    expect(() => requirePass(story)).toThrow(/has changed since it passed/);
  });

  it('never takes a reviewed story with a drafted gloss, whatever its record says', () => {
    const { story } = reviewed();
    story.sentences[0].tokens[0].g += ' ??';
    writeFileSync(passFile(story.file), passHash(story, lists));
    expect(() => requirePass(story)).toThrow('still a draft');
    expect(() => requirePass({ ...story, status: 'draft' })).not.toThrow();
  });

  // Without the services, so scripts/verify.sh finds a story that was not checked again.
  const stories: (Story & { file: string })[] = type.discover('content', { includeDrafts: true });
  it.each(stories)('is there and up to date for $id', (story) => {
    requirePass(story);
  });
});

// ---- the level check ----

const lists = storyLists();
const key = (id: string) => services.analyses[id as keyof typeof services.analyses] as unknown as Analysis;
/** The answers of the real dictionary and language service, recorded from `stories:check`. */
const recorded = (id: string) =>
  [
    async (form: string) => services.forms[form as keyof typeof services.forms] as unknown as Candidates,
    async () => key(id)
  ] as const;

const word = (lemma: string, pos: string, glosses: string[], tags: string[] = [], more = {}) =>
  ({ lemma, pos, glosses, tags, uncertain: false, ...more }) as unknown as Candidate;

type Heard = { lemma: string; pos: string; feats: Record<string, unknown> };
/** A one-sentence story, a dictionary of just these words, and a service that hears what it is told. */
function run(
  tokens: (Partial<StoryToken> & { t: string; g: string })[],
  dictionary: Record<string, Candidate[]>,
  { heard = {}, accentInsensitive = false, ...story }: Partial<Story> & { heard?: Record<string, Heard>; accentInsensitive?: boolean } = {}
) {
  const hu = tokens.map((w) => w.t).join(' ') + '.';
  const full = { ...readStory(SMOKE), newWords: [], newGrammar: [], ...story, id: 'story-x', sentences: [{ id: 's1', hu, en: 'x', speaker: null, tokens }] } as Story;
  let at = 0;
  const analysis = {
    sentences: [{ tokens: tokens.map(({ t }) => {
      const start = hu.indexOf(t, at);
      at = start + t.length;
      return { text: t, start, end: at, ...(heard[t] ?? { lemma: t, pos: 'X', feats: {} }) };
    }) }]
  } as unknown as Analysis;
  const analyze = vi.fn(async () => analysis);
  const lookup = async (form: string) => ({ candidates: dictionary[form] ?? [], accentInsensitive }) as unknown as Candidates;
  return checkStory(full, lists, lookup, analyze).then((r) => ({ ...r, calls: analyze.mock.calls.length, text: r.errors.map((e) => e.message).join('\n') }));
}

const haz = { ház: [word('ház', 'noun', ['house'], ['nominative', 'sg'])] };
const HOUSE = { t: 'ház', g: 'house', lemma: 'ház' };

describe('the level check', () => {
  it('passes the fixture story, asking the language service once', async () => {
    const story = readStory(SMOKE);
    const [lookup, answer] = recorded(story.id);
    const analyze = vi.fn(answer);
    const report = await checkStory(story, lists, lookup, analyze);
    expect(report).toMatchObject({ errors: [], total: 11, known: 11, byAuthor: [] });
    expect(analyze.mock.calls).toEqual([[storyText(story)]]);
  });

  it('refuses a drafted gloss until the author takes the ?? off', async () => {
    const story = readStory(SMOKE);
    story.sentences[0].tokens[0].g += ' ??';
    const { errors } = await checkStory(story, lists, ...recorded(story.id));
    expect(errors.map((e) => e.message)).toEqual([expect.stringContaining('is a draft')]);
  });

  // 1 is known, 0 above the level; at A1, A2 and B1.
  it.each<[string, string]>([
    ['tíz', '111'], ['húsz', '111'], ['huszonkét', '111'], ['száz', '111'], ['ezer', '111'], ['millió', '111'],
    ['száztíz', '011'], ['százhúsz', '011'], ['kétszáz', '011'], ['ezerötszáz', '011'], ['tízezer', '011'], ['kétmillió', '011'],
    ['milliárd', '001']
  ])('levels the numeral %s by the list or its value, whichever is easier: listed, checked or neither', async (t, expected) => {
    const lemma = t === 'huszonkét' ? 'huszonkettő' : t;
    const listed = { [t]: [word(lemma, 'num', ['x'], ['nominative', 'sg'])] };
    // A word without a value (millió, milliárd) is an ordinary one: the dictionary or the author must vouch for it.
    const vouched = numberValue(t) === null ? [[{}, listed] as const] : ([[{}, listed], [{}, {}], [{ checked: 'a numeral' }, {}]] as const);
    for (const [i, level] of (['A1', 'A2', 'B1'] as const).entries()) {
      for (const [token, dictionary] of vouched) {
        const r = await run([{ t, g: 'x', lemma, ...token }], dictionary, { level });
        expect([level, r.known, r.total]).toEqual([level, Number(expected[i]), 1]);
      }
    }
  });

  // A number the dictionary lacks: the author vouches, and the value gives the level.
  it('levels tízkor by its numeral', async () => {
    for (const level of ['A1', 'A2', 'B1'] as const) {
      const heard = { tízkor: { lemma: 'tíz', pos: 'NUM', feats: {} } };
      const r = await run([{ t: 'tízkor', g: 'at ten', lemma: 'tíz', checked: 'tíz with -kor' }], {}, { level, heard });
      expect([level, r.known, r.text]).toEqual([level, 1, '']);
    }
  });

  it.each<[string, string, string, string]>([
    ['ezerért', 'ezer', 'causal-final', '001'],
    ['háromszázat', 'háromszáz', 'accusative', '011']
  ])('levels %s by its numeral and its ending', async (t, lemma, tag, expected) => {
    const listed = { [t]: [word(lemma, 'num', ['x'], [tag, 'sg'])] };
    for (const [i, level] of (['A1', 'A2', 'B1'] as const).entries()) {
      const r = await run([{ t, g: 'x', lemma }], listed, { level });
      expect([level, r.errors.length === 0]).toEqual([level, expected[i] === '1']);
    }
  });

  it('does not let a numeral above the level pass as a number', async () => {
    const { known, total } = await run([{ t: 'milliárd', g: 'billion', lemma: 'milliárd' }], { milliárd: [word('milliárd', 'num', ['billion'], ['nominative', 'sg'])] });
    expect([known, total]).toEqual([0, 1]);
  });

  it('refuses a conditional at A1', async () => {
    const story = fixture('story-too-hard-grammar');
    const { errors } = await checkStory(story, lists, ...recorded(story.id));
    expect(errors.map((e) => e.message).join('\n')).toMatch(/uses conditional \(B1, b1-conditional\)/);
  });

  it('refuses a story with too many words off the list', async () => {
    const story = fixture('story-off-list-words');
    const { errors, total, known } = await checkStory(story, lists, ...recorded(story.id));
    expect([known, total]).toEqual([7, 10]);
    expect(errors.map((e) => e.message)).toEqual(['7 of 10 words (70.0%) are at A1; 95% are needed']);
  });

  const dictionary = { ...haz, kastély: [word('kastély', 'noun', ['castle'], ['nominative', 'sg'])] };
  const CASTLE = { t: 'kastély', g: 'castle', lemma: 'kastély' };
  it.each([[19, true], [18, false]])('%i known words and one that is not: passes is %s', async (n, passes) => {
    const report = await run([...Array(n).fill(HOUSE), CASTLE], dictionary);
    expect([report.known, report.total]).toEqual([n, n + 1]);
    expect(report.errors.length === 0).toBe(passes);
  });

  it('counts a new word as known, and leaves names and sound words out', async () => {
    const tokens = [HOUSE, CASTLE, { t: 'Anna', g: 'Anna', name: true as const }, { t: 'miau', g: 'miaow', sound: true as const }];
    const report = await run(tokens, dictionary, { newWords: ['kastély'], heard: { Anna: { lemma: 'Anna', pos: 'PROPN', feats: {} } } });
    expect(report).toMatchObject({ errors: [], total: 2, known: 2, uncounted: ['Anna', 'miau'] });
    expect(report.warnings.map((w) => w.message).join()).toMatch(/"kastély" is used 1 time;/);
  });

  it('refuses a hard word that is passed off as a name', async () => {
    const report = await run([HOUSE, { t: 'Kastély', g: 'castle', name: true }], { ...haz, Kastély: dictionary.kastély });
    expect(report.text).toMatch(/marked as a name, but the dictionary has it as kastély \(noun\)/);
  });

  it('refuses a story without one word to check', async () => {
    expect((await run([{ t: 'Miau', g: 'miaow', sound: true }], {})).text).toMatch(/no words to check/);
  });

  // vár: "to wait" is A1, "castle" is B2, and both are spelled the same.
  const var_ = { vár: [word('vár', 'verb', ['to wait for'], ['3sg', 'indefinite', 'present']), word('vár', 'noun', ['castle, fortress'], ['nominative', 'sg'])] };
  it.each<[string, Partial<StoryToken>, RegExp]>([
    ['takes the easy meaning when the gloss says so', { g: 'waits' }, /^$/],
    ['takes the hard meaning when the gloss says so', { g: 'castle' }, /0 of 1 words/],
    ['asks when the gloss does not decide', { g: 'fort' }, /add pos: vár, verb \(A1/],
    ['believes the part of speech the author adds', { g: 'fort', pos: 'noun' }, /0 of 1 words/]
  ])('one spelling at two levels: %s', async (_, token, message) => {
    const report = await run([{ t: 'vár', lemma: 'vár', g: '', ...token }], var_);
    expect(report.text).toMatch(message);
  });

  // The dictionary's own rows and meanings. The verdict may not depend on the entry that the author names.
  const twins: Record<string, Candidate[]> = {
    lesz: [word('van', 'verb', ['to be'], ['3sg', 'future', 'indefinite']), word('lesz', 'verb', ['future of van (“to be”): will be'], ['3sg', 'indefinite', 'present'])],
    leszek: [word('van', 'verb', ['to be'], ['1sg', 'future', 'indefinite']), word('lesz', 'verb', ['future of van (“to be”): will be'], ['1sg', 'indefinite', 'present'])],
    látható: [word('lát', 'verb', ['to see'], ['potential', 'present-participle']), word('látható', 'adj', ['visible'], ['nominative', 'sg'])],
    nagyobb: [word('nagy', 'adj', ['big, great'], ['comparative']), word('nagyobb', 'adj', ['comparative degree of nagy'], ['nominative', 'sg'])],
    fordító: [word('fordít', 'verb', ['to translate'], ['present-participle']), word('fordító', 'noun', ['translator'], ['nominative', 'sg'])],
    eszik: [word('eszik', 'verb', ['to eat'], ['3sg', 'indefinite', 'present']), word('esz', 'verb', ['to eat'], ['3pl', 'definite', 'present'])]
  };
  it.each<[string, string, string[], Story['level'], RegExp]>([
    ['lesz', 'will be', ['lesz', 'van'], 'A1', /^$/], // on the list as a word
    ['leszek', 'will be', ['lesz', 'van'], 'A1', /uses future/], // its other forms are the future of van
    ['látható', 'visible', ['látható', 'lát'], 'A2', /uses potential-participle/],
    ['látható', 'visible', ['látható', 'lát'], 'B1', /^$/], // on the list as a word from here
    ['látható', 'can be seen', ['látható', 'lát'], 'B1', /^$/],
    ['nagyobb', 'bigger', ['nagyobb', 'nagy'], 'A2', /uses comparative/],
    ['nagyobb', 'bigger', ['nagyobb', 'nagy'], 'B1', /^$/],
    ['fordító', 'translator', ['fordító', 'fordít'], 'A2', /^0 of 1 words/], // knowing "to translate" does not help
    ['eszik', 'eats', ['eszik', 'esz'], 'A1', /^$/] // the gloss fits a word the learner knows, and a rare one
  ])('judges %s (%s) alike as %j at %s', async (t, g, lemmas, level, message) => {
    for (const lemma of lemmas) expect((await run([{ t, g, lemma }], twins, { level })).text, lemma).toMatch(message);
  });

  it('grades the tense of the form even when the lemma first glosses the future', async () => {
    const dictionary = {
      ...twins,
      Holnap: [word('holnap', 'adv', ['tomorrow'])],
      otthon: [word('otthon', 'adv', ['at home'])],
      Tanár: [word('tanár', 'noun', ['teacher'])],
      lett: [word('lesz', 'verb', twins.leszek[1].glosses, ['3sg', 'indefinite', 'past'])]
    };
    // Holnap otthon leszek. (I will be at home tomorrow.)
    const future = await run([
      { t: 'Holnap', lemma: 'holnap', g: 'tomorrow' },
      { t: 'otthon', lemma: 'otthon', g: 'at home' },
      { t: 'leszek', lemma: 'lesz', g: 'I will be' }
    ], dictionary, { level: 'A2' });
    expect(future.errors).toEqual([{ at: 's1 "leszek"', message: expect.stringContaining('uses future (B1') }]);
    // Tanár lett. (He became a teacher.)
    const past = await run([
      { t: 'Tanár', lemma: 'tanár', g: 'teacher' },
      { t: 'lett', lemma: 'lesz', g: 'became' }
    ], dictionary, { level: 'A2' });
    expect(past.errors).toEqual([]);
  });

  it('refuses an unsuitable word unless it is declared, and then warns', async () => {
    const [bad] = lists.excluded;
    const token = { t: bad, g: 'x', lemma: bad };
    const dict = { [bad]: [word(bad, 'noun', ['x'])] };
    expect((await run([token], dict)).text).toMatch(/list of unsuitable words/);
    const declared = await run([token], dict, { newWords: [bad] });
    expect(declared.text).toBe('');
    expect(declared.warnings.map((w) => w.message).join()).toMatch(/unsuitable/);
  });

  describe('a word the dictionary does not confirm', () => {
    const token = { t: 'házacska', g: 'little house', lemma: 'ház' };
    it.each<[string, Record<string, Candidate[]>, boolean, RegExp]>([
      ['is not there', {}, false, /not in the dictionary, which does not mean that it is wrong or too hard/],
      ['is there only with other accents', { házacska: haz.ház }, true, /only with other accents/],
      ['is a form of another word', { házacska: [word('házacs', 'noun', ['x'])] }, false, /as a form of házacs \(noun\), not of "ház"/],
      ['is an uncertain form', { házacska: [word('ház', 'noun', ['house'], [], { uncertain: true })] }, false, /not sure/]
    ])('%s: an error that says so', async (_, dict, accentInsensitive, message) => {
      const report = await run([token], dict, { accentInsensitive });
      expect(report.text).toMatch(message);
      expect(report.offList[0].level).toBe('not confirmed');
    });

    const service = { házacska: { lemma: 'ház', pos: 'NOUN', feats: { Case: 'Nom', Number: 'Sing' } } };
    it('is accepted on the word of the author if the language service finds the same word, and is listed', async () => {
      const report = await run([{ ...token, checked: 'ház + -acska' }], {}, { heard: service });
      expect(report).toMatchObject({ errors: [], known: 1, byAuthor: [{ message: 'ház + -acska' }] });
    });
    it('stays off the list if the service finds another word', async () => {
      const report = await run([{ ...token, checked: 'x' }], {}, { heard: { házacska: { ...service.házacska, lemma: 'házacs' } } });
      expect(report.known).toBe(0);
    });
  });

  describe('grammar', () => {
    const present = ['3sg', 'definite', 'present'];
    const olvassa = { olvassa: [word('olvas', 'verb', ['to read'], present), word('olvas', 'verb', ['to read'], [...present, 'subjunctive'])] };
    const READ = { t: 'olvassa', g: 'reads', lemma: 'olvas' };
    const heard = { olvassa: { lemma: 'olvas', pos: 'VERB', feats: { Definite: 'Def', Mood: 'Ind', Number: 'Sing', Person: '3', Tense: 'Pres', VerbForm: 'Fin' } } };

    it('never lets the service decide between plain present and command form', async () => {
      const report = await run([READ], olvassa, { level: 'A2', heard });
      expect(report.text).toMatch(/spelled the same here.*Add tags: \[3sg, definite, present\] or/);
    });
    it('believes the tags the author adds, and lists them', async () => {
      const plain = await run([{ ...READ, tags: present as StoryToken['tags'] }], olvassa, { level: 'A2', heard });
      expect(plain).toMatchObject({ text: '', byAuthor: [{ message: expect.stringMatching(/the author reads it as 3sg/) }] });
      const command = await run([{ ...READ, tags: [...present, 'subjunctive'] as StoryToken['tags'] }], olvassa, { level: 'A2', heard });
      expect(command.text).toMatch(/uses subjunctive \(B1/);
    });
    it('refuses tags the dictionary does not have for the form', async () => {
      expect((await run([{ ...READ, tags: ['past'] }], olvassa, { level: 'A2' })).text).toMatch(/no such reading/);
    });
    const olvasna = { olvasna: [word('olvas', 'verb', ['to read'], ['3sg', 'conditional', 'indefinite', 'present'])] };
    it.each<[string, Partial<StoryToken>, RegExp]>([
      ['other tags', { lemma: 'olvas', tags: [] }, /no such reading. It has 3sg \+ conditional/],
      ['another lemma', { lemma: 'alma', tags: [] }, /form of olvas \(verb\), not of "alma"\. Correct the lemma\./],
      ['a sound word', { sound: true }, /marked as a sound word, but/]
    ])('does not let "checked" speak against the dictionary: %s', async (_, token, message) => {
      const report = await run([{ t: 'olvasna', g: 'would read', checked: 'Looked it up', ...token }], olvasna);
      expect(report.text).toMatch(message);
    });
    it('reads the endings of a checked name in the dictionary', async () => {
      const dict = { Kastélyból: [word('kastély', 'noun', ['castle'], ['elative', 'sg'])] };
      expect((await run([{ t: 'Kastélyból', g: 'Castle', name: true, checked: 'a pub' }], dict)).text).toMatch(/uses elative/);
    });

    it('needs no answer at a level where both are taught', async () => {
      expect((await run([READ], olvassa, { level: 'B1', heard })).errors).toEqual([]);
    });

    const volt = { volt: [word('van', 'verb', ['to be'], ['3sg', 'indefinite', 'past']), word('van', 'verb', ['to be'], ['past-participle'])] };
    const WAS = { t: 'volt', g: 'was', lemma: 'van' };
    it('lists a form that the service chose, and asks when it has no answer', async () => {
      const chosen = await run([WAS], volt, { level: 'A2', heard: { volt: { lemma: 'van', pos: 'VERB', feats: { Definite: 'Ind', Mood: 'Ind', Number: 'Sing', Person: '3', Tense: 'Past', VerbForm: 'Fin' } } } });
      expect(chosen).toMatchObject({ errors: [], byModel: [{ message: '3sg + indefinite + past, not past-participle' }] });
      expect((await run([WAS], volt, { level: 'A2' })).text).toMatch(/one spelling, two forms/);
    });

    const hazban = { házban: [word('ház', 'noun', ['house'], ['sg', 'elative'])] };
    const FROM = { t: 'házban', g: 'house', lemma: 'ház' };
    it('allows a form above the level only when the story declares it, with a warning', async () => {
      expect((await run([FROM], hazban)).text).toMatch(/uses elative \(B1, b1-other-cases\)/);
      const declared = await run([FROM], hazban, { newGrammar: ['elative'] });
      expect(declared.text).toBe('');
      expect(declared.warnings.map((w) => w.message).join()).toMatch(/declares grammar above its level: elative/);
    });

    it('treats a possessive ending with a case ending as grammar of its own', async () => {
      const dict = { házamat: [word('ház', 'noun', ['house'], ['sg', 'poss-1sg', 'accusative'])] };
      const token = { t: 'házamat', g: 'my house', lemma: 'ház' };
      expect((await run([token], dict, { level: 'A2' })).text).toMatch(/uses possessive-with-case \(B1/);
      expect((await run([token], dict, { level: 'B1' })).text).toBe('');
    });

    it('accepts a composed form without asking, and lists it as not proved', async () => {
      const dict = { könyvemet: [word('könyv', 'noun', ['book'], ['sg', 'poss-1sg', 'accusative'], { composed: true })] };
      const token = { t: 'könyvemet', g: 'my book', lemma: 'könyv' };
      expect((await run([token], dict, { level: 'A2' })).text).toMatch(/uses possessive-with-case \(B1/);
      expect(await run([token], dict, { level: 'B1' })).toMatchObject({ text: '', known: 1, byModel: [{ message: expect.stringMatching(/worked out/) }] });
    });

    it('sees the dative that the lemma neki hides, and the ending of mehet', async () => {
      const nekem = { nekem: [word('neki', 'pron', ['to me'], ['1sg'], { formOf: [] }), word('én', 'pron', ['I'], ['dative', 'sg'])] };
      expect((await run([{ t: 'nekem', g: 'to me', lemma: 'neki' }], nekem)).text).toMatch(/uses dative/);
      const mehet = { mehet: [word('mehet', 'verb', ['potential form of megy'], ['3sg', 'indefinite', 'potential', 'present']), word('megy', 'verb', ['to go'], ['3sg', 'indefinite', 'potential', 'present'])] };
      expect((await run([{ t: 'mehet', g: 'may go', lemma: 'mehet' }], mehet)).text).toMatch(/uses potential/);
    });

    it('takes "my" at A1 only in the family words the course gives as vocabulary', async () => {
      const mine = (form: string, lemma: string) => run([{ t: form, g: 'my', lemma }], { [form]: [word(lemma, 'noun', ['x'], ['sg', 'poss-1sg'])] });
      expect((await mine('testvérem', 'testvér')).text).toBe('');
      expect((await mine('házam', 'ház')).text).toMatch(/uses poss-1sg \(A2, a2-possession\)/);
    });

    it('takes látható (can be seen) at B2, but no other participle at any level', async () => {
      const see = (tags: string[], level: Story['level']) => run([{ t: 'látható', g: 'can be seen', lemma: 'lát' }], { látható: [word('lát', 'verb', ['to see'], tags)] }, { level });
      expect((await see(['potential', 'present-participle'], 'B1')).text).toMatch(/uses potential-participle \(B2/);
      expect((await see(['potential', 'present-participle'], 'B2')).text).toBe('');
      expect((await see(['present-participle'], 'B2')).text).toMatch(/not taught in the course/);
    });

    it('lets a lesson phrase through as fixed wording, but not its form elsewhere', async () => {
      const dict = { busszal: [word('busz', 'noun', ['bus'], ['sg', 'instrumental'])], kézzel: [word('kéz', 'noun', ['hand'], ['sg', 'instrumental'])] };
      expect((await run([{ t: 'busszal', g: 'by bus', lemma: 'busz' }], dict, { level: 'A2' })).text).toBe('');
      expect((await run([{ t: 'kézzel', g: 'by hand', lemma: 'kéz' }], dict, { level: 'A2' })).text).toMatch(/uses instrumental/);
    });
  });
});
