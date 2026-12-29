// The level gate for stories: what `npm run stories:check` proves about one story. The look-up, the
// language service and the lists are passed in, so nothing here connects anywhere.
// What it proves and what it cannot: docs/story-authoring.md, "What the level check proves".
import { isDraftGloss, POSSESSIVE_WITH_CASE, POTENTIAL_PARTICIPLE, STORY_LEVELS } from './content-schema.mjs';
import { CASES } from './dict/tags.mjs';
import { numberValue } from '../src/lib/engine/numbers-hu.ts';
import { udTags } from '../src/lib/engine/morph/ud-tags.ts';

/**
 * @typedef {import('../src/lib/engine/story').Story} Story
 * @typedef {import('../src/lib/engine/story').StoryToken} StoryToken
 * @typedef {import('../src/lib/server/dict/lookup').Candidate} Candidate
 * @typedef {import('../src/lib/server/dict/lookup').Candidates} Candidates
 * @typedef {import('../src/lib/server/nlp/client').Analysis} Analysis
 * @typedef {import('../src/lib/server/nlp/client').Token} ServiceToken
 * @typedef {Story['level']} Level
 * @typedef {object} Lists
 * @property {Map<string, Map<string, Level | null>>} words lemma -> part of speech -> level, from levels.tsv;
 *   null is ranked but above B2, and no entry means that the list says nothing
 * @property {Set<string>} excluded words no story may use without declaring them
 * @property {import('../src/lib/engine/story').GrammarLevels} grammar
 * @property {{ words: string[], level: Level }[]} setPhrases what the course teaches as fixed wording, lowercase
 * @typedef {{ at: string, message: string }} Finding
 * @typedef {{ errors: Finding[], warnings: Finding[], total: number, known: number,
 *   offList: { word: string, lemma: string, level: string, at: string }[],
 *   byModel: Finding[], byAuthor: Finding[], uncounted: string[] }} Report
 *   byModel: readings that the language service chose or the look-up worked out; byAuthor: what only the author vouches for
 */

export const MIN_KNOWN = 0.95;
const MAX_WORDS = { A1: 8, A2: 12, B1: 18, B2: 25 };
const MIN_USES = 3;

/** Entries that are not words of running text. */
const NOT_WORDS = new Set(['character', 'symbol', 'punct', 'suffix', 'infix', 'interfix', 'circumfix', 'abbrev']);
/** Little words. A spelling's frequency is counted for one part of speech only, so these share a level: `a`, `át`, `meg`. */
const LITTLE = new Set(['article', 'det', 'pron', 'adv', 'conj', 'postp', 'prep', 'particle', 'prefix', 'contraction']);
/** What makes a new word out of a word: the dictionary has many of these as words of their own. */
const DERIVED = new Set([
  'comparative', 'superlative', 'participle', 'present-participle', 'past-participle', 'future-participle',
  'adverbial-participle', 'verbal-noun', 'potential', 'causative', 'negative'
]);
const STOP = new Set(['to', 'a', 'an', 'the', 'of', 'or', 'be', 'is', 'in', 'on', 'at', 'it', 'and', 'also', 'before', 'i', 'you', 'my', 'your', 'his', 'her']);

const FILLERS = new Set(['to', 'of', 'or', 'and']);

/** `hat` (six; to have an effect) and `hét` (seven; week) are other words too, so there the gloss decides. */
const ALSO_WORDS = new Set(['hat', 'hét']);

