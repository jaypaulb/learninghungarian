import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getAttempt } from '$lib/server/exams';
import { markSpeaking, speakingAvailable, unmarkedSections } from '$lib/server/exams/speaking';
import { QuotaError } from '$lib/server/ai/metering';
import { record, tooMany } from '$lib/server/auth/rate-limit';

export const load: PageServerLoad = async ({ locals, params }) => {
  if (!locals.user) redirect(303, '/login');
  const attempt = await getAttempt(locals.user.id, params.examId, params.attemptId);
  if (!attempt.finishedAt || !attempt.scores) redirect(303, `/exams/${params.examId}/run`);
  const canMark = unmarkedSections(attempt.state).length > 0 && (await speakingAvailable());
  return { paper: attempt.state.paper, scores: attempt.scores, speaking: attempt.state.speaking ?? {}, canMark, finishedAt: attempt.finishedAt };
};

export const actions: Actions = {
  mark: async ({ locals, params }) => {
    if (!locals.user) redirect(303, '/login');
    const key = `conversation:${locals.user.id}`;
    if (tooMany(key, 30, 60_000)) return fail(429, { message: 'Too many requests. Wait a minute and try again.' });
    record(key);
    try {
      await markSpeaking(locals.user.id, params.examId, params.attemptId);
    } catch (e) {
      if (e instanceof QuotaError) return fail(429, { message: e.message });
      if (e && typeof e === 'object' && 'status' in e && e.status === 404) throw e;
      console.error('exam marking error:', e);
      return fail(502, { message: 'The feedback could not be prepared. Your talk is saved: try again in a moment.' });
    }
  }
};
