// The lists a story is graded by, and the record that it passed. `npm run stories:check` needs the
// dictionary and the language service, which the server has not at start. So a pass is written beside the
// story (x.yaml, x.pass) as a hash of what was checked, and the import compares that.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDraftGloss } from './content-schema.mjs';
import { contentHash, readGrammarLevels } from './content-types.mjs';
import { courseVocab } from './dict/build-levels.mjs';
import { parseLevels, readLabelledLists } from './dict/levels.mjs';

/** Raise it when `story-check.mjs` becomes stricter: every story must then be checked again. */
const CHECK = 4;

/** The lists a story is judged against, read from the committed files. */
export function storyLists(contentDir = process.env.CONTENT_DIR ?? 'content') {
  /** @type {import('./story-check.mjs').Lists['words']} */
  const words = new Map();
  for (const { lemma, pos, level } of parseLevels(readFileSync(join(contentDir, 'wordlists', 'levels.tsv'), 'utf8'))) {
    if (!words.has(lemma)) words.set(lemma, new Map());
    words.get(lemma)?.set(pos, /** @type {any} */ (level));
  }
  return {
    words,
    excluded: readLabelledLists(join(contentDir, 'wordlists')).excluded,
    grammar: readGrammarLevels(contentDir),
    setPhrases: courseVocab(contentDir).map(({ front, level }) => ({
      words: front.replace(/\([^)]*\)/g, ' ').toLowerCase().match(/[\p{L}\p{N}-]+/gu) ?? [],
      level: /** @type {any} */ (level)
    }))
  };
}

const listsOf = /** @type {Map<string, ReturnType<typeof storyLists>>} */ (new Map());

/** What a pass was given for: the checked part of the story, and the lists. Not the dictionary, which is not in git. */
export function passHash(/** @type {import('../src/lib/engine/story').Story} */ story, /** @type {ReturnType<typeof storyLists>} */ lists) {
  const text = ` ${story.sentences.flatMap((s) => s.tokens.map((w) => w.t.toLowerCase())).join(' ')} `;
  return contentHash([
    CHECK,
    [story.level, story.newWords, story.newGrammar, story.sentences.map((s) => [s.hu, s.tokens])],
    [...lists.words].map(([lemma, levels]) => [lemma, ...levels]),
    [...lists.excluded],
    Object.entries(lists.grammar.tags).map(([tag, { level }]) => [tag, level]),
    lists.grammar.setForms.map(({ form, level }) => [form, level]),
    // Only the lesson phrases that this story has, so that a new lesson does not undo every pass.
    lists.setPhrases.filter((p) => p.words.length && text.includes(` ${p.words.join(' ')} `))
  ]);
}

export const passFile = (/** @type {string} */ file) => file.replace(/\.yaml$/, '.pass');

/** Throws unless a story that is not a draft has passed the check as it is now. */
export function requirePass(/** @type {import('../src/lib/engine/story').Story & { file: string }} */ story) {
  if (story.status === 'draft') return;
  // The record can be written without the check having run, so this is not left to it.
  const unconfirmed = story.sentences.flatMap((s) => s.tokens).find((w) => isDraftGloss(w.g));
  if (unconfirmed) throw new Error(`${story.file}: status ${story.status}, but the gloss of "${unconfirmed.t}" is still a draft (??)`);
  const contentDir = join(dirname(story.file), '..', '..');
  if (!listsOf.has(contentDir)) listsOf.set(contentDir, storyLists(contentDir));
  const lists = /** @type {ReturnType<typeof storyLists>} */ (listsOf.get(contentDir));
  const path = passFile(story.file);
  const problem = !existsSync(path)
    ? 'it has no recorded pass'
    : readFileSync(path, 'utf8').trim() !== passHash(story, lists) && 'the story or a word or grammar list has changed since it passed';
  if (problem) throw new Error(`${story.file}: status ${story.status}, but ${problem}. Run npm run stories:check and commit ${path}`);
}