/** English forms that no ending explains, so that the gloss "went" finds "to go". */
const IRREGULAR = new Map(
  [...`am are is was were been:be has had:have does did done:do goes went gone:go said:say saw seen:see came:come took taken:take
  got gotten:get gave given:give made:make knew known:know thought:think told:tell found:find left:leave felt:feel brought:bring
  began begun:begin kept:keep held:hold wrote written:write stood:stand heard:hear met:meet ran:run paid:pay sat:sit spoke spoken:speak
  led:lead grew grown:grow lost:lose fell fallen:fall sent:send built:build understood:understand drew drawn:draw broke broken:break
  spent:spend rose risen:rise drove driven:drive bought:buy wore worn:wear chose chosen:choose ate eaten:eat drank drunk:drink
  slept:sleep sang sung:sing swam swum:swim flew flown:fly forgot forgotten:forget taught:teach caught:catch sold:sell threw thrown:throw
  won:win hid hidden:hide shone:shine lay lain:lie men:man women:woman children:child people:person feet:foot teeth:tooth mice:mouse`.matchAll(/([a-z\s]+):([a-z]+)/g)].flatMap(([, forms, verb]) =>
    forms.trim().split(/\s+/).map((f) => /** @type {[string, string]} */ ([f, verb]))
  )
);
const ending = (/** @type {string} */ w) =>
  w.length > 4 ? w.replace(/ie[sd]$/, 'y').replace(/(ing|es|ed|s|e)$/, '').replace(/([^aeiouls])\1$/, '$1') : w.replace(/s$/, '');

/** The English content words of a gloss, without -s, -es, -ed, -ing. A gloss of small words only keeps them. */
function stems(/** @type {string} */ english) {
  const words = (english.replace(/\([^)]*\)/g, ' ').toLowerCase().match(/[a-z]{2,}|\b[ai]\b/g) ?? []).map((w) => IRREGULAR.get(w) ?? w);
  const content = words.filter((w) => !STOP.has(w));
  return new Set((content.length ? content : words.filter((w) => !FILLERS.has(w))).map(ending));
}

/** The readings whose meaning shares a word with the story's gloss. */
function byGloss(/** @type {Candidate[]} */ readings, /** @type {string} */ gloss) {
  const want = stems(gloss);
  return readings.filter((c) => c.glosses.some((g) => [...stems(g)].some((w) => want.has(w))));
}

/** Some words are entries of their own and also a form of another, and the first meaning says so: "potential form of megy". */
function base(/** @type {Candidate} */ c) {
  // The dictionary also lists the future of van (be) as the present of lesz (become).
  if (c.lemma === 'lesz' && c.pos === 'verb' && c.tags.includes('present')) return { lemma: 'van', tag: 'future' };
  const [, compared, potential, lemma] = /^(?:(comparative|superlative) degree|(potential) form) of (\p{L}+)/u.exec(c.glosses[0] ?? '') ?? [];
  return lemma ? { lemma, tag: compared ?? potential } : null;
}

const isLemma = (/** @type {Candidate} */ c, /** @type {string} */ lemma) =>
  c.lemma === lemma || (c.pos === 'prefix' && c.lemma === `${lemma}-`) || !!c.formOf?.includes(lemma);

/** Where each token starts in its sentence. The schema has already made sure that they are there, in order. */
function offsets(/** @type {string} */ hu, /** @type {StoryToken[]} */ tokens) {
  let at = 0;
  return tokens.map(({ t }) => {
    const start = hu.indexOf(t, at);
    at = start + t.length;
    return start;
  });
}

/** One text for the whole story, so that the service is asked once. */
export const storyText = (/** @type {Story} */ story) => story.sentences.map((s) => s.hu).join('\n\n');

/**
 * @param {Story} story
 * @param {Lists} lists
 * @param {(form: string) => Promise<Candidates>} lookup every dictionary reading of a form
 * @param {(text: string) => Promise<Analysis>} analyze the language service; called once
 * @returns {Promise<Report>}
 */
