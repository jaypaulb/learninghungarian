/**
 * Reads a learner's own text. NOTHING here may store or log the text or a piece of it: the page
 * promises that. So it does not use `resolve`, which remembers what it was asked.
 */
import { LEVELS, type Level } from '#lib/placement.ts';
import type { Analysed, PasteToken } from '#lib/read/paste.ts';
import { dictionaryLoaded } from '#lib/server/dict/loaded.ts';
import { candidates, choose, type Candidates } from '#lib/server/dict/lookup.ts';
import { analyze, type Token } from '#lib/server/nlp/client.ts';
import { knownEntryIds, wordStates } from '#lib/server/words/state.ts';
import { entryPath } from '#lib/word/entry.ts';

/** The live site may run without the language service or the dictionary, and then nothing here is offered. */
export const pasteAvailable = async () => (!!process.env.NLP_BASE_URL || process.env.NODE_ENV !== 'production') && (await dictionaryLoaded());

/** Longer than any Hungarian word: not looked up. */
const MAX_WORD = 100;
const AT_ONCE = 8;

function read(token: Token, found: Candidates | undefined): PasteToken {
  const { text, start, end } = token;
  const none = { text, start, end, source: 'dictionary', accentInsensitive: false, reading: null } as const;
  if (!found?.candidates.length) return none;
  const chosen = choose(found, token);
  if (!chosen.found) return none;
  const { lemma, pos, tags, labels, parts, uncertain, glosses, level, entryId, formOf, composed, usage, otherWord, source } = chosen;
  return {
    ...none,
    source,
    accentInsensitive: chosen.accentInsensitive,
    reading: {
      ...{ lemma, pos, tags, labels, parts, uncertain, level, entryId, formOf, composed, usage, otherWord },
      glosses: glosses.slice(0, 1),
      // An unresolved form's page is not a headword to send a learner to.
      entryPath: source === 'auto' || formOf ? null : entryPath(lemma)
    }
  };
}

export async function analyzeText(userId: string, text: string): Promise<Analysed> {
  const analysis = await analyze(text);
  const isWord = (t: Token) => /\p{L}/u.test(t.text);
  const words = analysis.sentences.flatMap((s) => s.tokens).filter(isWord);

  // Each spelling is looked up once, a few at a time so that other requests get the database too.
  const spellings = [...new Set(words.map((t) => t.text))].filter((t) => t.length <= MAX_WORD);
  const found = new Map<string, Candidates>();
  let next = 0;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (next < spellings.length) {
        const spelling = spellings[next++];
        found.set(spelling, await candidates(spelling));
      }
    })
  );

  const sentences = analysis.sentences.map(({ start, end, tokens }) => ({
    start,
    end,
    tokens: tokens.filter(isWord).map((t) => read(t, found.get(t.text)))
  }));
  const readings = sentences.flatMap((s) => s.tokens.map((t) => t.reading));
  const ids = [...new Set(readings.map((r) => r?.entryId).filter((id) => typeof id === 'number'))];
  const [known, learner] = await Promise.all([knownEntryIds(userId), wordStates(userId, ids)]);
  const share = (n: number) => (readings.length ? Math.floor((100 * n) / readings.length) : 0);
  const levels = [...LEVELS, null].flatMap((level: Level | null) => {
    const n = readings.filter((r) => (r?.level ?? null) === level).length;
    return n ? [{ level, share: share(n) }] : [];
  });
  return {
    sentences,
    learner,
    summary: { words: readings.length, levels, known: share(readings.filter((r) => r?.entryId != null && known.has(r.entryId)).length) }
  };
}
