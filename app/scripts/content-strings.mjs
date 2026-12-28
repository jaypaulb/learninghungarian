// Picks the Hungarian out of content files for `content:qa`. A content type's `hungarianStrings(docs)`
// is built from these. Much of the text is English with Hungarian in it, so the rule is:
// a field that is always Hungarian is taken whole; English text gives only its words with an
// accented letter (which catches a wrong accent, not a word that lost all of them).

/**
 * @typedef {'teaching' | 'answer' | 'option'} StringKind
 * @typedef {{ text: string, file: string, at: string, kind: StringKind }} HungarianString
 *   `text` is only the Hungarian: English notes in brackets are already cut.
 * @typedef {{ file: string, at: string, type: string, id?: string, payload: any }} ContentItem
 *   an exercise, an exam or placement item, an `example` block or an `srs` item
 */

const ACCENTED = /[áéíóöőúüű]/i;
// Words no Hungarian sentence has. Not `a`, `is` or `on`, which are Hungarian too.
const ENGLISH = /(?<![\p{L}'-])(the|are|you|your|I|I'm|to|of|and|in|they|my|what|which|who|how|does|was|were|will|with|have|has|means?|like|sounds|Hungarian|English|why|because|but|past|tense|question|reading|read)(?![\p{L}-])/iu;

/** Without the English notes in brackets. */
const bare = (/** @type {string} */ s) => s.replace(/\([^()]*\)/g, ' ').replace(/\s+/g, ' ').trim();

/** The words of English text that can only be Hungarian. Suffixes (`-ban`) and single letters are left out. */
const accentedWords = (/** @type {string} */ s) =>
  [...s.matchAll(/(?<![-\p{L}])\p{L}{2,}(?:-\p{L}+)*/gu)]
    .map((m) => m[0])
    .filter((w) => ACCENTED.test(w))
    .join(' ');

export function collector(/** @type {string} */ file) {
  const list = /** @type {HungarianString[]} */ ([]);
  const push = (/** @type {string} */ text, /** @type {string} */ at, /** @type {StringKind} */ kind) => {
    if (text) list.push({ text, file, at, kind });
  };
  const c = {
    list,
    /** A field that is always Hungarian. */
    hu(/** @type {unknown} */ s, /** @type {string} */ at, /** @type {StringKind} */ kind = 'answer') {
      if (typeof s === 'string') push(bare(s), at, kind);
    },
    /** English, perhaps with Hungarian words in it. */
    en(/** @type {unknown} */ s, /** @type {string} */ at) {
      if (typeof s === 'string') push(accentedWords(s), at, 'teaching');
    },
    /** A sentence that is Hungarian in one exercise and English in the next. */
    either(/** @type {unknown} */ s, /** @type {string} */ at, /** @type {StringKind} */ kind = 'teaching') {
      if (typeof s !== 'string') return;
      if (ENGLISH.test(bare(s))) c.en(s, at);
      else c.hu(s, at, kind);
    },
    /** A list of choices is Hungarian if any of them has an accent and none of it reads as English. */
    choices(/** @type {string[]} */ options, /** @type {string} */ at, /** @type {number} */ right = -1) {
      const hungarian = options.some((o) => !ENGLISH.test(o) && ACCENTED.test(bare(o)));
      options.forEach((o, i) => {
        if (ENGLISH.test(bare(o)) || !hungarian) c.en(o, `${at}[${i}]`);
        else c.hu(o, `${at}[${i}]`, i === right ? 'answer' : 'option');
      });
    }
  };
  return c;
}

/** Whether the blank finishes a word (`Budapest___`), so that its answers are endings, not words. */
const attached = (/** @type {string} */ prompt) => /\p{L}___/u.test(prompt);

/** The sentence a learner ends up with. `-en / -ban` fills two blanks. */
function filled(/** @type {string} */ prompt, /** @type {string} */ answer) {
  const blanks = prompt.split('___');
  const parts = answer.split(' / ').length === blanks.length - 1 ? answer.split(' / ') : [answer];
  return blanks.reduce((done, next, i) => {
    const part = parts[i - 1] ?? '___';
    // `-` or `—` alone means no ending.
    return done + (/\p{L}$/u.test(done) ? part.replace(/^[-—]/, '') : part) + next;
  });
}

/**
 * One exercise, exam item or placement item.
 * @param {ReturnType<typeof collector>} c
 * @param {{ type: string, payload: any }} item
 * @param {string} at
 */
export function exerciseStrings(c, { type, payload: p }, at) {
  const path = `${at}.payload`;
  c.en(p.translation, `${path}.translation`);
  c.en(p.hint, `${path}.hint`);
  if (type === 'fill_blank') {
    c.either(filled(p.prompt, p.answer), `${path}.prompt`);
    if (!attached(p.prompt)) c.hu(p.answer, `${path}.answer`);
    (p.accept ?? []).forEach((/** @type {string} */ a, /** @type {number} */ i) => c.hu(a, `${path}.accept[${i}]`));
  } else if (type === 'dropdown') {
    c.either(filled(p.prompt, p.correct), `${path}.prompt`);
    // `ház___` with the choices -ban and -ben: endings, not words.
    if (!attached(p.prompt)) c.choices(p.options, `${path}.options`, p.options.indexOf(p.correct));
  } else if (type === 'mcq') {
    // The questions are mostly English that quotes Hungarian.
    c.en(p.prompt, `${path}.prompt`);
    c.choices(p.options, `${path}.options`, p.correctIndex);
  } else if (type === 'card_flip') {
    c.either(p.front, `${path}.front`, 'answer');
    c.en(p.back, `${path}.back`);
  } else if (type === 'sentence_build') {
    c.hu(p.answer, `${path}.answer`);
    p.words.forEach((/** @type {string} */ w, /** @type {number} */ i) => c.hu(w, `${path}.words[${i}]`));
  } else if (type === 'transform') {
    c.en(p.instruction, `${path}.instruction`);
    c.either(p.prompt, `${path}.prompt`);
    c.hu(p.answer, `${path}.answer`);
  } else if (type === 'dialogue') {
    c.en(p.intro, `${path}.intro`);
    p.gaps.forEach((/** @type {any} */ g, /** @type {number} */ i) => {
      // The page shows a box between the halves, so the files often leave out the spaces around it.
      // A one-letter answer is an ending (`almá` + `t`), except the words `a` and `s`.
      const ending = /^(?![as])\p{Ll}$/u.test(g.answer);
      const before = ending || !g.before || /[\s-]$/.test(g.before) ? g.before : `${g.before} `;
      const after = /^[^\s.,!?;:-]/.test(g.after) ? ` ${g.after}` : g.after;
      c.either(`${before}${g.answer}${after}`, `${path}.gaps[${i}]`);
      c.en(g.translation, `${path}.gaps[${i}].translation`);
    });
  } else if (type === 'speaking') {
    c.hu(p.promptText, `${path}.promptText`);
    c.hu(p.expected, `${path}.expected`);
  } else if (type === 'listening') {
    c.hu(p.audioText, `${path}.audioText`);
    c.hu(p.answer, `${path}.answer`);
    if (p.options) c.choices(p.options, `${path}.options`, p.correctIndex);
  } else if (type === 'match') {
    c.either(p.prompt, `${path}.prompt`);
    c.choices(p.left, `${path}.left`);
    c.choices(p.right, `${path}.right`);
  } else {
    throw new Error(`${at}: content:qa does not know the exercise type "${type}" (content-strings.mjs)`);
  }
}

/** A `vocab:` front is Hungarian; a `grammar:` back is Hungarian, then an English note after a dash. */
export function srsStrings(/** @type {ReturnType<typeof collector>} */ c, /** @type {any} */ item, /** @type {string} */ at) {
  const { front, back } = item.payload;
  if (item.id.startsWith('vocab:')) {
    c.hu(front, `${at}.front`);
    c.en(back, `${at}.back`);
    return;
  }
  c.en(front, `${at}.front`);
  if (typeof back !== 'string') return;
  const [sentence, ...note] = back.split(' — ');
  c.either(sentence, `${at}.back`);
  c.en(note.join(' '), `${at}.back`);
}

/** A lesson's teaching block. */
export function blockStrings(/** @type {ReturnType<typeof collector>} */ c, /** @type {any} */ block, /** @type {string} */ at) {
  const p = block.payload;
  if (block.type === 'example') {
    c.hu(p.hungarian, `${at}.hungarian`, 'teaching');
    c.en(p.english, `${at}.english`);
  } else if (block.type === 'table') {
    (p.headers ?? []).forEach((/** @type {string} */ h) => c.en(h, `${at}.headers`));
    p.rows.forEach((/** @type {string[]} */ row, /** @type {number} */ r) =>
      row.forEach((cell, col) => {
        const where = `${at}.rows[${r}][${col}]`;
        if (p.audioColumns?.includes(col)) c.hu(cell, where, 'teaching');
        else c.en(cell, where);
      })
    );
  } else {
    c.en(p.text, `${at}.text`);
  }
}
