/** A spoken reply as text, for the learner to correct. Nothing is graded and the recording is not kept. */
import { error, isHttpError } from '@sveltejs/kit';
import { MAX_LEARNER_CHARS } from '$lib/conversation';
import { record, tooMany } from '$lib/server/auth/rate-limit';
import { DailySpeechLimit, transcribe } from './stt';

const MAX_AUDIO_BYTES = 2 * 1024 * 1024;

/** Before the body is read, and before anything else is looked up. The allowance is the multipart wrapping. */
export function refuseLargeRecording(request: Request) {
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (!(length <= MAX_AUDIO_BYTES + 4096)) throw error(413, 'The recording is too large.');
}

/** Only call this once the caller has something open that can use the text. */
export async function recordingForm(userId: string, request: Request, use = 'transcribe') {
  const key = `${use}:${userId}`;
  if (tooMany(key, 20, 60_000)) throw error(429, 'Too many recordings. Wait a minute and try again.');
  record(key);

  const form = await request.formData().catch(() => null);
  if (!form) throw error(400, 'expected multipart { audio }');
  return form;
}

export function recordingIn(form: FormData): Blob {
  const audio = form.get('audio');
  if (!(audio instanceof Blob)) throw error(400, 'expected multipart { audio }');
  if (audio.size === 0 || audio.size > MAX_AUDIO_BYTES) throw error(400, 'audio must be 1 byte - 2MB');
  return audio;
}

export async function checkRecording(userId: string, form: FormData, lesson = false) {
  const audio = recordingIn(form);
  const mock = form.get('mockTranscript');
  return transcribe(userId, audio, typeof mock === 'string' ? mock : undefined, lesson).catch((e) => {
    if (e instanceof DailySpeechLimit) {
      const message = "You have used today's speech checking. It comes back tomorrow.";
      throw error(429, lesson ? message : message + ' Type your reply instead.');
    }
    if (isHttpError(e, 415)) throw e;
    throw error(503, lesson ? 'Speech checking is unavailable right now.' : 'Speech recognition is unavailable right now. Type your reply instead.');
  });
}

export async function readRecording(userId: string, request: Request): Promise<string> {
  const result = await checkRecording(userId, await recordingForm(userId, request));
  return result.transcript.slice(0, MAX_LEARNER_CHARS);
}
