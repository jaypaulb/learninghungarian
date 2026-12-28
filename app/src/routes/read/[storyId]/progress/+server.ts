import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { saveReading } from '$lib/server/stories/stories';
import { jsonBody } from '$lib/server/words/request';

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;

/** `{ position }` while reading; with `met`, the word counts of this reading, and its `readingId`, the story is finished. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.user) error(401, 'Sign in to keep your place');
  const { position, met, readingId, finishedAt } = (await jsonBody(request)) ?? {};
  if (!isCount(position)) error(400, '`position` is the number of a sentence');
  if (met !== undefined && (typeof met !== 'object' || !met || Array.isArray(met) || !Object.values(met).every(isCount)))
    error(400, '`met` says how often each word was met');
  if (met !== undefined && !z.string().uuid().safeParse(readingId).success) error(400, '`readingId` is the UUID of this reading');
  if (finishedAt !== undefined && !z.string().datetime().safeParse(finishedAt).success) error(400, '`finishedAt` is an ISO date');
  const finish = met && { readingId, met, at: finishedAt ? new Date(finishedAt) : undefined };
  if (!(await saveReading(locals.user.id, params.storyId, { position, finish }))) error(404, 'Story not found');
  return json({ ok: true });
};
