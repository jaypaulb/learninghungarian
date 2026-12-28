import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { recordSession } from '$lib/server/today/daily';
import { MAX_SEGMENTS } from '$lib/session/session';

const moment = z.number().int().min(0).max(8.64e15); // what a Date can hold
const wire = z.object({ segments: z.array(z.tuple([moment, moment])).max(MAX_SEGMENTS) });

/** `{ segments }`: when the learner was at work in a Today session, in this server's time. Safe to send again. */
export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) error(401, 'Not signed in');
  const now = Date.now();
  const { success, data } = wire.safeParse(await request.json().catch(() => null));
  if (!success) error(400, `expected { segments: [[from, to], ...] }, at most ${MAX_SEGMENTS}, in milliseconds`);
  return json({ now, summary: await recordSession(locals.user.id, data.segments, now) });
};
