// Picks the Hungarian out of content files for `content:qa`. A content type's `hungarianStrings(docs)`
// is built from these. Nothing is guessed: each field has a language, its own default below or the
// `lang` mark beside it in the file.
//   hu      Hungarian, checked whole (notes in brackets cut)
//   en      English: only words with an accented letter are checked, so a Hungarian word there that
//           lost every accent goes unnoticed
//   quoted  English in which every '…' quotation is Hungarian and checked whole
// Defaults: prompts, sentences, answers and dropdown options are `hu`; translations, hints,
// instructions, explanations, backs of cards and meaning options are `en`. A multiple-choice
// question, a table, a matching item and a writing or speaking task have no default.

import { readFileSync } from 'node:fs';
import { dialogueSentence } from './dialogue.mjs';
import { joined } from './drill-frames.mjs';

/**
 * @typedef {'teaching' | 'answer' | 'option'} StringKind
 * @typedef {{ text: string, file: string, at: string, kind: StringKind, en?: string, partial?: true, offPage?: true, shown?: string, english?: string, marked?: true }} HungarianString
 *   `text` is only the Hungarian: English notes in brackets are already cut.
 *   `en` is the English that belongs to it (see `unit`). `shown` is the wording as displayed, where
 *   `text` has something cut. `partial` marks what is not a
 *   sentence of its own (Hungarian words picked out of English, word tiles): not in the review queue.
 *   `offPage` marks what the owner's page does not show.
 *   `english` is the whole English text a `partial` string was picked from.
 * @typedef {{ file: string, at: string, type: string, id?: string, payload: any }} ContentItem
 *   an exercise, an exam or placement item, an `example` block or an `srs` item
 */

const ACCENTED = /[áéíóöőúüű]/i;
export const QUOTED = /(?<!\p{L})'(.+?)'(?!\p{L})/gu;

/** Without the English notes in brackets. */
const bare = (/** @type {string} */ s) => s.replace(/\([^()]*\)/g, ' ').replace(/\s+/g, ' ').trim();

