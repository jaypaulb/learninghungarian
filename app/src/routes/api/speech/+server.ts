import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDb } from '#lib/server/db/index.ts';
import { exercises } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { checkRecording, recordingForm, refuseLargeRecording } from '#lib/server/speech/recording.ts';
import { classifyAnswer } from '#lib/engine/validate.ts';
import { recordAttempt } from '#lib/server/progress/record-attempt.ts';
import { readEventOptions } from '#lib/server/progress/attempt-log.ts';

// Punctuation is not spoken: Whisper adds or drops it as it likes. Typed answers are graded elsewhere.
const spoken = (s: string) => s.replace(/[,.!?;:…"„“”«»()–—]+/g, ' ');

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  refuseLargeRecording(request);
  const form = await recordingForm(locals.user.id, request);
  const exerciseId = form.get('exerciseId');
  if (typeof exerciseId !== 'string') throw error(400, 'expected multipart { audio, exerciseId }');

  const ms = form.get('ms');
  const event = readEventOptions(
    {
      eventId: form.get('eventId'),
      accountId: form.get('accountId'),
      occurredAt: form.get('occurredAt'),
      answer: form.get('answer'),
      ms: ms ? Number(ms) : null
    },
    locals.user.id
  );

  const ex = (await getDb().select().from(exercises).where(eq(exercises.id, exerciseId)))[0];
  if (!ex || ex.retiredAt || ex.type !== 'speaking') throw error(404, 'unknown speaking exercise');
  const expected = (ex.payload as { expected: string }).expected;

  const result = await checkRecording(locals.user.id, form, true);
  const grade = classifyAnswer(spoken(result.transcript), spoken(expected));
  if ((await recordAttempt(locals.user.id, exerciseId, grade, event)) === 'retired')
    throw error(409, 'This exercise has been removed since the page was loaded.', { code: 'retired_exercise' });
  return json({ transcript: result.transcript, result: grade, provider: result.provider });
};
