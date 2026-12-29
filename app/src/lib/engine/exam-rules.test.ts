import { describe, expect, it } from 'vitest';
// plain-JS module shared with the scripts
// @ts-ignore
import { examSchema, examItemPayloads } from '../../../scripts/content-schema.mjs';
import {
  applyMarks,
  cleanAnswer,
  cleanText,
  judge,
  MAX_TEXT,
  publicSection,
  scoreItem,
  scorePaper,
  type Item,
  type Paper,
  type PassRule,
  type Scores,
  type SectionScore,
  type TaskMark,
  type WritingTask
} from './exam-rules';

// The rules as a paper declares them (docs/exams/, docs/content-authoring.md).
const cultural: PassRule[] = [{ id: 'pass', label: '', minPoints: 16 }];
const ecl: PassRule[] = [
  { id: 'hungary-state', label: '', minEach: 0.4, minAverage: 0.6 },
  { id: 'international', label: '', minEach: 0.6 }
];

const section = (id: string, got: number, max = 25, available = true): SectionScore => ({ id, title: id, got, max, available });
const passed = (rules: PassRule[], sections: SectionScore[]) => judge(rules, sections).map((v) => v.passed);
const modules = (...got: number[]) => got.map((g, i) => section(`m${i}`, g));

describe('cultural pass rule', () => {
  it('needs 16 of 30 points', () => {
    expect(passed(cultural, [section('q', 16, 30)])).toEqual([true]);
    expect(passed(cultural, [section('q', 15, 30)])).toEqual([false]);
  });
});

describe('ECL pass rules', () => {
  it('passes both at exactly 60% in every module', () => {
    expect(passed(ecl, modules(15, 15, 15, 15))).toEqual([true, true]);
  });
  it('fails the international rule just under 60% in one module', () => {
    expect(passed(ecl, modules(13.75, 25, 25, 25))).toEqual([true, false]);
  });
  it('allows 40% in a module for the state certificate when the average is 60%', () => {
    expect(passed(ecl, modules(10, 20, 15, 15))).toEqual([true, false]);
    expect(passed(ecl, modules(8.75, 25, 25, 25))).toEqual([false, false]); // under 40%
    expect(passed(ecl, modules(10, 15, 15, 15))).toEqual([false, false]); // average under 60%
  });
  it('leaves out what cannot be sat, and says so', () => {
    const [verdict] = judge(ecl, [section('reading', 15), section('writing', 0, 25, false)]);
    expect(verdict).toMatchObject({ passed: true, leftOut: ['writing'] });
    expect(judge([{ id: 'oral', label: '', sections: ['speaking'], minEach: 0.6 }], [section('speaking', 0, 25, false)])).toEqual([]);
  });
});

const item = (type: Item['type'], payload: Item['payload'], points = 1): Item => ({ id: 'i', type, points, explanation: 'why', payload });
const match = item('match', { prompt: 'p', left: ['a', 'b', 'c'], right: ['1', '2', '3', '4'], pairs: [[0, 2], [1, 0], [2, 1]] }, 3);

describe('scoring', () => {
  it('shares a match item between its pairs', () => {
    expect(scoreItem(match, [2, 0, 1])).toMatchObject({ got: 3, result: 'correct', right: 'a → 3; b → 1; c → 2' });
    expect(scoreItem(match, [2, 3, null])).toMatchObject({ got: 1, result: 'wrong', given: 'a → 3; b → 4; c → —' });
    expect(scoreItem(match, undefined)).toMatchObject({ got: 0, given: '' });
  });
  it('accepts the listed alternatives, and no point for missing accents', () => {
    const blank = item('fill_blank', { prompt: '___', answer: 'sört', accept: ['vizet'] });
    expect(scoreItem(blank, 'Sört.').got).toBe(1);
    expect(scoreItem(blank, 'vizet')).toMatchObject({ got: 1, given: 'vizet', right: 'sört' });
    expect(scoreItem(blank, 'sort')).toMatchObject({ got: 0, result: 'accent' });
    expect(scoreItem(blank, 'bort')).toMatchObject({ got: 0, result: 'wrong', right: 'sört' });
  });
  it('refuses what is not an answer to the item', () => {
    expect(cleanAnswer(match, [2, 0])).toBeNull();
    expect(cleanAnswer(match, [2, 0, 4])).toBeNull();
    expect(cleanAnswer(match, [null, null, null])).toBeUndefined();
    expect(cleanAnswer(item('mcq', { prompt: 'p', options: ['x', 'y'], correctIndex: 0 }), 2)).toBeNull();
    expect(cleanAnswer(item('dropdown', { prompt: '___', options: ['x'], correct: 'x' }), 'z')).toBeNull();
    expect(cleanAnswer(item('fill_blank', { prompt: '___', answer: 'x' }), 'a\0b')).toBe('ab');
  });
  it('sends no answer, explanation or recording text while the exam is being sat', () => {
    const shown = publicSection({
      id: 's',
      kind: 'listening',
      title: 'S',
      minutes: 1,
      points: 3,
      payload: { parts: [{ audioText: 'SECRET', audioUrl: '/audio/f/x.mp3', items: [match] }] }
    });
    expect(JSON.stringify(shown)).not.toMatch(/SECRET|audio\/|pairs|why/);
    expect(shown.parts[0].plays).toBe(2);
  });
});

