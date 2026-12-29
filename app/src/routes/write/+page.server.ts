import { redirect } from '@sveltejs/kit';
import { findPrompt, PROMPTS } from '#lib/server/writing/prompts.ts';
import { mySubmissions } from '#lib/server/writing/submissions.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user) throw redirect(303, '/login');
  return {
    prompts: PROMPTS.map(({ id, level, kind, prompt }) => ({ id, level, kind, title: prompt.en })),
    submissions: (await mySubmissions(locals.user.id)).map((s) => ({
      ...s,
      title: findPrompt(s.promptId)?.prompt.en ?? s.promptId
    }))
  };
};
