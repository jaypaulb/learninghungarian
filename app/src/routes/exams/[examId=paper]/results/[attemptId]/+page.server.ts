import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { tasksOf } from '#lib/engine/exam-rules.ts';
import { record, tooMany } from '#lib/server/auth/rate-limit.ts';
import { QuotaError } from '#lib/server/ai/metering.ts';
import { aiAvailable } from '#lib/server/ai/provider.ts';
import { getAttempt } from '#lib/server/exams/index.ts';
import { markSpeaking, speakingAvailable, unmarkedSections } from '#lib/server/exams/speaking.ts';
import { markingState } from '#lib/server/exams/writing.ts';
import { misspelled } from '#lib/server/writing/submissions.ts';

export const load: PageServerLoad = async ({ locals, params }) => {
  if (!locals.user) redirect(303, '/login');
  const attempt = await getAttempt(locals.user.id, params.examId, params.attemptId);
  if (!attempt.finishedAt || !attempt.scores) redirect(303, `/exams/${params.examId}/run`);
  const tasks = attempt.state.paper.sections.filter((s) => s.kind === 'writing').flatMap(tasksOf);
  const texts = Object.fromEntries(
    await Promise.all(
      tasks.map(async (t) => {
        const text = (attempt.answers[t.id] as string | undefined) ?? '';
        return [t.id, { text, spelling: await misspelled(text) }] as const;
      })
    )
  );
  const marking = tasks.length ? markingState(attempt, await aiAvailable('exam_scoring')) : null;
  const canMark = unmarkedSections(attempt.state).length > 0 && (await speakingAvailable());
  return { paper: attempt.state.paper, scores: attempt.scores, finishedAt: attempt.finishedAt, texts, marking, speaking: attempt.state.speaking ?? {}, canMark };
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
