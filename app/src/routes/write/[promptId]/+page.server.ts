import { error, redirect } from '@sveltejs/kit';
import { aiAvailable } from '#lib/server/ai/provider.ts';
import { findPrompt } from '#lib/server/writing/prompts.ts';
import { submissionsToday } from '#lib/server/writing/submissions.ts';
import { DAILY_SUBMISSIONS } from '#lib/writing.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
  if (!locals.user) throw redirect(303, '/login');
  const prompt = findPrompt(params.promptId);
  if (!prompt) throw error(404, 'There is no such writing task.');
  return {
    // The model answer is shown with the result, after the learner has written.
    prompt: { ...prompt, model: undefined },
    aiAvailable: await aiAvailable('writing_feedback'),
    left: Math.max(0, DAILY_SUBMISSIONS - (await submissionsToday(locals.user.id)))
  };
};
