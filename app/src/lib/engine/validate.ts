/**
 * Accent-aware answer validation (spec §5). Pure and client-safe.
 *
 * 'correct' — matches after normalization (trim/lowercase/whitespace)
 * 'accent'  — right word, wrong/missing Hungarian diacritics
 * 'wrong'   — anything else
 */
import { stripDiacritics } from '../../../scripts/dict/plain.mjs';

export type AnswerClass = 'correct' | 'accent' | 'wrong';

export { stripDiacritics };

export function normalize(s: string): string {
  // Trailing sentence punctuation must never fail a learner ("Ők tanárok."
  // vs "Ők tanárok" — MoE review finding).
  return s
    .normalize('NFC') // some keyboards send a letter and its accent separately
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '');
}

/** Without punctuation, but `3,5` keeps its comma. */
const unpunctuated = (s: string) =>
  normalize(s.replace(/(?<!\d)[,;:.!?…]|[,;:.!?…](?!\d)|["„”“]/g, ' '))
    // Compare 03.00 and 3:00 alike, without matching part of a date or longer number.
    .replace(/(?<!\d[.,:])\b(0?\d|1\d|2[0-3])[.:]([0-5]\d)\b(?![.,:]\d)/g, (_, hour, minute) => `${Number(hour)}:${minute}`);

export function classifyAnswer(input: string, expected: string): AnswerClass {
  // A missed comma is not a wrong answer: the components show the model answer instead.
  const a = unpunctuated(input);
  const b = unpunctuated(expected);
  if (a === b) return 'correct';
  if (stripDiacritics(a) === stripDiacritics(b)) return 'accent';
  return 'wrong';
}

/** The best class that any of several right answers gives. */
export function classifyAny(input: string, expected: string[]): AnswerClass {
  const classes = expected.map((e) => classifyAnswer(input, e));
  return classes.includes('correct') ? 'correct' : classes.includes('accent') ? 'accent' : 'wrong';
}

/** Word-order check for sentence building: exact sequence after normalize. */
export function classifySequence(words: string[], expected: string): AnswerClass {
  return classifyAnswer(words.join(' '), expected);
}

/** Tile order for display: alphabetical (same on server and client), reversed if that would give the answer away. */
export function scrambledOrder(words: string[], answer: string): number[] {
  const order = words.map((_, i) => i).sort((a, b) => (words[a] < words[b] ? -1 : words[a] > words[b] ? 1 : a - b));
  return classifySequence(order.map((i) => words[i]), answer) === 'correct' ? order.reverse() : order;
}

// Encouraging, bilingual-garnish tone (PRODUCT.md): errors redirect, never blame.
export const FEEDBACK: Record<AnswerClass, { hu?: string; en: string }> = {
  correct: { hu: '✔️ Helyes!', en: /* i18n */ 'Correct!' },
  accent: { en: /* i18n */ '🔶 Right word: check the accents!' },
  wrong: { en: /* i18n */ '✖️ Not quite: try again.' }
};
