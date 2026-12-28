/**
 * Mock exams: what a paper is, how an answer is scored and whether the paper is passed.
 * Pure. The official rules are in docs/exams/; a paper declares its own as data (`passRule`).
 */
import { CRITERIA, UNWRITABLE, type Correction, type WritingScores } from '../writing';
import { classifyAnswer, type AnswerClass } from './validate';

export type ItemType = 'mcq' | 'dropdown' | 'fill_blank' | 'match';
export type Item = {
  id: string;
  type: ItemType;
  points: number;
  explanation: string;
  payload: {
    prompt: string;
    options?: string[];
    correctIndex?: number; // mcq
    correct?: string; // dropdown
    answer?: string; // fill_blank
    accept?: string[];
    left?: string[]; // match
    right?: string[];
    pairs?: [number, number][];
    translation?: string;
  };
};
export type Part = { text?: string; audioText?: string; audioUrl?: string; plays?: number; items: Item[] };
export type SectionKind = 'quiz' | 'reading' | 'listening' | 'writing' | 'speaking';
export type StageKind = 'introduction' | 'conversation' | 'picture';
export type Picture = { file: string; alt: string };
export type Stage = { kind: StageKind; minutes: number; prompts: string[]; images?: Picture[]; samples: string[] };
/** A writing task. `model` is shown only in the results. */
export type WritingTask = {
  id: string; // the learner's text is stored under it, beside the answers of items
  task: string; // the kind of text, such as "e-mail"
  prompt: { en: string; hu: string };
  points: { en: string; hu: string }[];
  words: [number, number];
  model: string;
};
export type SectionPayload = { parts?: Part[]; tasks?: WritingTask[]; stages?: Stage[] };
export type Section = { id: string; kind: SectionKind; title: string; minutes: number; points: number; payload: SectionPayload };

export type PassRule = {
  id: string;
  label: string;
  sections?: string[];
  minPoints?: number;
  minEach?: number;
  minAverage?: number;
};
export type Paper = {
  id: string;
  exam: 'cultural' | 'ecl';
  level: string | null;
  title: string;
  status: string;
  passRules: PassRule[];
  sections: Section[];
};

/** mcq: the option's index. match: the chosen right-hand index for each left item. Else: the text. */
export type Answer = number | string | (number | null)[];
export type Answers = Record<string, Answer>;

export type AttemptState = {
  paper: Paper; // as it was when the attempt started
  aiNotice?: boolean; // the writing section was started from a page that said the text goes to an AI
  sections: Record<string, { startedAt: string; finishedAt?: string }>;
  plays: Record<string, number>; // "<sectionId>:<part>"
  revisions?: Record<string, number>; // by item id: which edit the stored answer is, so a late one cannot undo it
  speaking?: Record<string, Talk>; // by section id
};

export type TalkLine = {
  stage: number;
  role: 'examiner' | 'partner' | 'learner';
  text: string;
  /** A learner line sent exactly as speech recognition heard it: never evidence of a mistake. */
  spoken?: true;
};
/**
 * The criteria of the ECL speaking exam that can be judged from a transcript (docs/exams/ecl.md,
 * "Marking criteria for speaking"). The fifth, oral accuracy, cannot: it is not assessed.
 */
export const SPEAKING_CRITERIA = [
  { id: 'formalAccuracy', name: 'Formal accuracy', hu: 'Nyelvhelyesség', ask: 'Were your word forms and sentences right?' },
  { id: 'vocabulary', name: 'Vocabulary', hu: 'Szókincs', ask: 'Did you have the words for the topic, and use them correctly?' },
  { id: 'style', name: 'Style', hu: 'Stílus', ask: 'Did you keep the conversation going, link your ideas and stay polite?' },
  { id: 'communicativeEffectiveness', name: 'Communicative effectiveness', hu: 'Kommunikatív hatékonyság', ask: 'Did you get your message across and answer what was asked?' }
] as const;
export const ORAL_ACCURACY = { name: 'Oral accuracy (pronunciation and fluency)', hu: 'Szóbeliség', ask: 'Listen to yourself: clear sounds, stress on the first syllable, few long pauses?' };
export type Marks = Record<(typeof SPEAKING_CRITERIA)[number]['id'], { score: number; why: string }>;
/** One speaking section as it was held. `stageStartedAt` is unset in the first stage: the section's start counts. */
export type Talk = { stage: number; stageStartedAt?: string; lines: TalkLine[]; marks?: Marks };