export async function checkStory(story, lists, lookup, analyze) {
  /** @type {Report} */
  const report = { errors: [], warnings: [], total: 0, known: 0, offList: [], byModel: [], byAuthor: [], uncounted: [] };
  const upTo = STORY_LEVELS.indexOf(story.level);
  const within = (/** @type {Level | null | undefined} */ level) => !!level && STORY_LEVELS.indexOf(level) <= upTo;
  /** Null: ranked above B2. Undefined: the list has no line for the word as this part of speech. */
  const levelOf = (/** @type {string} */ lemma, /** @type {string} */ pos) => {
    const lines = lists.words.get(lemma);
    const number = pos === 'num' ? numberLevel(lemma) : null;
    if (number) return number;
    if (lines?.has(pos)) return lines.get(pos);
    return LITTLE.has(pos) ? [...(lines ?? [])].find(([other]) => LITTLE.has(other))?.[1] : undefined;
  };
  const newWords = new Set(story.newWords);
  /**
   * The easier of the level the list gives the word as a numeral and the one its value gives (to 100 A1,
   * larger A2, as in the listening drills). Numbers are built, so most are not listed. Null: not a numeral.
   * @returns {Level | null}
   */
  const numberLevel = (/** @type {string} */ word) => {
    const n = numberValue(word);
    if (n === null) return null;
    const byValue = n <= 100 ? 'A1' : 'A2';
    const listed = lists.words.get(word)?.get('num');
    return listed && STORY_LEVELS.indexOf(listed) < STORY_LEVELS.indexOf(byValue) ? listed : byValue;
  };
  /** A word the story may use: declared, or on the list for this part of speech. */
  const allowed = (/** @type {string} */ lemma, /** @type {string} */ pos) => newWords.has(lemma) || within(levelOf(lemma, pos));

  const usedGrammar = new Set();
  const tooHard = (/** @type {string} */ tag) => {
    if (within(lists.grammar.tags[tag]?.level)) return false;
    usedGrammar.add(tag);
    return !story.newGrammar.includes(tag);
  };
  /** The tags of one reading that a story of this level may not use. */
  const above = (/** @type {string[]} */ tags) => {
    const canBeDone = tags.includes('potential') && tags.includes('present-participle');
    const all = canBeDone ? [...tags.filter((t) => t !== 'potential' && t !== 'present-participle'), POTENTIAL_PARTICIPLE] : [...tags];
    if (tags.some((t) => t.startsWith('poss-')) && tags.some((t) => CASES.includes(t) && t !== 'nominative')) all.push(POSSESSIVE_WITH_CASE);
    return all.filter(tooHard);
  };
  const taught = (/** @type {string} */ tag) => {
    const { level, lesson } = lists.grammar.tags[tag];
    return level ? `${tag} (${level}, ${lesson})` : `${tag} (not taught in the course)`;
  };
  const setForms = new Set(lists.grammar.setForms.filter((f) => within(f.level)).map((f) => f.form.toLowerCase()));
  const phrases = lists.setPhrases.filter((p) => within(p.level));

  const analysis = await analyze(storyText(story));
  const service = analysis.sentences.flatMap((s) => s.tokens);
  let textAt = 0;

  for (const s of story.sentences) {
    const starts = offsets(s.hu, s.tokens);
    const lower = s.tokens.map((w) => w.t.toLowerCase());
    // The course teaches these exact words before their grammar: "jó napot", `busszal`.
    const fixed = new Set(lower.flatMap((t, i) => (setForms.has(t) ? [i] : [])));
    for (const { words } of phrases) {
      for (let i = 0; i + words.length <= lower.length; i++) {
        if (words.every((w, j) => lower[i + j] === w)) words.forEach((_, j) => fixed.add(i + j));
      }
    }
    if (s.tokens.length > MAX_WORDS[story.level]) {
      report.warnings.push({ at: s.id, message: `${s.tokens.length} words; ${MAX_WORDS[story.level]} is long for ${story.level}` });
    }

    for (const [i, w] of s.tokens.entries()) {
      const at = `${s.id} "${w.t}"`;
      const error = (/** @type {string} */ message) => report.errors.push({ at, message });
      // `npm run stories:tokens` marks what it drafted; only the author may take the mark off.
      if (isDraftGloss(w.g)) error(`the gloss "${w.g}" is a draft: confirm it (and the lemma) in this sentence, then remove the ??`);
      const start = textAt + starts[i];
      const model = service.find((x) => x.start <= start && start < x.end);
      const found = await lookup(w.t);
      const exact = found.accentInsensitive ? [] : found.candidates.filter((c) => !NOT_WORDS.has(c.pos));
      const lemma = w.lemma ?? '';

      const bad = [lemma, w.t.toLowerCase()].find((x) => lists.excluded.has(x));
      if (bad && !newWords.has(bad)) error(`"${bad}" is on the list of unsuitable words (excluded.tsv): use another word, or declare it in newWords`);
      else if (bad) report.warnings.push({ at, message: `"${bad}" is on the list of unsuitable words and is declared in newWords` });
      if (w.checked) report.byAuthor.push({ at, message: w.checked });

      // ---- which dictionary readings the token can be ----
      // An uncertain row is about the form's tags. That the word itself exists is not in doubt.
      const own = (/** @type {Candidate} */ c) => c.lemma === w.t || c.lemma === lower[i];
      const reliable = exact.filter((c) => (!c.uncertain || own(c)) && (!w.pos || c.pos === w.pos));
      let readings = /** @type {Candidate[]} */ ([]);
      let glossFits = false;
      let taughtWord = fixed.has(i);
      if (w.name || w.sound) {
        const kind = w.name ? 'name' : 'intj';
        report.uncounted.push(w.t);
        readings = reliable.filter((c) => c.pos === kind);
        // Only a name can also be an ordinary word (Virág, flower), and then the dictionary still knows its endings.
        if (reliable.length && !readings.length && (w.sound || !w.checked)) {
          const words = [...new Set(reliable.map((c) => `${c.lemma} (${c.pos})`))].join(', ');
          error(`marked as a ${w.name ? 'name' : 'sound word'}, but the dictionary has it as ${words}: give it a lemma${w.name ? ', or say in "checked" why it is one here' : ''}`);
        }
        if (w.sound) continue;
        if (!readings.length) readings = reliable;
      } else {
        if (/^[\p{N}.:]+$/u.test(w.t)) {
          report.total++;
          report.known++;
          continue; // digits
        }
        report.total++;
        // A numeral that stands alone is judged by its value: listed, `checked` or neither.
        const value = numberValue(lower[i]);
        const bare = !w.tags?.some((t) => t !== 'sg' && t !== 'nominative');
        if (value !== null && value === numberValue(lemma) && bare && (!w.pos || w.pos === 'num') && !ALSO_WORDS.has(lower[i])) {
          const level = /** @type {Level} */ (numberLevel(lemma));
          if (within(level) || newWords.has(lemma)) report.known++;
          else report.offList.push({ word: w.t, lemma, level, at: s.id });
          continue;
        }
        // `checked` answers for what the dictionary does not know, never against what it does.
        if (!reliable.some((c) => isLemma(c, lemma)) && (!w.checked || exact.some((c) => !c.uncertain))) {
          const resolve = exact.some((c) => !c.uncertain) ? 'Correct the lemma.' : 'Correct it, or say in "checked" how you know it is right.';
          error(`${missing(w, found, exact, exact.filter((c) => isLemma(c, lemma) && (!w.pos || c.pos === w.pos)), model)} ${resolve}`);
          report.offList.push({ word: w.t, lemma, level: 'not confirmed', at: s.id });
          continue;
        }
        ({ readings, glossFits } = meantBy(w, reliable, own));
        const taughtAs = readings.filter((c) => own(c) && allowed(c.lemma, c.pos) && !isMay(c));
        const level = fixed.has(i) ? 'known' : wordLevel(w, readings, glossFits, model);
        if (level === 'unclear') {
          const options = [...new Set(readings.map((c) => `${c.lemma}, ${c.pos} (${levelOf(c.lemma, c.pos) ?? 'above B2'}: ${c.glosses[0]?.slice(0, 40) ?? ''})`))];
          error(`"${w.t}" is at ${story.level} as one word and not as another, and the gloss "${w.g}" does not tell them apart. Use a word of the right meaning in g, or add pos: ${options.join('; ')}`);
        }
        if (level === 'known') report.known++;
        else report.offList.push({ word: w.t, lemma, level: (readings[0] && levelOf(readings[0].lemma, readings[0].pos)) || 'above B2', at: s.id });
        // A dictionary form that the list or the course has at this level is a word to learn, whatever it is made of.
        taughtWord ||= level === 'known' && taughtAs.length > 0;
      }

      // ---- its grammar ----
      // The service calls the article `a` definite; the tag is about verbs.
      const modelTags =
        model && model.pos !== 'X' ? udTags(model.feats, model.pos, model.text).filter((t) => model.pos !== 'DET' || !/definite$/.test(t)) : null;

      if (w.tags) {
        // Against every reading of the form, whatever the gloss, `checked` or a set phrase says.
        const all = unique(reliable.filter(hasGrammar).map((c) => c.tags));
        if (all.length && !all.some((tags) => same(tags, w.tags))) {
          error(`tags: the dictionary has no such reading. It has ${all.map(show).join(' or ')}`);
          continue;
        }
        if (!all.length || all.length > 1) report.byAuthor.push({ at, message: `the author reads it as ${show(w.tags)}` });
      }
      if (taughtWord) continue;
      const entries = Map.groupBy(readings.filter(hasGrammar), (c) => `${c.lemma} (${c.pos})`);
      if (!entries.size) {
        // Not in the dictionary: only the author or the service can say what the endings are.
        const tags = w.tags ?? modelTags;
        if (!tags) error('neither the dictionary nor the language service knows its grammar. Add tags');
        else if (above(tags).length) error(`uses ${above(tags).map(taught).join(', ')}${w.tags ? '' : ' (read by the language service; if that is wrong, add tags)'}`);
        else if (!w.tags && tags.some((t) => t !== 'sg' && t !== 'nominative')) report.byModel.push({ at, message: show(tags) });
        continue;
      }
      const verdicts = [...entries].map(([name, list]) => ({
        name, known: list.some(fits), own: list.some((c) => [w.t, lower[i]].includes(c.lemma)), ...verdict(list, modelTags, model)
      }));
      // The gloss fits these words: it is enough that the learner knows one of them, ending included.
      // If it fits none, nothing says which word is meant, and the form has to be fair as each of them.
      const judged = glossFits && verdicts.some((v) => v.known) ? verdicts.filter((v) => v.known) : verdicts;
      const failed = judged.filter((v) => v.error);
      if (failed.length < judged.length && (glossFits || !failed.length)) {
        const note = !judged.some((v) => !v.error && !v.note) && judged.find((v) => v.note)?.note;
        if (note) report.byModel.push({ at, message: note });
        continue;
      }
      // fordító (translator) is a word of its own, and no lesson teaches how fordít makes it. So knowing
      // fordít does not help: it counts as a word that is not on the list, not as an error.
      if (failed.every((v) => v.untaught) && verdicts.some((v) => v.own && !v.error)) {
        if (judged !== verdicts) {
          report.known--;
          report.offList.push({ word: w.t, lemma, level: 'a word made in a way the course does not teach', at: s.id });
        }
        continue;
      }
      const also = entries.size > 1 ? ` as a form of ${failed[0].name}. If the story means another word, use a word of its meaning in g` : '';
      error(failed[0].error + also);
    }
    textAt += s.hu.length + 2;
  }

  // ---- the whole story ----
  if (!report.total) report.errors.push({ at: story.id, message: 'no words to check: every token is a name or a sound word' });
  else if (report.known / report.total < MIN_KNOWN) {
    report.errors.push({
      at: story.id,
      message: `${report.known} of ${report.total} words (${percent(report)}) are at ${story.level}; ${MIN_KNOWN * 100}% are needed`
    });
  }
  const uses = new Map();
  for (const w of story.sentences.flatMap((s) => s.tokens)) if (w.lemma && !w.name && !w.sound) uses.set(w.lemma, (uses.get(w.lemma) ?? 0) + 1);
  for (const word of newWords) {
    const n = uses.get(word) ?? 0;
    if (n < MIN_USES) report.warnings.push({ at: story.id, message: `new word "${word}" is used ${n} time${n === 1 ? '' : 's'}; ${MIN_USES} or more help it stick` });
  }
  for (const tag of story.newGrammar) {
    report.warnings.push({
      at: story.id,
      message: usedGrammar.has(tag) ? `declares grammar above its level: ${taught(tag)}` : `newGrammar lists ${tag}, which the story does not need`
    });
  }
  return report;

  /** At the level itself, or made from a word that is: who knows nagy (big) needs only the ending of nagyobb (bigger). */
  function fits(/** @type {Candidate} */ c) {
    return allowed(c.lemma, c.pos) || allowed(base(c)?.lemma ?? '', c.pos);
  }

  /**
   * The readings the token can mean, by its spelling, gloss, `pos` and `tags`. Never by the entry the
   * author names: látható (visible) is a word and also a form of lát (to see), and must be judged alike as both.
   */
  function meantBy(/** @type {StoryToken} */ w, /** @type {Candidate[]} */ reliable, /** @type {(c: Candidate) => boolean} */ own) {
    let all = reliable.filter((c) => !w.tags || same(c.tags, w.tags) || !reliable.some((o) => hasGrammar(o) && same(o.tags, w.tags)));
    const drop = (/** @type {(c: Candidate) => unknown} */ test) => {
      const rest = all.filter((c) => !test(c));
      if (rest.length) all = rest;
    };
    drop((c) => c.formOf); // a page that only repeats what a form row says
    drop((c) => c.usage); // out of date or regional, where there is an everyday reading
    const meant = byGloss(all, w.g);
    const glossFits = meant.length > 0;
    const listed = all.filter((c) => newWords.has(c.lemma) || levelOf(c.lemma, c.pos) !== undefined);
    // A spelling's frequency is counted for one of its words, so the others can lack a line.
    if (!glossFits) return { readings: listed.length ? listed : all, glossFits };
    const derived = (/** @type {Candidate} */ c) => c.tags.some((t) => DERIVED.has(t));
    const add = (/** @type {boolean} */ when, /** @type {(c: Candidate) => boolean} */ also) => {
      if (when) meant.push(...all.filter((c) => also(c) && !meant.includes(c)));
    };
    const [isWord, isDerived] = [meant.some(own), meant.some(derived)];
    add(isWord, derived);
    add(isDerived, own);
    add(meant.some((c) => c.pos === 'pron'), (c) => c.pos === 'pron'); // nekem (to me): a form of neki, and the dative of én
    return { readings: meant, glossFits };
  }

  /** @returns {'known' | 'off' | 'unclear'} */
  function wordLevel(/** @type {StoryToken} */ w, /** @type {Candidate[]} */ readings, /** @type {boolean} */ glossFits, /** @type {ServiceToken | undefined} */ model) {
    const lemma = w.lemma ?? '';
    if (!readings.length) {
      if (newWords.has(lemma)) return 'known';
      // Only the author says so: it counts as known only if the language service finds the same word.
      const number = !w.pos || w.pos === 'num' ? numberLevel(lemma) : null;
      const listed = number ? [number] : w.pos ? [levelOf(lemma, w.pos)] : [...(lists.words.get(lemma)?.values() ?? [])];
      return sameLemma(lemma, model) && listed.length && listed.every(within) ? 'known' : 'off';
    }
    if (readings.every(fits) || (glossFits && readings.some(fits))) return 'known';
    return readings.some(fits) ? 'unclear' : 'off';
  }

  /** Every -hat/-het verb is in the list as a word (mehet, may go), but the ending is grammar, except in lehet (is possible). */
  function isMay(/** @type {Candidate} */ c) {
    return c.pos === 'verb' && c.lemma !== 'lehet' && (c.tags.includes('potential') || base(c)?.tag === 'potential');
  }

  /** @returns {{ error?: string, untaught?: boolean, note?: string }} whether a form is fair as one dictionary word */
  function verdict(/** @type {Candidate[]} */ list, /** @type {string[] | null} */ modelTags, /** @type {ServiceToken | undefined} */ model) {
    const sets = unique(list.map((c) => [...new Set([...c.tags, ...(base(c) ? [/** @type {string} */ (base(c)?.tag)] : [])])]));
    const hard = sets.map(above);
    if (hard.every((h) => h.length)) {
      const [fewest] = hard.sort((a, b) => a.length - b.length);
      return { error: `uses ${fewest.map(taught).join(', ')}`, untaught: fewest.every((t) => !lists.grammar.tags[t].level) };
    }
    if (!hard.some((h) => h.length)) {
      return list.every((c) => c.composed) ? { note: `${show(sets[0])}, worked out: the dictionary does not list this form` } : {};
    }
    const choice = modelTags && sameLemma(list[0].lemma, model) ? closest(sets, modelTags) : null;
    const options = sets.map((tags) => `tags: [${tags.join(', ')}]`).join(' or ');
    // The service reads `olvassa` as plain present even in "I want her to read it", so it may not decide this one.
    if (choice && !above(choice).length && sets.some((t) => above(t).includes('subjunctive'))) {
      return { error: `the plain present and the command form (B1) are spelled the same here, and the language service cannot tell them apart. Add ${options}` };
    }
    if (!choice) return { error: `one spelling, two forms, and one of them is above ${story.level}. Add ${options}` };
    if (above(choice).length) return { error: `uses ${above(choice).map(taught).join(', ')} (chosen by the language service). If that is wrong, add ${options}` };
    return { note: `${show(choice)}, not ${sets.filter((_, n) => hard[n].length).map(show).join(' or ')}` };
  }
}

