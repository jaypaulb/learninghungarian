// Word times for read-along highlighting: which stretch of a clip says each word of its text.

/** @typedef {{ text: string, start: number, end: number }} Unit a character or word with its seconds */

const letters = (/** @type {string} */ s) => [...s.normalize('NFC').toLowerCase()].filter((c) => /[\p{L}\p{N}]/u.test(c));

/** The character alignment of text-to-speech "with timestamps" as units, moved by the silence put before the take. */
export function fromAlignment(
  /** @type {{ characters: string[], character_start_times_seconds: number[], character_end_times_seconds: number[] }} */ a,
  lead = 0
) {
  return a.characters.map((text, i) => ({ text, start: a.character_start_times_seconds[i] + lead, end: a.character_end_times_seconds[i] + lead }));
}

/**
 * Start and end in ms of each of `words`, flat: [start0, end0, start1, end1, …]. The letters of the words
 * are matched against the letters of `heard`, which may be spelled a little differently. Null when it
 * cannot be trusted: a word less than half found, under 80% found in all, or times out of order.
 * @param {string[]} words
 * @param {Unit[]} heard
 * @returns {number[] | null}
 */
export function wordTimes(words, heard) {
  const want = words.flatMap((w, word) => letters(w).map((c) => ({ c, word })));
  const got = heard.flatMap(({ text, start, end }) => {
    const found = letters(text);
    const each = (end - start) / found.length;
    return found.map((c, i) => ({ c, start: start + i * each, end: start + (i + 1) * each }));
  });
  if (!want.length || !got.length) return null;

  // Edit distance, then walked back: `pairs` says which heard letter each wanted one is.
  const d = [Array.from({ length: got.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= want.length; i++) {
    d[i] = [i];
    for (let j = 1; j <= got.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (want[i - 1].c === got[j - 1].c ? 0 : 1));
  }
  const spans = words.map(() => ({ all: 0, same: 0, start: Infinity, end: -Infinity }));
  let same = 0;
  for (const { word } of want) spans[word].all++;
  for (let i = want.length, j = got.length; i > 0 && j > 0; ) {
    const hit = want[i - 1].c === got[j - 1].c;
    if (d[i][j] === d[i - 1][j - 1] + (hit ? 0 : 1)) {
      const span = spans[want[i - 1].word];
      if (hit) (span.same++, same++);
      span.start = Math.min(span.start, got[j - 1].start);
      span.end = Math.max(span.end, got[j - 1].end);
      i--;
      j--;
    } else if (d[i][j] === d[i - 1][j] + 1) i--;
    else j--;
  }
  const trusted = same >= 0.8 * want.length && spans.every((s) => s.all && s.same >= s.all / 2);
  const ms = spans.flatMap((s) => [Math.round(s.start * 1000), Math.round(s.end * 1000)]);
  // never saved if the reader would refuse it
  return trusted && validTimes(ms, words.length) ? ms : null;
}

/**
 * Whether these are times a reader can use: a start and an end for each word, in order. The reader and
 * the tool that makes them both ask this, so that what the one refuses the other makes again.
 * @param {unknown} ms
 * @param {number} [words] how many words the text has, if that is known
 */
export const validTimes = (ms, words) =>
  Array.isArray(ms) &&
  ms.length > 0 &&
  ms.length % 2 === 0 &&
  (words === undefined || ms.length === 2 * words) &&
  // nothing goes back (no reversed or overlapping interval), and each start is after the start before it
  ms.every((t, i) => Number.isFinite(t) && t >= 0 && (i === 0 || t >= ms[i - 1]) && (i % 2 === 1 || i === 0 || t > ms[i - 2]));
