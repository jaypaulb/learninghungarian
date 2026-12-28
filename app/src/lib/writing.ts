/** What the writing lab's pages and server share. */

export const MAX_CHARS = 1500;
export const DAILY_SUBMISSIONS = 5;

/** Control characters (tab and new line aside) and halves of characters: neither is writing. */
export const UNWRITABLE = /[\x00-\x08\x0B-\x1F\x7F]|\p{Surrogate}/u;

export const countWords = (text: string) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

// The five criteria ECL marks writing on, 0 to 5 (docs/exams/ecl.md, "Marking criteria for
// writing"). The questions are our own short forms of "What it looks at".
export const CRITERIA = [
  { id: 'formalAccuracy', name: 'Formal accuracy', hu: 'Nyelvhelyesség', ask: 'Are the word forms and sentences right?' },
  { id: 'writtenAccuracy', name: 'Written accuracy', hu: 'Írásbeliség', ask: 'Did you check spelling, accents, punctuation and paragraphs?' },
  { id: 'vocabulary', name: 'Vocabulary', hu: 'Szókincs', ask: 'Are your words varied enough, and used correctly?' },
  { id: 'style', name: 'Style', hu: 'Stílus', ask: 'Are the ideas in order and linked, in a tone that fits this kind of text?' },
  { id: 'communicativeEffectiveness', name: 'Communicative effectiveness', hu: 'Kommunikatív hatékonyság', ask: 'Did you do the whole task and cover every point?' }
] as const;

export type CriterionId = (typeof CRITERIA)[number]['id'];
export type WritingScores = Record<CriterionId, { score: number; why: string }>;
export type Correction = { original: string; corrected: string; reason: string; skill: string | null };

export type WritingFeedback = {
  /** Words the spelling dictionary does not know; null when it could not be asked. */
  spelling: string[] | null;
  /** null when the AI did not mark the piece: `ai` says why. */
  marking: { corrections: Correction[]; praise: string } | null;
  ai: 'ok' | 'off' | 'limit' | 'failed';
};

/**
 * The text cut into plain pieces and pieces a correction quotes. A correction whose quotation
 * overlaps an earlier one gets no mark.
 */
export function segments(text: string, corrections: Correction[]): { text: string; correction?: number }[] {
  const marks: { start: number; end: number; correction: number }[] = [];
  corrections.forEach(({ original }, correction) => {
    for (let start = text.indexOf(original); start >= 0; start = text.indexOf(original, start + 1)) {
      const end = start + original.length;
      if (marks.every((m) => end <= m.start || start >= m.end)) return void marks.push({ start, end, correction });
    }
  });
  const out: { text: string; correction?: number }[] = [];
  let at = 0;
  for (const m of marks.sort((a, b) => a.start - b.start)) {
    if (m.start > at) out.push({ text: text.slice(at, m.start) });
    out.push({ text: text.slice(m.start, m.end), correction: m.correction });
    at = m.end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
