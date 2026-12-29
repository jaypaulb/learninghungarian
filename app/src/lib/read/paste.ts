// A learner's own text, as /api/read/analyze answers it. No state, no server.
import type { Level } from '#lib/placement.ts';
import type { Candidate } from '#lib/server/dict/lookup.ts';
import type { WordState } from '#lib/server/words/state.ts';

export const PASTE_MAX = 5000;
export const PASTES_PER_HOUR = 30;
export const TOO_LONG = `The text is longer than ${PASTE_MAX.toLocaleString('en')} characters. Shorten it and try again.`;

export type PasteToken = {
  text: string;
  start: number;
  end: number;
  /** `auto`: the language service's guess, not an entry of the dictionary. */
  source: 'dictionary' | 'auto';
  accentInsensitive: boolean;
  /** Null when the dictionary has nothing for this word. */
  reading: (Omit<Candidate, 'entryId' | 'spelling'> & { entryId: number | null; entryPath: string | null }) | null;
};

export type Analysed = {
  sentences: { start: number; end: number; tokens: PasteToken[] }[];
  summary: {
    words: number;
    /** Percentages of the words, rounded down. `null`: a word with no level. */
    levels: { level: Level | null; share: number }[];
    known: number;
  };
  /** The learner's state of each dictionary word in the text. */
  learner: Record<number, WordState>;
};
