import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isSwitchedOff } from '#lib/features.ts';
import { storableAnswer } from '#lib/read/dictation.ts';
import { recordDrillAnswer } from '#lib/server/drills/record.ts';
import { isQuizRef, recordQuizAnswer } from '#lib/server/exams/cultural.ts';
import { recordDictation } from '#lib/server/stories/listening.ts';
import { recordAttempt } from '#lib/server/progress/record-attempt.ts';
import { readEventOptions } from '#lib/server/progress/attempt-log.ts';

const VALID = new Set(['correct', 'accent', 'wrong']);

/** One answer to an exercise of a lesson or checkpoint (`exerciseId`), or to a drill item, a dictated story sentence or a question of an exam topic's quiz (`ref`, with `eventId` and `accountId`). */
export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  if (!body || typeof (body.exerciseId ?? body.ref) !== 'string' || !VALID.has(body.result)) {
    throw error(400, 'expected { exerciseId or ref: string, result: correct|accent|wrong }');
  }
  const event = readEventOptions(body, locals.user.id);
  if (body.exerciseId === undefined || body.exerciseId === null) {
    // Without them a replay counts twice, or for whoever is signed in now.
    if (!body.eventId || !body.accountId) throw error(400, 'an answer with a ref needs eventId and accountId');
    const story = body.ref.startsWith('story:');
    if (story && !storableAnswer(event.answerText ?? '')) throw error(400, 'answer is too long or not well-formed text');
    const [area, record] = story
      ? ['/read', recordDictation]
      : isQuizRef(body.ref)
        ? ['/exams', recordQuizAnswer]
        : ['/practice', recordDrillAnswer];
    const options = { ...event, endsRound: body.endsRound === true };
    if (isSwitchedOff(area) || !(await record(locals.user.id, body.ref, body.result, options))) throw error(404, 'no such item');
    return json({ ok: true });
  }
  // 409 makes the page load again, without the exercise (send-answer.ts).
  if ((await recordAttempt(locals.user.id, body.exerciseId, body.result, event)) === 'retired')
    throw error(409, 'This exercise has been removed since the page was loaded.', { code: 'retired_exercise' });
  return json({ ok: true });
};
