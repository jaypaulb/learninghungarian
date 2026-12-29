// The level word lists: which words count as known at A1, A2 and so on. They are this project's
// own estimate (docs/word-engine/README.md), read from the committed file, so they need no database
// and are the same on every machine, whatever dictionary it holds.
import tsv from '../../../../content/wordlists/levels.tsv?raw';
import { LEVELS, parseLevels } from '../../../../scripts/dict/levels.mjs';
import type { Level } from '#lib/placement.ts';

const rows = parseLevels(tsv);

const sets = new Map<Level, ReadonlySet<string>>();

/** Every dictionary word (lemma) at this level or below. */
export function allowedLemmas(level: Level): ReadonlySet<string> {
  let found = sets.get(level);
  if (!found) {
    const upTo = LEVELS.slice(0, LEVELS.indexOf(level) + 1);
    found = new Set(rows.filter((r) => r.level && upTo.includes(r.level)).map((r) => r.lemma));
    sets.set(level, found);
  }
  return found;
}