/** Quotations in English text that are not Hungarian to be reviewed: English, or wrong on purpose. */
export const NOT_HUNGARIAN = new Set(
  readFileSync(new URL('../content/review-not-hungarian.txt', import.meta.url), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
);

/**
 * The whole sentences quoted with '…' in English text: two words or more, starting with a capital or
 * ending like a sentence, and not a pattern with a gap (…). Single words and fragments are left out.
 */
export const quotedSentences = (/** @type {string} */ s) => quoted(s).map(bare).filter(Boolean);

/** The same, as they are displayed. */
const quoted = (/** @type {string} */ s) =>
  [...s.matchAll(QUOTED)]
    .map((m) => m[1].trim())
    .filter((q) => /\s/.test(q) && (/^\p{Lu}/u.test(q) || /[.!?]$/.test(q)) && !/…|\.\.\./.test(q) && !NOT_HUNGARIAN.has(q));

/** The words of English text that can only be Hungarian. Suffixes (`-ban`) and single letters are left out. */
const accentedWords = (/** @type {string} */ s) =>
  [...s.matchAll(/(?<![-\p{L}])\p{L}{2,}(?:-\p{L}+)*/gu)]
    .map((m) => m[0])
    .filter((w) => ACCENTED.test(w))
    .join(' ');

export function collector(/** @type {string} */ file) {
  const list = /** @type {HungarianString[]} */ ([]);
  /** What belongs to the unit being read, or null outside one. `deep` takes in its inner units' too. */
  let unit = /** @type {{ english: string[], deep: boolean } | null} */ (null);
  const joinEnglish = (/** @type {unknown[]} */ parts) =>
    [...new Set(parts.flatMap((p) => (typeof p === 'string' && p ? p.split('\n') : [])))].join('\n');
  const push = (/** @type {string} */ text, /** @type {string} */ at, /** @type {StringKind} */ kind, /** @type {{ en?: unknown, partial?: true, shown?: string, english?: string, marked?: true }} */ { en, partial, shown, english, marked } = {}) => {
    if (text) list.push({ text, file, at, kind, ...(typeof en === 'string' && en && { en }), ...(partial && { partial }), ...(shown && shown !== text && { shown }), ...(english && { english }), ...(marked && { marked }) });
  };
  let marked = /** @type {string[]} */ ([]);
  const unseen = new Set(/** @type {string[]} */ ([]));
  const c = {
    list,
    /**
     * The sentences a page shows unquoted inside its English (`hungarianInEnglish`): listed, not quoted
     * in place, so that what the learner reads does not change. Say this before reading the page, and
     * `unmet` after it: an entry that no text holds is still queued, and content:qa warns about it.
     */
    mark(/** @type {string[] | undefined} */ sentences = []) {
      marked = sentences;
      for (const m of sentences) unseen.add(m);
    },
    unmet() {
      for (const m of unseen) push(m, `hungarianInEnglish[${marked.indexOf(m)}]`, 'teaching', { marked: true });
    },
    /** A field that is always Hungarian. */
    hu(/** @type {unknown} */ s, /** @type {string} */ at, /** @type {StringKind} */ kind = 'answer', /** @type {{ en?: unknown, partial?: true }} */ extra = {}) {
      if (typeof s === 'string') push(bare(s), at, kind, { ...extra, shown: s.trim() });
    },
    /** English, perhaps with Hungarian words in it. */
    en(/** @type {unknown} */ s, /** @type {string} */ at) {
      if (typeof s !== 'string') return;
      unit?.english.push(s);
      push(accentedWords(s), at, 'teaching', { partial: true, english: s });
      // Marked sentences standing bare in this text, confirmed with it like quoted ones.
      const flat = s.replace(/\s+/g, ' ');
      for (const m of marked)
        if (flat.includes(m)) {
          push(m, at, 'teaching', { en: s, marked: true });
          unseen.delete(m);
        }
      // A quotation's translation is somewhere in the text around it.
      for (const q of quoted(s)) push(bare(q), at, 'teaching', { en: s, shown: q });
    },
    /**
     * Reads what belongs together (an exercise, a table row, a block): every Hungarian string read
     * in `read` is confirmed together with all the English read in it, so that no change to the
     * English leaves an old confirmation standing. Wrong options and word tiles are not included.
     * A `deep` unit also takes in the English of the units inside it (an exam text and its questions).
     */
    unit(/** @type {() => void} */ read, { deep = false } = {}) {
      const [from, outer] = [list.length, unit];
      const mine = { english: /** @type {string[]} */ ([]), deep };
      unit = mine;
      read();
      for (const s of list.slice(from))
        if (!s.partial && s.kind !== 'option') {
          const en = joinEnglish([s.en, ...mine.english]);
          if (en) s.en = en;
        }
      unit = outer;
      if (outer?.deep) outer.english.push(...mine.english);
    },
    /** Something shown with the unit's Hungarian that is not queued itself: the other half of a pair. */
    beside(/** @type {unknown} */ s) {
      if (typeof s === 'string') unit?.english.push(s);
    },
    /** A field whose language the file or a default gives. */
    text(/** @type {unknown} */ s, /** @type {unknown} */ lang, /** @type {string} */ at, /** @type {StringKind} */ kind = 'teaching', /** @type {unknown} */ en = undefined) {
      if (typeof s !== 'string') return;
      if (lang === 'hu') c.hu(s, at, kind, { en });
      else if (lang === 'en') c.en(s, at);
      else if (lang === 'quoted') {
        for (const [, q] of s.matchAll(QUOTED)) c.hu(q, at, 'teaching', { en: s });
        c.en(s.replace(QUOTED, ' '), at);
      } else throw new Error(`${file}: ${at}: say which language this is with \`lang\` (hu, en or quoted)`);
    },
    /** Choices, one language for the set. Those `right` says no to are wrong on purpose. */
    choices(/** @type {string[]} */ options, /** @type {unknown} */ lang, /** @type {string} */ at, /** @type {(i: number) => boolean} */ right) {
      options.forEach((o, i) => {
        const inUnit = unit;
        if (!right(i)) unit = null; // a wrong option's English belongs to nothing
        c.text(o, lang, `${at}[${i}]`, right(i) ? 'answer' : 'option');
        unit = inUnit;
      });
    }
  };
  return c;
}

/** Whether the blank finishes or starts a word (`Budapest___`, `___megy`), so that its answers are endings or prefixes, not words. */
export const attached = (/** @type {string} */ prompt) => /\p{L}___|___\p{L}/u.test(prompt);

/** The sentence a learner ends up with. `-en / -ban` fills two blanks. */
export function filled(/** @type {string} */ prompt, /** @type {string} */ answer) {
  const blanks = prompt.split('___');
  const parts = answer.split(' / ').length === blanks.length - 1 ? answer.split(' / ') : [answer];
  return blanks.reduce((done, next, i) => {
    const part = parts[i - 1] ?? '___';
    return done + joined(done, part, next) + next;
  });
}

/**
 * One exercise, exam item or placement item.
 * @param {ReturnType<typeof collector>} c
 * @param {{ type: string, payload: any, lang?: Record<string, string> }} item
 * @param {string} at
 */
export function exerciseStrings(c, item, at) {
  c.unit(() => readExercise(c, item, at));
}

/** @param {ReturnType<typeof collector>} c @param {{ type: string, payload: any, lang?: Record<string, string>, explanation?: string }} item @param {string} at */
function readExercise(c, { type, payload: p, lang = {}, explanation }, at) {
  const path = `${at}.payload`;
  c.en(explanation?.replaceAll('`', ''), `${at}.explanation`); // the marks are for the screen only
  c.en(p.translation, `${path}.translation`);
  c.en(p.hint, `${path}.hint`);
  if (type === 'fill_blank') {
    c.text(filled(p.prompt, p.answer), lang.prompt ?? 'hu', `${path}.prompt`, 'teaching', p.translation);
    if (!attached(p.prompt)) c.hu(p.answer, `${path}.answer`);
    (p.accept ?? []).forEach((/** @type {string} */ a, /** @type {number} */ i) => c.hu(a, `${path}.accept[${i}]`));
  } else if (type === 'dropdown') {
    // An English choice is not part of the Hungarian sentence.
    const sentence = (lang.options ?? 'hu') === 'hu' ? filled(p.prompt, p.correct) : p.prompt;
    c.text(sentence, lang.prompt ?? 'hu', `${path}.prompt`, 'teaching', p.translation);
    // `ház___` with the choices -ban and -ben: endings, not words.
    if (!attached(p.prompt)) c.choices(p.options, lang.options ?? 'hu', `${path}.options`, (i) => p.options[i] === p.correct);
  } else if (type === 'mcq') {
    c.text(p.prompt, lang.prompt, `${path}.prompt`);
    c.choices(p.options, lang.options, `${path}.options`, (i) => i === p.correctIndex);
  } else if (type === 'card_flip') {
    c.text(p.front, lang.prompt ?? 'hu', `${path}.front`, 'answer', p.back);
    c.en(p.back, `${path}.back`);
  } else if (type === 'sentence_build') {
    c.hu(p.answer, `${path}.answer`, 'answer', { en: p.translation });
    p.words.forEach((/** @type {string} */ w, /** @type {number} */ i) => c.hu(w, `${path}.words[${i}]`, 'answer', { partial: true }));
  } else if (type === 'transform') {
    c.en(p.instruction, `${path}.instruction`);
    c.text(p.prompt, lang.prompt ?? 'hu', `${path}.prompt`);
    c.hu(p.answer, `${path}.answer`);
  } else if (type === 'dialogue') {
    c.en(p.intro, `${path}.intro`);
    p.gaps.forEach((/** @type {any} */ g, /** @type {number} */ i) =>
      c.unit(() => {
        c.hu(dialogueSentence(g), `${path}.gaps[${i}]`, 'teaching');
        c.en(g.translation, `${path}.gaps[${i}].translation`);
      })
    );
  } else if (type === 'speaking') {
    c.hu(p.promptText, `${path}.promptText`, 'answer', { en: p.translation });
    c.hu(p.expected, `${path}.expected`, 'answer', { en: p.translation });
  } else if (type === 'listening') {
    c.hu(p.audioText, `${path}.audioText`, 'answer', { en: p.translation });
    c.hu(p.answer, `${path}.answer`);
    if (p.options) c.choices(p.options, lang.options ?? 'en', `${path}.options`, (i) => i === p.correctIndex);
  } else if (type === 'match') {
    c.text(p.prompt, lang.prompt ?? 'en', `${path}.prompt`);
    // Each answer is confirmed with its own partner, so that two that change places are seen.
    for (const [l, r] of p.pairs)
      c.unit(() => {
        c.beside(p.left[l]);
        c.beside(p.right[r]);
        c.text(p.left[l], lang.left, `${path}.left[${l}]`, 'answer');
        c.text(p.right[r], lang.right, `${path}.right[${r}]`, 'answer');
      });
    const paired = new Set(p.pairs.map((/** @type {number[]} */ pair) => pair[1]));
    p.right.forEach((/** @type {string} */ o, /** @type {number} */ i) => paired.has(i) || c.text(o, lang.right, `${path}.right[${i}]`, 'option'));
  } else {
    throw new Error(`${at}: content:qa does not know the exercise type "${type}" (content-strings.mjs)`);
  }
}

/** A `vocab:` front is Hungarian; a `grammar:` back is Hungarian, then an English note after a dash. */
export function srsStrings(/** @type {ReturnType<typeof collector>} */ c, /** @type {any} */ item, /** @type {string} */ at) {
  c.unit(() => readCard(c, item, at));
}

function readCard(/** @type {ReturnType<typeof collector>} */ c, /** @type {any} */ item, /** @type {string} */ at) {
  const { front, back } = item.payload;
  if (item.id.startsWith('vocab:')) {
    c.hu(front, `${at}.front`, 'answer', { en: back });
    c.en(back, `${at}.back`);
    return;
  }
  c.en(front, `${at}.front`);
  if (typeof back !== 'string') return;
  const [sentence, ...note] = back.split(' — ');
  c.text(sentence, item.lang?.back ?? 'hu', `${at}.back`);
  c.en(note.join(' '), `${at}.back`);
}

/** A lesson's teaching block. */
export function blockStrings(/** @type {ReturnType<typeof collector>} */ c, /** @type {any} */ block, /** @type {string} */ at) {
  c.unit(() => readBlock(c, block, at));
}

function readBlock(/** @type {ReturnType<typeof collector>} */ c, /** @type {any} */ block, /** @type {string} */ at) {
  const p = block.payload;
  if (block.type === 'example') {
    c.hu(p.hungarian, `${at}.hungarian`, 'teaching', { en: p.english });
    c.en(p.english, `${at}.english`);
  } else if (block.type === 'table') {
    (p.headers ?? []).forEach((/** @type {string} */ h) => c.en(h, `${at}.headers`));
    p.rows.forEach((/** @type {string[]} */ row, /** @type {number} */ r) =>
      // `lang` names each column's language. A row's English columns translate its Hungarian ones.
      c.unit(() => {
        // Two Hungarian columns are partners too (a person and its form).
        if (block.lang?.filter((/** @type {string} */ l) => l === 'hu').length > 1) row.forEach((cell) => c.beside(cell));
        row.forEach((cell, col) => c.text(cell, block.lang?.[col], `${at}.rows[${r}][${col}]`));
      })
    );
  } else {
    c.en(p.text, `${at}.text`);
  }
}
