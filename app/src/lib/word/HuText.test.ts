import { render } from 'svelte/server';
import { readable } from 'svelte/store';
import { describe, expect, it, vi } from 'vitest';
import HuText from './HuText.svelte';

vi.mock('$app/stores', () => ({ page: readable({ data: { dictionary: true } }) }));
vi.mock('$app/navigation', () => ({ beforeNavigate: () => {} }));

const text = 'A korona 1978 óta van itt.';
/** The pieces that are marked while this stretch of the text is being said. */
const marked = (spoken?: [number, number]) =>
  [...render(HuText, { props: { text, spoken } }).body.matchAll(/<span[^>]*data-speaking[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);

describe('the word that is being said', () => {
  it('is marked also when it is a number, which is no word to tap', () => {
    const at = text.indexOf('1978');
    expect(marked([at, at + 4])).toEqual(['1978']);
    const { body } = render(HuText, { props: { text, spoken: [at, at + 4] } });
    expect(body).not.toContain(`data-at="${at}"`);
  });

  it('marks a word as before, and nothing when nothing is being said', () => {
    expect(marked([2, 8])).toEqual(['korona']);
    expect(marked()).toEqual([]);
  });
});