describe('content validation', () => {
  const ok = { prompt: 'p', left: ['a', 'b'], right: ['1', '2', '3'], pairs: [[0, 1], [1, 0]] };
  it('checks the pairs of a match item', () => {
    expect(examItemPayloads.match.safeParse(ok).success).toBe(true);
    for (const pairs of [[[0, 1]], [[0, 1], [0, 0]], [[0, 1], [1, 1]], [[0, 3], [1, 0]]]) {
      expect(examItemPayloads.match.safeParse({ ...ok, pairs }).success).toBe(false);
    }
  });
  it('refuses reserved ids, blank answer keys, missing gaps and repeated options', () => {
    expect(examItemPayloads.fill_blank.safeParse({ prompt: '___', answer: ' . ' }).success).toBe(false);
    expect(examItemPayloads.fill_blank.safeParse({ prompt: 'no gap', answer: 'x' }).success).toBe(false);
    expect(examItemPayloads.mcq.safeParse({ prompt: 'p', options: ['a', 'a'], correctIndex: 0 }).success).toBe(false);
    const item = { id: 'constructor', type: 'fill_blank', points: 1, explanation: 'e', payload: { prompt: '___', answer: 'x' } };
    const paper = { id: 'x', exam: 'cultural', title: 'X', version: 1, passRule: [{ id: 'r', label: 'R', minPoints: 1 }] };
    const sections = [{ id: 's', kind: 'quiz', title: 'S', minutes: 1, points: 1, parts: [{ items: [item] }] }];
    expect(examSchema.safeParse({ ...paper, sections }).success).toBe(false);
  });
  it('reads a decomposed accent as the same letter', () => {
    const blank: Item = { id: 'i', type: 'fill_blank', points: 1, explanation: 'e', payload: { prompt: '___', answer: 'sört' } };
    expect(scoreItem(blank, 'sört'.normalize('NFD')).result).toBe('correct');
  });
  it('takes a dialogue only when every line starts with a dash', () => {
    const sections = (audioText: string) => [
      { id: 's', kind: 'listening', title: 'S', minutes: 1, points: 3, parts: [{ text: 'T', dialogue: true, audioText, items: [{ id: 'i', type: 'match', points: 3, explanation: 'e', payload: ok }] }] }
    ];
    const paper = { id: 'x', exam: 'cultural', title: 'X', version: 1, passRule: [{ id: 'r', label: 'R', minEach: 0.6 }] };
    for (const [text, right] of [['– Szia!\n– Szia!\n', true], ['– Szia!\nSzia!', false], ['– Szia!', false], ['– Szia!\n\n– Szia!', false]] as const) {
      expect(examSchema.safeParse({ ...paper, sections: sections(text) }).success).toBe(right);
    }
  });
  it('checks that section points add up and that rules name real sections', () => {
    const paper = {
      id: 'x',
      exam: 'ecl',
      level: 'A2',
      title: 'X',
      version: 1,
      passRule: [{ id: 'r', label: 'R', minEach: 0.6 }],
      sections: [{ id: 's', kind: 'quiz', title: 'S', minutes: 1, points: 3, parts: [{ items: [{ id: 'i', type: 'match', points: 3, explanation: 'e', payload: ok }] }] }]
    };
    expect(examSchema.safeParse(paper).success).toBe(true);
    expect(examSchema.safeParse({ ...paper, sections: [{ ...paper.sections[0], points: 4 }] }).success).toBe(false);
    expect(examSchema.safeParse({ ...paper, passRule: [{ id: 'r', label: 'R', sections: ['nope'], minEach: 0.6 }] }).success).toBe(false);
  });
});