/** The section's points, scaled to the criteria that were assessed. */
export const speakingPoints = (max: number, marks: Marks) =>
  (max * SPEAKING_CRITERIA.reduce((n, c) => n + marks[c.id].score, 0)) / (SPEAKING_CRITERIA.length * 5);

export type ItemScore = { got: number; result: AnswerClass; given: string; right: string };
/** `available` false leaves a section out of the pass rules; `notScored` says it was sat all the same. */
export type SectionScore = { id: string; title: string; got: number; max: number; available: boolean; notScored?: boolean };
export type TaskMark = { corrections: Correction[]; praise: string; scores: WritingScores };
export type Verdict = { id: string; label: string; passed: boolean; leftOut: string[] };
export type Scores = {
  sections: SectionScore[];
  verdicts: Verdict[];
  items: Record<string, ItemScore>;
  writing?: Record<string, TaskMark>; // by task id
  marking?: { by: string; at: number }; // the request that is marking, and when it last got somewhere
  markingFailed?: 'limit' | 'failed';
};


export const itemsOf = (s: Section) => (s.payload.parts ?? []).flatMap((p) => p.items);
export const tasksOf = (s: Section) => s.payload.tasks ?? [];
/** The ids a section's answers are stored under. */
export const answerIds = (s: Section) => [...itemsOf(s), ...tasksOf(s)].map((x) => x.id);

/** Characters of one writing task's text: the longest task asks for 150 words (docs/exams/ecl.md). */
export const MAX_TEXT = 3000;

/** A writing task's text as it may be stored: null if it is not text, undefined if there is none. */
export function cleanText(value: unknown): string | null | undefined {
  if (value === null || value === '') return undefined;
  if (typeof value !== 'string') return null;
  const all = new RegExp(UNWRITABLE, 'gu');
  // Cut first: the cut can leave half of a two-part letter, which is then dropped.
  return value.replace(all, '').slice(0, MAX_TEXT).replace(all, '') || undefined;
}

export const MAX_ANSWER = 200;

/** How long after zero a save still counts. The section is finalised only once this has passed. */
export const GRACE_MS = 3000;

