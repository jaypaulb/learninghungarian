// What the story reader works out from a story's text and its tokens. No state, no browser.
import type { StoryToken } from './story';

/** A gloss as the key of a meaning: one line, lower case, single spaces. */
export const senseKey = (gloss: string) => gloss.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

/** The token's word as the dictionary spells it: `meg` is `meg-` as a verb prefix. */
export const headword = ({ lemma, pos }: StoryToken) => (pos === 'prefix' ? `${lemma!.replace(/-$/, '')}-` : lemma!);

/** What meetings are counted by: the word and its meaning here. Names and sounds are not counted. */
export const wordKey = (token: StoryToken) =>
  token.lemma && !token.name && !token.sound ? `${headword(token)}|${senseKey(token.g)}` : null;

export type Mode = 'interlinear' | 'tap';
/** English under every word helps a beginner, and gets in the way of fluent reading later. */
export const defaultMode = (level: string): Mode => (level.startsWith('A') ? 'interlinear' : 'tap');

/** A token with the punctuation that touches it, and where it starts in the sentence. */
export type Block = { token: StoryToken; at: number; before: string; after: string };

export function blocksOf(hu: string, tokens: StoryToken[]): Block[] {
  const blocks: Block[] = [];
  let end = 0;
  for (const token of tokens) {
    const at = hu.indexOf(token.t, end);
    const gap = hu.slice(end, at);
    // Up to the first space it belongs to the word before: „Igen” – mondja.
    const space = blocks.length ? gap.search(/\s/) : 0;
    if (blocks.length) blocks[blocks.length - 1].after = space < 0 ? gap : gap.slice(0, space);
    blocks.push({ token, at, before: space < 0 ? '' : gap.slice(space).trim(), after: '' });
    end = at + token.t.length;
  }
  if (blocks.length) blocks[blocks.length - 1].after = hu.slice(end).trim();
  return blocks;
}

const PARAGRAPH = 5;

/** Pictures always start paragraphs. Author marks replace the dialogue and length guesses. */
export function paragraphsOf<T extends { hu: string; speaker: string | null; image?: unknown; paragraph?: boolean }>(sentences: T[]): T[][] {
  const marked = sentences.some((s) => s.paragraph);
  const paragraphs: T[][] = [];
  const spoken = (s: T) => /^[–—]/.test(s.hu);
  for (const s of sentences) {
    const last = paragraphs.at(-1);
    const joins = marked
      ? !s.paragraph
      : last && last[0].speaker === s.speaker && !spoken(last[0]) && !spoken(s) && (s.speaker || last.length < PARAGRAPH);
    if (last && !s.image && joins) last.push(s);
    else paragraphs.push([s]);
  }
  return paragraphs;
}

/**
 * How much of a sentence's start tap mode leaves out: its opening dash, where it carries on the speech
 * of the sentence before it in the paragraph. That it is the same speech is the author's mark, never a
 * guess: only a marked story has a dash inside a paragraph. After the narrator's words the dash stays,
 * because there it opens the speech again.
 */
export function repeatedDash<T extends { hu: string; speaker: string | null; paragraph?: boolean }>(s: T, before?: T): number {
  const dash = /^[–—]\s+/.exec(s.hu)?.[0].length ?? 0;
  if (!dash || !before || s.paragraph || s.speaker !== before.speaker) return 0;
  // Each dash goes from the narrator to the speech or back, so an odd number leaves the speech open.
  const dashes = before.hu.match(/(?<!\S)[–—](?![\p{L}\p{N}])/gu)?.length ?? 0;
  return dashes % 2 ? dash : 0;
}