describe('speaking', () => {
  const speaking = { id: 'talk', kind: 'speaking' as const, title: 'Speaking', minutes: 15, points: 25, payload: { stages: [] } };
  const paper = { id: 'p', exam: 'ecl' as const, level: 'A2', title: 'P', status: 'reviewed', passRules: ecl, sections: [speaking] };
  const score = (n: number) => ({ score: n, why: '' });
  const marks = { formalAccuracy: score(4), vocabulary: score(3), style: score(3), communicativeEffectiveness: score(5) };

  it('scales the four criteria judged from text to the section points', () => {
    const scores = scorePaper(paper, {}, { talk: { stage: 2, lines: [], marks } });
    expect(scores.sections).toEqual([{ id: 'talk', title: 'Speaking', got: 18.75, max: 25, available: true }]);
    expect(scores.verdicts.map((v) => v.passed)).toEqual([true, true]);
  });

  it('leaves a section without marks out of the verdict', () => {
    const scores = scorePaper(paper, {});
    expect(scores.sections).toEqual([{ id: 'talk', title: 'Speaking', got: 0, max: 25, available: false, notScored: true }]);
    expect(scores.verdicts).toEqual([]);
  });

  it('gives the page no sample answers or picture prompts while it is sat', () => {
    const picture = { file: 'exams/a.webp', alt: 'A.', prompt: 'secret', seed: 1 };
    const stage = { kind: 'picture' as const, minutes: 1, prompts: ['Mit lát?'], images: [picture], samples: ['SAMPLE'] };
    const shown = JSON.stringify(publicSection({ ...speaking, payload: { stages: [stage] } }));
    expect(shown).toContain('exams/a.webp');
    expect(shown).not.toMatch(/SAMPLE|secret/);
  });
});

describe('writing', () => {
  const task = (id: string): WritingTask => ({
    id, task: 'e-mail', prompt: { en: 'en', hu: 'hu' }, points: [{ en: 'p', hu: 'p' }], words: [40, 60], model: 'THE MODEL'
  });
  const paper: Paper = {
    id: 'x', exam: 'ecl', level: 'A2', title: 'X', status: 'draft', passRules: ecl,
    sections: [
      { id: 'q', kind: 'quiz', title: 'Q', minutes: 1, points: 25, payload: { parts: [{ items: [item('mcq', { prompt: 'p', options: ['a', 'b'], correctIndex: 0 }, 25)] }] } },
      { id: 'w', kind: 'writing', title: 'Writing', minutes: 35, points: 25, payload: { tasks: [task('one'), task('two')] } }
    ]
  };
  const mark = (score: number) =>
    ({ corrections: [], praise: '', scores: Object.fromEntries(['formalAccuracy', 'writtenAccuracy', 'vocabulary', 'style', 'communicativeEffectiveness'].map((c) => [c, { score, why: '' }])) }) as unknown as TaskMark;

  it('keeps a text whole up to the limit, without what a database refuses', () => {
    expect(cleanText('Szia!\r\nÜdv\0\ud800')).toBe('Szia!\nÜdv');
    expect(cleanText('a'.repeat(MAX_TEXT + 1))).toHaveLength(MAX_TEXT);
    expect(cleanText('a'.repeat(MAX_TEXT - 1) + '😀')).toHaveLength(MAX_TEXT - 1); // no half letter
    expect(cleanText('')).toBeUndefined();
    expect(cleanText(null)).toBeUndefined();
    expect(cleanText(7)).toBeNull();
  });
  it('is sat but not scored until it is marked, and left out of the verdict', () => {
    const scores = scorePaper(paper, { i: 0 });
    expect(scores.sections[1]).toMatchObject({ available: false, notScored: true, got: 0 });
    expect(scores.verdicts[1]).toMatchObject({ passed: true, leftOut: ['Writing'] });
  });
  it('counts once every task is marked: the five criteria of each, as a share of the section', () => {
    const scores: Scores = scorePaper(paper, { i: 0 });
    scores.writing = { one: mark(5) };
    applyMarks(paper, scores);
    expect(scores.sections[1].available).toBe(false);
    scores.writing.two = mark(1);
    applyMarks(paper, scores);
    // (25 + 5) of 50 raw points, of 25
    expect(scores.sections[1]).toMatchObject({ available: true, got: 15, max: 25 });
    expect(scores.sections[1].notScored).toBeUndefined();
    expect(scores.verdicts.map((v) => [v.passed, v.leftOut])).toEqual([[true, []], [true, []]]);
  });
  it('shows no model answer while the section is sat', () => {
    expect(JSON.stringify(publicSection(paper.sections[1]))).not.toContain('THE MODEL');
    expect(publicSection(paper.sections[1]).tasks).toHaveLength(2);
  });
});
