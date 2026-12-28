// What the conversation pages and the server share: shapes and limits.

export const MAX_LEARNER_CHARS = 300;
export const MAX_REPLY_CHARS = 400; // also the most /api/speak reads out
export const SESSIONS_PER_DAY = 10;
export const HUNGARIAN_LETTERS = ['á', 'é', 'í', 'ó', 'ö', 'ő', 'ú', 'ü', 'ű'];

export interface Line {
  role: 'ai' | 'learner';
  text: string;
  /** A learner line that was sent exactly as speech recognition heard it. */
  spoken?: true;
  /** The AI's last line: every goal is met. */
  end?: true;
}

export interface Correction {
  said: string;
  better: string;
  why: string;
  skill: string | null;
  /** The line was sent as speech recognition heard it: not to be shown as the learner's mistake. */
  heard?: true;
}

export interface Word {
  hu: string;
  en: string;
  /** The review item behind "Add to my review"; null when neither the course nor the dictionary has the word. */
  itemId: string | null;
}

export interface Feedback {
  goals: { goal: string; met: boolean }[];
  corrections: Correction[];
  words: Word[];
}

export const learnerTurns = (lines: Line[]) => lines.filter((l) => l.role === 'learner').length;
export const isOver = (lines: Line[], maxTurns: number) => !!lines.at(-1)?.end || learnerTurns(lines) >= maxTurns;
