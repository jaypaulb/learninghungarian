// Transcript comparison: the rules audio QA uses (normalise, drop punctuation,
// digits as words on both sides), then word error rate.
const UNITS = ['', 'egy', 'kettő', 'három', 'négy', 'öt', 'hat', 'hét', 'nyolc', 'kilenc'];
const TENS = ['', 'tíz', 'húsz', 'harminc', 'negyven', 'ötven', 'hatvan', 'hetven', 'nyolcvan', 'kilencven'];
const COMBINING = { 1: 'tizen', 2: 'huszon' };

/** Hungarian words for 0..9999, written as one word. */
export function numberToWords(n) {
  if (n === 0) return 'nulla';
  const th = Math.floor(n / 1000);
  const h = Math.floor(n / 100) % 10;
  const t = Math.floor(n / 10) % 10;
  const u = n % 10;
  const before = (d) => (d === 2 ? 'két' : UNITS[d]); // két before száz and ezer
  let out = '';
  if (th) out += (th === 1 ? '' : before(th)) + 'ezer';
  if (h) out += (h === 1 ? '' : before(h)) + 'száz';
  if (t) out += u && COMBINING[t] ? COMBINING[t] : TENS[t];
  return out + UNITS[u];
}

export function words(text) {
  return text
    .toLowerCase()
    .replace(/\p{Pd}/gu, '') // "5-kor" and "e-mail" are one word
    .replace(/\d+/g, (d) => (d.length <= 4 ? numberToWords(Number(d)) : d))
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** Word-level edit distance (substitutions + insertions + deletions). */
export function errors(reference, heard) {
  const r = words(reference);
  const h = words(heard);
  let prev = [...Array(h.length + 1).keys()];
  for (let i = 1; i <= r.length; i++) {
    const row = [i];
    for (let j = 1; j <= h.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return { errors: prev[h.length], words: r.length };
}