const same = (/** @type {string[]} */ a, /** @type {string[] | undefined} */ b) => [...a].sort().join() === [...(b ?? [])].sort().join();
const unique = (/** @type {string[][]} */ sets) => [...new Map(sets.map((tags) => [[...tags].sort().join(), tags])).values()];
/** Not an uncertain row, nor a page for one inflected form: those say nothing about the form's grammar. */
const hasGrammar = (/** @type {Candidate} */ c) => !c.uncertain && (!c.formOf || c.tags.length > 0);

export const percent = (/** @type {{ known: number, total: number }} */ r) => `${((100 * r.known) / (r.total || 1)).toFixed(1)}%`;

const show = (/** @type {string[]} */ tags) => (tags.length ? tags.join(' + ') : 'the dictionary form');

/** The service gives a -hat/-het verb a lemma of its own; the dictionary files it under the plain verb. */
const sameLemma = (/** @type {string} */ lemma, /** @type {ServiceToken | undefined} */ model) =>
  !!model && [model.lemma.toLowerCase(), model.lemma.toLowerCase().replace(/h[ae]t$/, '')].includes(lemma.toLowerCase());

/** The one reading nearest to what the service says, or null when two are equally near. */
function closest(/** @type {string[][]} */ sets, /** @type {string[]} */ tags) {
  const score = (/** @type {string[]} */ set) => set.reduce((n, t) => n + (tags.includes(t) ? 1 : -1), 0) - tags.filter((t) => !set.includes(t)).length;
  const [first, second] = [...sets].sort((a, b) => score(b) - score(a));
  return score(first) > score(second) ? first : null;
}

/** Why the dictionary does not confirm the lemma. "Not found" never means "not a word". */
function missing(
  /** @type {StoryToken} */ w,
  /** @type {Candidates} */ found,
  /** @type {Candidate[]} */ exact,
  /** @type {Candidate[]} */ matching,
  /** @type {ServiceToken | undefined} */ model
) {
  if (matching.length) return `the dictionary is not sure that this is a form of "${w.lemma}".`;
  if (exact.length) {
    const words = [...new Set(exact.map((c) => `${c.lemma} (${c.pos})`))].join(', ');
    return `the dictionary has it as a form of ${words}, not of "${w.lemma}"${w.pos ? ` (${w.pos})` : ''}.`;
  }
  if (found.accentInsensitive) return `the dictionary has it only with other accents or capitals: a form of ${[...new Set(found.candidates.map((c) => c.lemma))].join(', ')}.`;
  return `not in the dictionary, which does not mean that it is wrong or too hard${model && model.pos !== 'X' ? ` (the language service reads it as a form of "${model.lemma}")` : ''}.`;
}
