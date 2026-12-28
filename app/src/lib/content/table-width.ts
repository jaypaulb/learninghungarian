/** Room for a table on the page, in px, measured at 390 px wide and from 768 px up (`max-w-3xl` in its card). */
const PHONE = 326;
const DESKTOP = 656;
const AUDIO = 44; // the button and its gap
const PADDING = 16;

const letters = (word: string) =>
  [...word].reduce((sum, ch) => sum + (/[iljtfrIíJ.,:;!'’()/|-]/.test(ch) ? 4 : /[mwMW—]/.test(ch) ? 12.3 : 8), 0);
// The browser breaks a line at a space and after a dash or slash, but not inside an ending (Endings.svelte).
const longest = (text: string) => Math.max(...text.split(/\s+|(?<=[–—/])|(?<=\p{L}-)(?=\p{L})/u).map(letters));

/**
 * Where a table is too wide to fit, and is shown as cards: everywhere, below 768 px, or nowhere.
 * shortcut: a guess from the letters, right for every table of 2026-12-28; a wrong one scrolls or gets cards it did not need.
 */
export function cardsWhen(t: { headers: string[]; rows: string[][]; audioColumns?: number[] }): 'always' | 'phone' | null {
  const width = t.headers.reduce((sum, header, c) => {
    const audio = t.audioColumns?.includes(c) ? AUDIO : 0;
    return sum + PADDING + Math.max(longest(header) * 1.04, ...t.rows.map((row) => longest(row[c]) + audio));
  }, 0);
  return width > DESKTOP ? 'always' : width > PHONE ? 'phone' : null;
}
