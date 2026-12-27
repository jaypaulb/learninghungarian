// Shared audio-pipeline helpers: string discovery + deterministic URLs.
// Used by generate-audio.mjs (synthesis) and import-content.js (enrichment).
import { createHash } from 'node:crypto';
import { contentTypes } from './content-types.mjs';

// Two ElevenLabs voices (eleven_v3), one file per voice under static/audio/<f|m>/.
// The id is voice-independent so the client can swap f<->m in a URL.
export const VOICES = {
  f: { name: 'Vica', id: '6nzWVLaMJ6ggJVvvtJdE' },
  m: { name: 'Miklós', id: 'pR6i7DmuS63EfPdRsvQZ' }
};
export const MODEL = 'eleven_v3';

/** @param {string} text */
export function audioId(text) {
  return createHash('sha1').update(text.trim()).digest('hex').slice(0, 20);
}

/** @param {string} text */
export function audioUrlFor(text) {
  return `/audio/f/${audioId(text)}.mp3`; // default (female) voice; the client swaps to /m/
}

/**
 * Every Hungarian string that needs audio, once each, as each content type reports it.
 * A string wanted `paired` anywhere is paired. Drafts are included.
 * @param {string} contentDir
 * @returns {import('./content-types.mjs').AudioString[]}
 */
export function collectAudio(contentDir, types = contentTypes) {
  /** @type {Map<string, 'paired' | 'single'>} */
  const found = new Map();
  for (const type of types) {
    for (const { text, voices } of type.audioStrings(type.discover(contentDir, { includeDrafts: true }))) {
      const key = text.trim();
      if (found.get(key) !== 'paired') found.set(key, voices);
    }
  }
  return [...found.keys()].sort().map((text) => ({ text, voices: /** @type {'paired' | 'single'} */ (found.get(text)) }));
}

/** @param {string} contentDir */
export function collectAudioStrings(contentDir) {
  return collectAudio(contentDir).map((a) => a.text);
}
