import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { tasksOf } from '$lib/engine/exam-rules';
import { aiAvailable } from '$lib/server/ai/provider';
import { getAttempt } from '$lib/server/exams';
import { markingState } from '$lib/server/exams/writing';
import { misspelled } from '$lib/server/writing/submissions';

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
  return { paper: attempt.state.paper, scores: attempt.scores, finishedAt: attempt.finishedAt, texts, marking };
};
