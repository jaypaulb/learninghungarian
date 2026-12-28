/** A piece of a text: a word to tap, or what stands between words. `at` is where it starts. */
export interface Piece {
  text: string;
  at: number;
  word: boolean;
}

// Dashes are – and —. A hyphen belongs to its word (e-mail, the ending -ban).
const BETWEEN = /([\s.,!?:;„“”"‘’'«»()[\]/…=+→–—]+)/u;

/**
 * The text as runs without white space, each a list of pieces. A run is kept on one line, so that
 * punctuation never wraps away from its word. All pieces in order are the text again.
 */
export function runs(text: string): (Piece[] | string)[] {
  let at = 0;
  return text.split(/(\s+)/).map((run) => {
    const start = at;
    at += run.length;
    if (/^\s*$/.test(run)) return run;
    let from = start;
    return run.split(BETWEEN).flatMap((part) => {
      const piece = { text: part, at: from, word: /\p{L}/u.test(part) };
      from += part.length;
      return part ? [piece] : [];
    });
  });
}

/** The sentence to send with a tap: one line of at most 500 characters that still holds the word. */
export function contextFor(text: string, at: number): { context: string; offset: number } {
  const line = text.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ');
  const from = line.length > 500 ? Math.max(0, Math.min(at - 250, line.length - 500)) : 0;
  return { context: line.slice(from, from + 500), offset: at - from };
}