/** The answer as it may be stored, or null if it is not an answer to this item. Undefined: unanswered. */
export function cleanAnswer(item: Item, value: unknown): Answer | null | undefined {
  const p = item.payload;
  const index = (v: unknown, n: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;
  if (value === null || value === '') return undefined;
  if (item.type === 'mcq') return index(value, p.options!.length) ? (value as number) : null;
  if (item.type === 'match') {
    if (!Array.isArray(value) || value.length !== p.left!.length) return null;
    if (!value.every((v) => v === null || index(v, p.right!.length))) return null;
    return value.every((v) => v === null) ? undefined : (value as (number | null)[]);
  }
  if (typeof value !== 'string') return null;
  if (item.type === 'dropdown') return p.options!.includes(value) ? value : null;
  return value.replaceAll('\0', '').slice(0, MAX_ANSWER) || undefined;
}

/**
 * Points are only given for a right answer: missing accents score nothing (the review says so).
 * A match item shares its points equally between its pairs.
 */
export function scoreItem(item: Item, value: Answer | undefined): ItemScore {
  const p = item.payload;
  const single = (result: AnswerClass, given: string, right: string) => ({
    got: result === 'correct' ? item.points : 0,
    result,
    given,
    right
  });
  if (item.type === 'mcq') {
    return single(value === p.correctIndex ? 'correct' : 'wrong', p.options![value as number] ?? '', p.options![p.correctIndex!]);
  }
  if (item.type === 'dropdown') {
    return single(value === p.correct ? 'correct' : 'wrong', (value as string) ?? '', p.correct!);
  }
  if (item.type === 'fill_blank') {
    const given = (value as string) ?? '';
    const classes = [p.answer!, ...(p.accept ?? [])].map((a) => classifyAnswer(given, a));
    const result = classes.includes('correct') ? 'correct' : classes.includes('accent') ? 'accent' : 'wrong';
    return single(result, given, [p.answer!, ...(p.accept ?? [])].join(' / '));
  }
  const chosen = (value as (number | null)[] | undefined) ?? [];
  const rightOf = new Map(p.pairs);
  const hits = p.left!.filter((_, l) => chosen[l] === rightOf.get(l)).length;
  const list = (pick: (l: number) => number | null | undefined) =>
    p.left!.map((left, l) => `${left} → ${p.right![pick(l) ?? -1] ?? '—'}`).join('; ');
  return {
    got: (item.points * hits) / p.left!.length,
    result: hits === p.left!.length ? 'correct' : 'wrong',
    given: value === undefined ? '' : list((l) => chosen[l]),
    right: list((l) => rightOf.get(l))
  };
}

// Thirds of a point from a match item must not miss a threshold by rounding.
const atLeast = (value: number, min: number) => value >= min - 1e-9;

/** One verdict per rule, over the sections that could be sat. A rule with none of those is left out. */
export function judge(rules: PassRule[], sections: SectionScore[]): Verdict[] {
  return rules.flatMap((rule) => {
    const scope = sections.filter((s) => !rule.sections || rule.sections.includes(s.id));
    const sat = scope.filter((s) => s.available);
    if (!sat.length) return [];
    const points = sat.reduce((n, s) => n + s.got, 0);
    const shares = sat.map((s) => s.got / s.max);
    const passed =
      (rule.minPoints === undefined || atLeast(points, rule.minPoints)) &&
      (rule.minEach === undefined || shares.every((s) => atLeast(s, rule.minEach!))) &&
      (rule.minAverage === undefined || atLeast(shares.reduce((a, b) => a + b, 0) / shares.length, rule.minAverage));
    return [{ id: rule.id, label: rule.label, passed, leftOut: scope.filter((s) => !s.available).map((s) => s.title) }];
  });
}

export function scorePaper(paper: Paper, answers: Answers, speaking: Record<string, Talk> = {}): Scores {
  const items: Record<string, ItemScore> = {};
  const sections = paper.sections.map((s): SectionScore => {
    const head = { id: s.id, title: s.title, max: s.points };
    if (s.kind === 'speaking') {
      const marks = speaking[s.id]?.marks;
      return marks ? { ...head, got: speakingPoints(s.points, marks), available: true } : { ...head, got: 0, available: false, notScored: true };
    }
    let got = 0;
    for (const item of itemsOf(s)) {
      items[item.id] = scoreItem(item, answers[item.id]);
      got += items[item.id].got;
    }
    // A written text has no score until something has marked it.
    const notScored = s.kind === 'writing';
    return { ...head, got, available: !notScored, ...(notScored && { notScored }) };
  });
  return { sections, items, verdicts: judge(paper.passRules, sections) };
}

/**
 * Scores each writing section whose tasks are all marked: every task counts the same, five criteria of
 * 0 to 5 each (docs/exams/ecl.md, "Scoring"), and the share of those points is the section's.
 */
export function applyMarks(paper: Paper, scores: Scores) {
  for (const section of paper.sections.filter((s) => s.kind === 'writing')) {
    const marks = tasksOf(section).map((t) => scores.writing?.[t.id]);
    if (!marks.length || !marks.every((m) => m !== undefined)) continue;
    const raw = marks.reduce((n, m) => n + CRITERIA.reduce((sum, c) => sum + m.scores[c.id].score, 0), 0);
    const i = scores.sections.findIndex((s) => s.id === section.id);
    const { notScored: _, ...rest } = scores.sections[i];
    scores.sections[i] = { ...rest, got: (raw / (marks.length * CRITERIA.length * 5)) * section.points, available: true };
  }
  scores.verdicts = judge(paper.passRules, scores.sections);
}

/** A section as the learner may see it while sitting it: no answers, no explanations, no recording's text. */
export function publicSection(s: Section) {
  return {
    id: s.id,
    kind: s.kind,
    title: s.title,
    points: s.points,
    tasks: tasksOf(s).map(({ id, task, prompt, points, words }) => ({ id, task, prompt, points, words })),
    // Without the sample answers, and without what a picture was drawn from.
    stages: (s.payload.stages ?? []).map(({ kind, minutes, prompts, images }) => ({
      kind,
      minutes,
      prompts,
      images: images?.map(({ file, alt }) => ({ file, alt }))
    })),
    parts: (s.payload.parts ?? []).map((part) => ({
      text: part.text,
      plays: part.audioUrl ? (part.plays ?? 2) : undefined,
      items: part.items.map(({ id, type, points, payload: { prompt, options, left, right } }) => ({
        id,
        type,
        points,
        payload: { prompt, options, left, right }
      }))
    }))
  };
}
export type PublicTask = ReturnType<typeof publicSection>['tasks'][number];
export type PublicItem = ReturnType<typeof publicSection>['parts'][number]['items'][number];

/** For the pages before the exam: the sections without their content. */
export const outline = (paper: Paper) =>
  paper.sections.map((s) => ({ id: s.id, title: s.title, kind: s.kind, minutes: s.minutes, points: s.points }));

export const points = (n: number) => String(Math.round(n * 100) / 100);
export const minutesLabel = (m: number) => (m >= 1 ? `${Math.round(m)} min` : `${Math.round(m * 60)} s`);
