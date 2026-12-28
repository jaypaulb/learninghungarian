// What the reader keeps in this browser: the English setting, for everyone, and a visitor's word
// counts (a learner's are in their account). The About page describes both: change it together with this file.

const COUNTS = 'lh.read.words.v1';
const HIDE_AFTER = 'lh.read.hideAfter';

/** After how many meetings a word's English hides; 0 is never. */
export const HIDE_CHOICES = [0, 3, 8];
export const HIDE_DEFAULT = 3;

export type Counts = Record<string, number>;

// Storage can be blocked or full, and its content can be anything: never let that break a story.
function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // it lasts as long as the page
  }
}

export function hideAfter(): number {
  const stored = read(HIDE_AFTER);
  return HIDE_CHOICES.find((n) => n === stored) ?? HIDE_DEFAULT;
}
export const setHideAfter = (n: number) => write(HIDE_AFTER, n);

export function visitorCounts(): Counts {
  const stored = read(COUNTS);
  if (typeof stored !== 'object' || !stored || Array.isArray(stored)) return {};
  return Object.fromEntries(Object.entries(stored).filter(([, n]) => Number.isInteger(n) && n > 0));
}

/** Read again at each change, so that a second tab's counts stay. */
export function changeVisitorCounts(change: (counts: Counts) => void) {
  const counts = visitorCounts();
  change(counts);
  write(COUNTS, counts);
}
