import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { markWriting } from '$lib/server/exams/writing';

export const POST: RequestHandler = async ({ locals, params }) => {
  if (!locals.user) error(401, 'Not signed in');
  return json(await markWriting(locals.user.id, params.examId, params.attemptId));
};
