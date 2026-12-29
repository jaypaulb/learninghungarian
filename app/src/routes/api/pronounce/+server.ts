import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { getDb } from '#lib/server/db/index.ts';
import { exercises } from '#lib/server/db/schema.ts';
import { pronunciationOn, saidOther, sentenceHint } from '#lib/server/pron/client.ts';
import { toWav } from '#lib/server/speech/audio.ts';
import { recordingForm, recordingIn, refuseLargeRecording } from '#lib/server/speech/recording.ts';

// Of this process: recordings being converted, or waiting for the service. One more gets no hint.
const MOST_AT_ONCE = 4;
let atOnce = 0;

const WORD = /^\p{L}{1,40}$/u;

/**
 * A hint on one sound: of a word (`word` and the `other` it is easily mixed up with), or of a speaking
 * exercise (`exerciseId`). Not a mark: nothing is stored, and the recording goes to services/pron alone.
 */
export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  if (!pronunciationOn()) throw error(404, 'Not switched on');
  refuseLargeRecording(request);
  const form = await recordingForm(locals.user.id, request, 'pronounce');
  const audio = recordingIn(form);
  const [word, other, exerciseId] = ['word', 'other', 'exerciseId'].map((name) => form.get(name));

  let text: string | undefined;
  if (typeof exerciseId === 'string') {
    const [ex] = await getDb().select().from(exercises).where(eq(exercises.id, exerciseId));
    if (!ex || ex.retiredAt || ex.type !== 'speaking') throw error(404, 'unknown speaking exercise');
    text = (ex.payload as { expected: string }).expected;
  } else if (typeof word !== 'string' || typeof other !== 'string' || !WORD.test(word) || !WORD.test(other)) {
    throw error(400, 'expected multipart { audio, word, other } or { audio, exerciseId }');
  }

  if (atOnce >= MOST_AT_ONCE) throw error(503, 'Busy');
  atOnce++;
  try {
    const wav = await toWav(audio);
    if (!wav) throw error(415, 'That is not a recording this page can read.');
    if (text !== undefined) return json(await sentenceHint(wav, text));
    return json({ other: await saidOther(wav, word as string, other as string) });
  } finally {
    atOnce--;
  }
};
