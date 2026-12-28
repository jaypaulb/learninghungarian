import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getAttempt } from '$lib/server/exams';

export const load: PageServerLoad = async ({ locals, params }) => {
  if (!locals.user) redirect(303, '/login');
  const attempt = await getAttempt(locals.user.id, params.examId, params.attemptId);
  if (!attempt.finishedAt || !attempt.scores) redirect(303, `/exams/${params.examId}/run`);
  return { paper: attempt.state.paper, scores: attempt.scores, finishedAt: attempt.finishedAt };
};
