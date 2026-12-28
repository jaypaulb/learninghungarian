// The words of the committed sample dictionary, as `lemma<TAB>pos`.
import { readFileSync } from 'node:fs';

export const readSampleWords = () =>
  new Set(
    readFileSync(new URL('./sample-hu.jsonl', import.meta.url), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const d = JSON.parse(l);
        return `${d.word}\t${d.pos}`;
      })
  );
