// Which word of a clip is being said, for the reader's read-along highlighting.

/**
 * Seconds a word lights before its time: the times lie behind the onset of the sound, and a frame passes
 * before the mark shows. At 0.1 every check on ten sentences was within 150 ms at both speeds (issue 196).
 */
export const LEAD = 0.1;
/** A word stays lit this long after it ends, unless the next one starts: in a longer pause none is. */
const LINGER = 0.3;

/** The index of the word at `seconds` into a clip, or -1. `times` is flat: [start0, end0, start1, end1, …] in ms. */
export function spokenAt(times: number[] | undefined, seconds: number) {
  if (!times) return -1;
  const at = (seconds + LEAD) * 1000;
  let word = -1;
  while (times[2 * (word + 1)] <= at) word++;
  return word < 0 || at > times[2 * word + 1] + LINGER * 1000 ? -1 : word;
}

/** Where the word being said stands in the shown text, which leaves out the first `skip` characters of the sentence. */
export const stretchOf = (block: { at: number; token: { t: string } } | undefined, skip = 0): [number, number] | undefined =>
  block && [block.at - skip, block.at + block.token.t.length - skip];
