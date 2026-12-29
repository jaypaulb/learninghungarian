import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { changeAttempt, requireRunning } from '#lib/server/exams/index.ts';
import { speakingAvailable } from '#lib/server/exams/speaking.ts';
import { readRecording, refuseLargeRecording } from '#lib/server/speech/recording.ts';

// A recording is read only while the learner is sitting a speaking section that can use it.
export const POST: RequestHandler = async ({ locals, params, request, url }) => {
  if (!locals.user) error(401, 'Not signed in');
  refuseLargeRecording(request);
  const attemptId = url.searchParams.get('attemptId') ?? '';
  await changeAttempt(locals.user.id, params.examId, attemptId, (attempt, section) => {
    requireRunning(attempt.state, section, url.searchParams.get('sectionId'));
    if (section.kind !== 'speaking') error(409, 'This section is closed');
  });
  if (!(await speakingAvailable())) error(409, 'Nothing can use a recording at the moment.');
  return json({ transcript: await readRecording(locals.user.id, request) });
};
