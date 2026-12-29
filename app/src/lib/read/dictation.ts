import { numberValue } from '#lib/engine/numbers-hu.ts';
import { classifyAnswer, type AnswerClass } from '#lib/engine/validate.ts';

export type Marked = {
  /** The sentence's own words, each as the learner did with it. */
  words: { word: string; result: AnswerClass }[];
  /** Words the learner typed that the sentence does not have. */
  extra: string[];
  result: AnswerClass;
};

/** What may stand between words, spaced or not. A comma or point inside a number (`3,5`) is part of it. */
const BETWEEN = /(?:(?<!\d)[,;:.!?…]|[,;:.!?…](?!\d)|[\s"'„”“‘’«»()–—])+/;
/** The words of a text, without punctuation; a hyphen inside a word stays, one used as a dash does not. */
const wordsOf = (s: string) =>
  s
    .split(BETWEEN)
    .map((w) => w.replace(/^-+|-+$/g, ''))
    .filter((w) => /[\p{L}\p{N}]/u.test(w));

/** A number typed in digits counts as the word the sentence says. */
const mark = (typed: string, word: string): AnswerClass =>
  /^\d+$/.test(typed) && numberValue(word.toLowerCase()) === Number(typed) ? 'correct' : classifyAnswer(typed, word);

/** The longest answer that is stored: twice the longest story sentence (content-schema.mjs). */
export const MAX_ANSWER_CHARS = 500;
export const MAX_ANSWER_BYTES = 1000; // UTF-8; a Hungarian letter takes at most two
export const storableAnswer = (s: string) =>
  s.length <= MAX_ANSWER_CHARS && new TextEncoder().encode(s).length <= MAX_ANSWER_BYTES && !/[\0\p{Surrogate}]/u.test(s);

// A substitution costs less than a missed word plus an extra one, so that a wrong word is one mistake.
const COST: Record<AnswerClass, number> = { correct: 0, accent: 0.2, wrong: 1.5 };

/** Marks what was typed word by word. Words are lined up first, so that one left out does not spoil the rest. */
export function markDictation(typed: string, sentence: string): Marked {
  const want = wordsOf(sentence);
  const got = wordsOf(typed);
  const pair = want.map((w) => got.map((g) => mark(g, w)));
  // cost[i][j]: the cheapest way to line up the first i words of the sentence with the first j typed
  const cost = Array.from({ length: want.length + 1 }, (_, i) => Array.from({ length: got.length + 1 }, (_, j) => (i && j ? 0 : i + j)));
  const both = (i: number, j: number) => cost[i - 1][j - 1] + COST[pair[i - 1][j - 1]];
  for (let i = 1; i <= want.length; i++)
    for (let j = 1; j <= got.length; j++) cost[i][j] = Math.min(both(i, j), cost[i - 1][j] + 1, cost[i][j - 1] + 1);

  const words: Marked['words'] = want.map((word) => ({ word, result: 'wrong' }));
  const extra: string[] = [];
  for (let i = want.length, j = got.length; i || j; ) {
    if (i && j && cost[i][j] === both(i, j)) {
      words[i - 1].result = pair[i - 1][j - 1];
      i--;
      j--;
    } else if (i && cost[i][j] === cost[i - 1][j] + 1) i--;
    else extra.unshift(got[--j]);
  }
  const has = (r: AnswerClass) => words.some((w) => w.result === r);
  return { words, extra, result: extra.length || has('wrong') ? 'wrong' : has('accent') ? 'accent' : 'correct' };
}
