// The ElevenLabs voices and models: the one place that names them, for the clips made before a
// release (audio-synth.mjs) and for the replies spoken at run time (src/lib/server/speech/tts.ts).

/** The voices. `f` and `m` are the paired default voices;
 *  `n` is single-voice audio, which is never swapped; the numbered ones speak only the sound pairs.
 *  Dialogues have the key `d`. */
export const VOICES = {
  f: { name: 'Vica', id: '6nzWVLaMJ6ggJVvvtJdE' },
  m: { name: 'Miklós', id: 'pR6i7DmuS63EfPdRsvQZ' },
  n: { name: 'Vica', id: '6nzWVLaMJ6ggJVvvtJdE' },
  f2: { name: 'Noémi', id: '3w3wekuD5gl2p2VY6XPZ' },
  m2: { name: 'Csaba', id: 'TCjj4QxGBFJeq0ODYm1f' },
  f3: { name: 'Zsófia', id: 'LHd1o0sXDSOHnsdcjLbM' },
  m3: { name: 'Attila', id: '3DRcczmb3qwp5aVD9M9E' }
};

/** Course audio. */
export const MODEL = 'eleven_v3';
/** Replies spoken while someone waits. Why this one: docs/ai-routing.md, "Spoken replies". */
export const REPLY_MODEL = 'eleven_v4_turbo';

/** Checked before the key goes near a header: Node's error for a bad header value prints the value. */
export const validKey = (/** @type {string} */ key) => /^[\x21-\x7e]+$/.test(key);

/** One text in one voice: the path below /v1/ and the body to POST. */
export const speechRequest = (/** @type {string} */ voiceId, /** @type {string} */ text, model = MODEL) => ({
  path: `text-to-speech/${voiceId}?output_format=mp3_44100_128`,
  // stability 1.0 = "Robust": most consistent pronunciation for teaching material
  body: JSON.stringify({ text, model_id: model, language_code: 'hu', voice_settings: { stability: 1.0 } })
});

/** Same transcription settings for course clips and learner recordings. */
export function scribe(/** @type {string} */ key, /** @type {Blob} */ audio, /** @type {string} */ filename) {
  const form = new FormData();
  form.append('file', audio, filename);
  form.append('model_id', 'scribe_v3');
  form.append('language_code', 'hu');
  form.append('tag_audio_events', 'false');
  // no redirects: fetch would take the key along to another host
  return fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': key }, redirect: 'error', signal: AbortSignal.timeout(60_000), body: form });
}
