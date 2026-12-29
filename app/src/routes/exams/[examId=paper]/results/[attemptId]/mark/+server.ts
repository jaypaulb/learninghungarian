import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { markWriting } from '#lib/server/exams/writing.ts';

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.user) error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  return json(await markWriting(locals.user.id, params.examId, params.attemptId, body?.retry === true));
};
