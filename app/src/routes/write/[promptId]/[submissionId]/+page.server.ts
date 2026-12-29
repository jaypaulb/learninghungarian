import { error, redirect } from '@sveltejs/kit';
import { findPrompt } from '#lib/server/writing/prompts.ts';
import { getSubmission } from '#lib/server/writing/submissions.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
  if (!locals.user) throw redirect(303, '/login');
  const { promptId, submissionId } = params;
  const submission = /^[0-9a-f-]{36}$/i.test(submissionId) ? await getSubmission(locals.user.id, submissionId) : null;
  if (!submission || submission.promptId !== promptId) throw error(404, 'There is no such text.');
  const { text, feedback, scores, createdAt } = submission;
  // A task can have been taken away since; the text stays readable.
  return { submission: { id: submissionId, promptId, text, feedback, scores, createdAt }, prompt: findPrompt(promptId) ?? null };
};
