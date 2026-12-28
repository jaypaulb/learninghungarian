// How a mock exam's texts sit against the word and grammar lists of its level:
//   npm run exams:level -- content/exams/ecl/a2-paper-1.yaml
// The check stories get (story-check.mjs), with the dictionary's first meaning standing in for a gloss that
// nobody wrote. So a word counts as known if the list has it at the level as any part of speech, and this is a
// measure to read, not a gate: it always exits 0. Under 5% off the list is the aim.
// Needs the language service and the full dictionary: scripts/dev-setup.sh --with-nlp --with-dictionary
import { examSchema, STORY_LEVELS } from './content-schema.mjs';
import { loadYaml } from './content-types.mjs';
import { checkStory } from './story-check.mjs';
import { storyLists } from './story-pass.mjs';
import { numberValue } from '../src/lib/engine/numbers-hu.ts';
import { draftToken, WORD } from './story-tools.mjs';
import { withServices } from './stories-check.mjs';

/** Each section's texts, as sentences: what is read or heard, and the model answers. Not the instructions, which end with the line `Minta: …` (example). */
export function examTexts(/** @type {import('zod').infer<typeof examSchema>} */ paper) {
  return paper.sections.map((s) => {
    const texts =
      'parts' in s ? s.parts.map((p) => ('text' in p && p.text) || ('audioText' in p && p.audioText) || '')
      : 'tasks' in s ? s.tasks.map((t) => t.model)
      : s.stages.flatMap((stage) => stage.samples);
    return {
      id: s.id,
      sentences: texts
        .flatMap((text) => text.replace(/^[^]*^Minta:.*$/m, '').split(/\n+|(?<=[.!?…”])\s+(?=[\p{Lu}\p{N}„–])/u))
        .filter((hu) => hu.match(WORD))
        // The dictionary does not know a title in capitals.
        .map((hu) => (hu === hu.toUpperCase() ? hu.toLowerCase() : hu))
    };
  });
}

if (import.meta.main) {
  const paper = examSchema.parse(loadYaml(process.argv[2]));
  const lists = storyLists();
  const levels = STORY_LEVELS.slice(0, STORY_LEVELS.indexOf(/** @type {any} */ (paper.level)) + 1);
  const onList = (/** @type {{ word: string, lemma: string }} */ w) =>
    [...(lists.words.get(w.lemma)?.values() ?? [])].some((l) => l && levels.includes(l)) || numberValue(w.word.toLowerCase().replace(/kor$/, '')) !== null;
  const share = (/** @type {number} */ off, /** @type {number} */ total) => `${off} of ${total} words off the list (${((100 * off) / total).toFixed(1)}%)`;

  await withServices(async ({ candidates, resolve, analyze }) => {
    const draft = async (/** @type {string} */ hu) => {
      const words = (await analyze(hu)).sentences.flatMap((/** @type {any} */ x) => x.tokens);
      const tokens = await Promise.all(
        [...hu.matchAll(WORD)].map(async (m) => {
          const model = words.find((/** @type {any} */ x) => x.start <= m.index && m.index < x.end);
          if (model?.pos === 'PROPN') return { t: m[0], g: m[0], name: true, checked: 'a name' };
          const { g, ...token } = draftToken(m[0], await resolve(m[0], hu, m.index), model);
          return { ...token, g: g.replace(' ??', ''), checked: 'not checked by anyone' };
        })
      );
      return { id: hu, hu, tokens };
    };
    const reports = await Promise.all(
      examTexts(paper).map(async ({ id, sentences }) => {
        const story = { id, level: paper.level, newWords: [], newGrammar: [], sentences: await Promise.all(sentences.map(draft)) };
        return { id, ...(await checkStory(/** @type {any} */ (story), lists, candidates, analyze)) };
      })
    );
    let [allOff, all] = [0, 0];
    for (const { id, total, offList, errors } of reports) {
      const off = offList.filter((w) => !onList(w));
      allOff += off.length;
      all += total;
      console.log(`\n${id}: ${share(off.length, total)}`);
      console.log(`  off the list: ${[...new Set(off.map((w) => `${w.word} (${w.level})`))].join(', ') || 'nothing'}`);
      const hard = errors.filter((e) => e.message.startsWith('uses '));
      console.log(`  grammar above ${paper.level}, ${hard.length} words: ${hard.map((e) => `${e.at.split('"')[1]} (${e.message.match(/[\w-]+(?= \((?:[AB][12], |not taught))/g)?.join(' + ')})`).join(', ') || 'nothing'}`);
    }
    console.log(`\n${paper.id} (${paper.level}): ${share(allOff, all)}`);
  });
}
