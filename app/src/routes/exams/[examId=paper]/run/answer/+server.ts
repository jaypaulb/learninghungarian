import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { readEventOptions } from '#lib/server/progress/attempt-log.ts';
import { changeAttempt, requireRunning, saveAnswers } from '#lib/server/exams/index.ts';

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.user) error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  if (!body || typeof body.attemptId !== 'string') error(400, 'expected { attemptId, sectionId, answers }');
  readEventOptions(body, locals.user.id); // 409 for an answer given in another account
  const { value: stale } = await changeAttempt(locals.user.id, params.examId, body.attemptId, (attempt, section) => {
    requireRunning(attempt.state, section, body.sectionId);
    return saveAnswers(attempt, section, body.answers, body.revisions);
  });
  return json({ stale });
};
