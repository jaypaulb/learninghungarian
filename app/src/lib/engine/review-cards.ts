/** What the review page asks with a due card (pure). */
import { normalize } from './validate';

/**
 * The sentence with the one word that is among `forms` left out. Null when none is there, or more
 * than one: a second one would give the answer away, and it is not known which was meant.
 */
export function cutGap(sentence: string, forms: string[]): { before: string; answer: string; after: string } | null {
  const lower = (s: string) => s.normalize('NFC').toLocaleLowerCase('hu');
  const wanted = new Set(forms.map(lower));
  const text = sentence.normalize('NFC');
  // A hyphenated word is one word: `e-mail` must not match `mail`.
  const found = [...text.matchAll(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu)].filter((m) => wanted.has(lower(m[0])));
  if (found.length !== 1) return null;
  const [{ 0: answer, index }] = found;
  return { before: text.slice(0, index), answer, after: text.slice(index + answer.length) };
}

/** The right meaning and three other ones, shuffled. Null when there are not three different others. */
export function meaningOptions(right: string, others: string[], random = Math.random): string[] | null {
  const seen = new Set([normalize(right)]);
  const wrong = shuffle(others, random).filter((o) => !seen.has(normalize(o)) && !!seen.add(normalize(o)));
  return wrong.length < 3 ? null : shuffle([right, ...wrong.slice(0, 3)], random);
}

function shuffle<T>(list: T[], random: () => number): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** How many are due, how many of those fit in what is left of the day's cap, and how many must wait. */
export function reviewCounts(due: number, left: number) {
  const today = Math.min(due, left);
  return { due, today, waiting: due - today };
}
