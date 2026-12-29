import { describe, expect, it } from 'vitest';
import { savedTake, takeOf } from './take';

const CLIP = `f/${'a'.repeat(20)}.mp3`;
const bytes = new TextEncoder().encode('the take that was timed');
/** A cache that holds these files. */
const cache = (files: Record<string, string>) =>
  ({
    keys: async () => Object.keys(files).map((url) => ({ url })),
    match: async ({ url }: { url: string }) => new Response(files[url])
  }) as unknown as Cache;

describe('savedTake', () => {
  it('gives a saved file, from whichever host, only if it is the take asked for', async () => {
    const path = `/audio/take/${await takeOf(bytes)}/${CLIP}`;
    const other = `https://site.example.com/audio/m/${'a'.repeat(20)}.mp3`;
    const saved = `https://files.example.com/audio/${CLIP}`;
    expect(await (await savedTake(cache({ [other]: 'x', [saved]: 'the take that was timed' }), path))?.text()).toBe('the take that was timed');
    expect(await savedTake(cache({ [saved]: 'an older take' }), path)).toBeUndefined();
    expect(await savedTake(cache({}), path)).toBeUndefined();
  });
});
