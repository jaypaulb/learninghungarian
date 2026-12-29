import { describe, it, expect } from 'vitest';
// plain-JS module shared with the scripts
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { audioId, audioUrlFor, collectAudio, collectAudioStrings, textParts } from '../../../../scripts/audio-lib.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { loadManifest, requireAudio, verifyManifest } from '../../../../scripts/audio-manifest.mjs';

type Manifest = Record<string, { bundle: string; files: { bundle?: string }[] }>;

describe('audio pipeline', () => {
  it('audioId is deterministic and trimmed', () => {
    expect(audioId('szia')).toBe(audioId('  szia ')); // trimmed
    expect(audioId('szia')).not.toBe(audioId('szió'));
    expect(audioUrlFor('szia')).toBe(`/audio/f/${audioId('szia')}.mp3`);
  });

  it('cuts a long text at blank lines only, and keeps every word', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((x) => `${x.repeat(8)}.\n${x}.`); // 12 characters each
    expect(textParts(`${a}\n\n${b}`, 26)).toEqual([`${a}\n\n${b}`]); // exactly the limit
    expect(textParts(`${a}\n\n${b}\n \n${c}`, 26)).toEqual([`${a}\n\n${b}`, c]);
    expect(textParts(`${a}\n\n${b}`, 25)).toEqual([a, b]);
    expect(textParts(`${a}\n\n${b}`, 5)).toEqual([a, b]); // a paragraph over the limit stays whole
    expect(textParts('egy,\n\nkettő.”\n\nhárom', 5)).toEqual(['egy,\n\nkettő.”', 'három']); // not inside a sentence
    expect(textParts('A.\r\n\r\nB. ', 10)).toEqual(['A.\r\n\r\nB. ']); // within the limit: byte for byte
    expect(() => textParts('a'.repeat(5001))).toThrow('at most 5,000');
  });

  const texts = collectAudioStrings('content');
  it('collects Hungarian strings only: examples, vocab fronts, card fronts, listening audioText', () => {
    expect(texts).toContain('nyolc'); // vocab front + listening
    expect(texts).toContain('Szia! Anna vagyok. Angol vagyok, és tanár vagyok.'); // example
    expect(texts).toContain('a házban'); // listening audioText
    expect(texts).toContain('gyógytornász'); // table cell in an audioColumns column
    expect(texts).not.toContain('physiotherapist'); // other table columns stay silent
    // grammar fronts are English prompts — never synthesized
    expect(texts.find((t: string) => t.includes('How many?'))).toBeUndefined();
    expect(texts.find((t: string) => t.includes('in the house /'))).toBeUndefined();
  });

  const audio = collectAudio('content');
  it('every collected string has its voices in the manifest', () => {
    const manifest = loadManifest();
    for (const { text, voices } of audio) {
      expect(() => requireAudio(manifest, text, voices, 'test')).not.toThrow();
    }
  });

  it('the committed clips match the manifest, and none is unlisted', () => {
    const committed = Object.fromEntries(
      Object.entries(loadManifest() as Manifest)
        .map(([id, e]) => [id, { ...e, files: e.files.filter((f) => (f.bundle ?? e.bundle) === 'in-git') }] as const)
        .filter(([, e]) => e.files.length)
    );
    // clips of pulled bundles may be on disk: they are npm run audio:verify's job
    expect(verifyManifest(committed as any).filter((p: string) => !p.endsWith('no manifest entry'))).toEqual([]);
  });

  it('keeps single-voice strings single unless another type pairs them', () => {
    const type = (voices: string, ...texts: string[]) => ({
      discover: () => null,
      audioStrings: () => texts.map((text) => ({ text, voices }))
    });
    expect(collectAudio('content', [type('single', 'b', 'a '), type('paired', 'a')] as any)).toEqual([
      { text: 'a', voices: 'paired' },
      { text: 'b', voices: 'single' }
    ]);
    // the woman and the man each say it once: two clips, and no pair, whose `f` would be the voice of `n` again
    expect(collectAudio('content', [type('male', 'a'), type('single', 'a')] as any)).toEqual([{ text: 'a', voices: 'male' }, { text: 'a', voices: 'single' }]);
    expect(collectAudio('content', [type('male', 'a'), type('single', 'a'), type('paired', 'a')] as any)).toEqual([{ text: 'a', voices: 'paired' }]);
  });
});
