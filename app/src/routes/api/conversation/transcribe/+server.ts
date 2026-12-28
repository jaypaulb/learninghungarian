import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isSwitchedOff } from '$lib/features';
import { MAX_LEARNER_CHARS } from '$lib/conversation';
import { conversationAvailable, hasOpenSession } from '$lib/server/ai/conversation';
import { record, tooMany } from '$lib/server/auth/rate-limit';
import { toWav } from '$lib/server/speech/audio';
import { transcribe } from '$lib/server/speech/stt';

const MAX_AUDIO_BYTES = 2 * 1024 * 1024;

/** A spoken reply as text, for the learner to correct. Nothing is graded and nothing is kept. */
export const POST: RequestHandler = async ({ locals, request }) => {
  if (isSwitchedOff('/speak')) throw error(404, 'Not found');
  if (!locals.user) throw error(401, 'Not signed in');
  // Before the body is read. The allowance is the multipart wrapping.
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (!(length <= MAX_AUDIO_BYTES + 4096)) throw error(413, 'The recording is too large.');
  if (!(await conversationAvailable()) || !(await hasOpenSession(locals.user.id))) {
    throw error(409, 'There is no conversation to use a recording in.');
  }

  const key = `transcribe:${locals.user.id}`;
  if (tooMany(key, 20, 60_000)) throw error(429, 'Too many recordings. Wait a minute and try again.');
  record(key);

  const form = await request.formData().catch(() => null);
  const audio = form?.get('audio');
  if (!(audio instanceof Blob)) throw error(400, 'expected multipart { audio }');
  if (audio.size === 0 || audio.size > MAX_AUDIO_BYTES) throw error(400, 'audio must be 1 byte - 2MB');
  const wav = await toWav(audio);
  if (!wav) throw error(415, 'That is not a recording this page can read.');

  const mock = form?.get('mockTranscript');
  const result = await transcribe(wav, typeof mock === 'string' ? mock : undefined).catch((e) => {
    console.error('speech error:', e);
    throw error(503, 'Speech recognition is unavailable right now. Type your reply instead.');
  });
  return json({ transcript: result.transcript.slice(0, MAX_LEARNER_CHARS) });
};
