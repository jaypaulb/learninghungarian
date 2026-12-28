// Shared with the browser (Dialogue.svelte), so nothing from Node here.

/**
 * A dialogue line with its gap filled. The page shows a box between the halves, so the files often
 * leave out the spaces around it. A one-letter answer is an ending (`almá` + `t`), except the words
 * `a` and `s`.
 * @param {{ before: string, answer: string, after: string }} gap
 */
export function dialogueSentence({ before, answer, after }) {
  const ending = /^(?![as])\p{Ll}$/u.test(answer);
  const start = ending || !before || /[\s-]$/.test(before) ? before : `${before} `;
  return `${start}${answer}${/^[^\s.,!?;:-]/.test(after) ? ` ${after}` : after}`;
}
