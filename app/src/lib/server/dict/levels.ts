// The level word lists: which words count as known at A1, A2 and so on. They are this project's
// own estimate (docs/word-engine/README.md), read from the committed file, so they need no database
// and are the same on every machine, whatever dictionary it holds.
import tsv from '../../../../content/wordlists/levels.tsv?raw';
import { LEVELS, parseLevels } from '../../../../scripts/dict/levels.mjs';
import type { Level } from '$lib/placement';

const rows = parseLevels(tsv);

/** Every dictionary word (lemma) at this level or below. */
export function allowedLemmas(level: Level): Set<string> {
  const upTo = LEVELS.indexOf(level);
  return new Set(rows.filter((r) => LEVELS.indexOf(r.level) <= upTo).map((r) => r.lemma));
}
