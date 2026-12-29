import { render } from 'svelte/server';
import { readable } from 'svelte/store';
import { describe, expect, it, vi } from 'vitest';
import Reader from './Reader.svelte';

vi.mock('$app/stores', () => ({ page: readable({ data: {}, url: new URL('http://localhost/read/x') }) }));
vi.mock('$app/navigation', () => ({ beforeNavigate: () => {}, afterNavigate: () => {}, goto: () => {}, invalidateAll: () => {} }));
// The player stands before the text, so what it says here is what the text is rendered with.
vi.mock('./StoryPlayer.svelte', () => ({
  default: (_: unknown, props: { audio: { current: number; word: number } }) => {
    props.audio.current = 1;
    props.audio.word = 0;
  },
  silent: () => ({ current: -1, playing: false, word: -1, failed: {}, heard: {} })
}));

const sentence = (sid: string, hu: string, words: string[], paragraph: boolean) => ({
  sid,
  hu,
  en: 'x',
  speaker: null,
  paragraph,
  tokens: words.map((t) => ({ t, g: 'x' })),
  audioUrl: '/audio/f/x.mp3',
  image: null
});
const story = {
  id: 'x',
  title: 'X',
  level: 'B1', // plain text
  series: undefined as never,
  notes: [],
  next: null,
  sentences: [
    sentence('s1', '– Jó napot, – mondta –, kérek egy kávét.', ['Jó', 'napot', 'mondta', 'kérek', 'egy', 'kávét'], true),
    sentence('s2', '– Köszönöm szépen!', ['Köszönöm', 'szépen'], false)
  ]
};

describe('the plain text of a line whose repeated dash is left out', () => {
  it('outlines the first word when its time has come', () => {
    const { body } = render(Reader, { props: { story, words: {}, progress: null, signedIn: false } });
    const marked = [...body.matchAll(/<span[^>]*data-speaking[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
    expect(marked).toEqual(['Köszönöm']);
  });
});
