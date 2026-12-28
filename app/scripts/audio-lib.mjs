// Shared audio-pipeline helpers: string discovery + deterministic URLs.
// Used by generate-audio.mjs (synthesis) and import-content.js (enrichment).
import { createHash } from 'node:crypto';
import { contentTypes } from './content-types.mjs';
import { VOICES } from './voices.mjs';

// One file per voice and text: static/audio/<voice>/<id>.mp3. The id is the hash of
// the text, so it is the same in every voice and the client can swap f<->m in a URL.
/** Everyone who speaks the words of a sound pair. Not `n`: that is the speaker of `f`. */
export const PAIR_VOICES = ['f', 'm', 'f2', 'm2', 'f3', 'm3'];
/**
 * Which clips a text gets. paired: the f and m voices; single: the n voice only; male: the m voice only,
 * never swapped; dialogue: one clip in both voices, under the key `d`, never swapped; every: all of PAIR_VOICES.
 * @typedef {'paired' | 'single' | 'male' | 'dialogue' | 'every'} VoiceKind
 */
/** Every registered voice key: the above, dialogues, and recordings from Wikimedia Commons (commons-audio.mjs). */
export const VOICE_KEYS = [...Object.keys(VOICES), 'd', 'commons'];

/** @param {string} text */
export function audioId(text) {
  return createHash('sha1').update(text.trim()).digest('hex').slice(0, 20);
}

/** A dialogue's lines without their dashes: the woman (f) says the first, then the two take turns. */
export const dialogueLines = (/** @type {string} */ text) =>
  text.trim().split('\n').map((line, i) => ({ text: line.replace(/^– /, ''), voice: /** @type {'f' | 'm'} */ (i % 2 ? 'm' : 'f') }));

/**
 * A one-voice text as the parts it is bought in, cut at blank lines after the end of a sentence. ElevenLabs
 * takes 5,000 characters for eleven_v3, but takes of 3,500 turned to nonsense after the middle.
 * A text within the limit is sent exactly as it is written.
 * @param {string} text
 */
export function textParts(text, limit = 1000) {
  if (text.length <= limit) return [text];
  /** @type {string[]} */
  const parts = [];
  for (const paragraph of text.trim().split(/(?<=[.!?…][”"’»)]*)\s*\n\s*\n\s*/)) {
    const longer = `${parts.at(-1)}\n\n${paragraph}`;
    if (parts.length && longer.length <= limit) parts[parts.length - 1] = longer;
    else parts.push(paragraph);
  }
  const long = parts.find((p) => p.length > 5000);
  if (long) throw new Error(`ElevenLabs takes at most 5,000 characters at once: put a blank line between sentences in "${long.slice(0, 60)}…"`);
  return parts;
}

/** @param {string} text */
export function audioUrlFor(text, voice = 'f') {
  if (!VOICE_KEYS.includes(voice)) throw new Error(`unknown voice "${voice}"`);
  return `/audio/${voice}/${audioId(text)}.mp3`; // for `f` the client may swap to /m/
}

/**
 * Whether `needed` more characters keep the month's use within `share` of the allowance.
 * @param {{ character_count?: number, character_limit?: number, next_character_count_reset_unix?: number }} subscription
 *   the answer of GET /v1/user/subscription
 * @param {number} needed
 * @param {number} share
 */
export function quotaCheck(subscription, needed, share) {
  const { character_count: used, character_limit: limit, next_character_count_reset_unix: reset } = subscription;
  if (!Number.isFinite(used) || !Number.isFinite(limit)) throw new Error('ElevenLabs did not report the allowance');
  if (!(share > 0 && share <= 1)) throw new Error(`AUDIO_QUOTA_SHARE must be above 0 and at most 1, not ${share}`);
  const u = /** @type {number} */ (used);
  const l = /** @type {number} */ (limit);
  const ceiling = Math.floor(share * l);
  const resets = reset ? `, resets ${new Date(reset * 1000).toISOString().slice(0, 10)}` : '';
  return {
    ok: u + needed <= ceiling,
    summary: `Allowance: ${u} of ${l} characters used, ${l - u} left${resets}. This run: ${needed}, making ${u + needed}. Ceiling (${share}): ${ceiling}.`
  };
}

/**
 * Every Hungarian string that needs audio, as each content type reports it, once for each kind it is wanted in.
 * A string wanted by `every` voice anywhere is only that; else one wanted `paired` anywhere is only paired. One wanted
 * `single` and `male` stays both: a pair would buy `f`, the voice of `n` again. Drafts are included.
 * @param {string} contentDir
 * @returns {import('./content-types.mjs').AudioString[]}
 */
export function collectAudio(contentDir, types = contentTypes) {
  /** @type {Map<string, Set<VoiceKind>>} */
  const found = new Map();
  for (const type of types) {
    for (const { text, voices } of type.audioStrings(type.discover(contentDir, { includeDrafts: true }))) {
      const key = text.trim();
      found.set(key, (found.get(key) ?? new Set()).add(voices));
    }
  }
  return [...found.keys()].sort().flatMap((text) => {
    const kinds = /** @type {Set<VoiceKind>} */ (found.get(text));
    const widest = /** @type {const} */ (['every', 'paired']).find((kind) => kinds.has(kind));
    return (widest ? [widest] : [...kinds].sort()).map((voices) => ({ text, voices }));
  });
}

/** @param {string} contentDir */
export function collectAudioStrings(contentDir) {
  return [...new Set(collectAudio(contentDir).map((a) => a.text))];
}
