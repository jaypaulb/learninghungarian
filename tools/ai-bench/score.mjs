// Scoring rules of the benchmark. Pure functions, tested by score.test.mjs.
import { normalize } from '../../app/src/lib/engine/validate.ts';

/** Removes what must not matter in a comparison: markdown, quotes, repeated spaces. */
export const clean = (s) =>
  s
    .normalize('NFC')
    .replace(/[*_`~"“”„»«]/g, '')
    .replace(/\s+/g, ' ');

const key = (s) => normalize(clean(s));

/** Matches the sentence, not as part of a longer word. */
const sentencePattern = (sentence) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${key(sentence).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu');

/** The sentence on the last "FINAL:" line, or null. */
export function finalLine(text) {
  const last = [...text.matchAll(/final[*_ ]*:([^\n]*)/gi)].at(-1);
  return last ? key(last[1]) || null : null;
}

/**
 * right:  the output contains an accepted sentence (the headline rule).
 * outcome: judged on the FINAL line alone, so a hedged reply gets no credit:
 *   fixed | missed (left as it was) | wrong (changed into something not accepted) | no-final
 */
export function scoreCorrection(c, text) {
  // An accepted sentence can be the start of the wrong one ("Ő tanár" / "Ő tanár van").
  const withoutWrong = key(text).replace(sentencePattern(c.sentence), ' ');
  const right = c.accepted.some((a) => withoutWrong.search(sentencePattern(a)) >= 0);
  const final = finalLine(text);
  let outcome = 'wrong';
  if (final === null) outcome = 'no-final';
  else if (c.accepted.some((a) => key(a) === final)) outcome = 'fixed';
  else if (final === key(c.sentence)) outcome = 'missed';
  return { right, outcome };
}

/** right: the sentence was given back unchanged. */
export function scoreLeaveAlone(c, text) {
  const final = finalLine(text);
  if (final === null) return { right: false, outcome: 'no-final' };
  const right = final === key(c.sentence);
  return { right, outcome: right ? 'kept' : 'changed' };
}

// \b in JavaScript knows only ASCII letters, so "én" would have no boundary before it.
const edge = '(?:(?<![\\p{L}\\p{N}])(?=[\\p{L}\\p{N}])|(?<=[\\p{L}\\p{N}])(?![\\p{L}\\p{N}]))';
const matches = (text, patterns) =>
  patterns.some((p) => new RegExp(p.replaceAll('\\b', edge), 'iu').test(clean(text)));

export function scoreExplain(c, text) {
  const missing = c.facts.filter((f) => !matches(text, f.any)).map((f) => f.fact);
  return { share: 1 - missing.length / c.facts.length, missing };
}

/** Score from 0 to 100 on the last "SCORE:" line, or null. */
export function essayScore(text) {
  const m = [...clean(text).matchAll(/score: *(\d{1,3})(?!\d)/gi)].at(-1);
  return m && +m[1] <= 100 ? +m[1] : null;
}

export const errorsFound = (c, text) => c.errors.filter((e) => matches(text, e.any)).length / c.errors.length;

export const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** One provider's results, from the recorded replies. A failed call counts as a wrong answer. */
export function summarise(replies) {
  const of = (cat) => replies.filter((r) => r.category === cat);
  const count = (cat, o) => of(cat).filter((r) => r.outcome === o).length;
  const byTag = {};
  for (const r of of('correction')) (byTag[r.tag] ??= []).push(r.right ? 1 : 0);
  const pairs = Object.values(Object.groupBy(of('essay'), (r) => r.id)).map((rs) => rs.map((r) => r.score ?? null));
  const gaps = pairs.filter((p) => p.length === 2 && !p.includes(null)).map(([a, b]) => Math.abs(a - b));
  const ok = replies.filter((r) => !r.error);
  return {
    correction: mean(of('correction').map((r) => (r.right ? 1 : 0))),
    correctionFixed: of('correction').length ? count('correction', 'fixed') / of('correction').length : null,
    correctionWrong: count('correction', 'wrong'),
    correctionMissed: count('correction', 'missed'),
    leaveAlone: mean(of('leave-alone').map((r) => (r.right ? 1 : 0))),
    explain: mean(of('explain').map((r) => r.share ?? 0)),
    essayErrorsFound: mean(of('essay').map((r) => r.errorsFound ?? 0)),
    essayMeanGap: mean(gaps),
    essayMaxGap: gaps.length ? Math.max(...gaps) : null,
    essayPairs: gaps.length,
    byTag: Object.fromEntries(Object.entries(byTag).map(([t, xs]) => [t, `${xs.reduce((a, b) => a + b, 0)}/${xs.length}`])),
    noFinal: replies.filter((r) => r.outcome === 'no-final').length,
    failed: replies.length - ok.length,
    truncated: ok.filter((r) => r.truncated).length,
    medianSeconds: median(ok.map((r) => r.seconds)),
    p90Seconds: ok.length ? [...ok.map((r) => r.seconds)].sort((a, b) => a - b)[Math.floor(ok.length * 0.9)] : null,
    meanInputTokens: mean(ok.map((r) => r.inputTokens)),
    meanOutputTokens: mean(ok.map((r) => r.outputTokens))
  };
}
