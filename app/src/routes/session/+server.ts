import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { signedAge, signedTime } from '#lib/server/auth/signed-time.ts';
import { recordSession } from '#lib/server/today/daily.ts';
import { MAX_SEGMENTS } from '#lib/session/session.ts';

const moment = z.number().int().min(0).max(8.64e15); // what a Date can hold
const wire = z.object({ start: z.string().max(200).optional(), segments: z.array(z.tuple([moment, moment])).max(MAX_SEGMENTS) });

/**
 * `{ segments }`: when the learner was at work in a Today session, in this server's time. Safe to send again.
 * `start` is what the first answer gave: this server's proof of when it started the session, for this
 * account only. Without a valid one the session starts now, and nothing before that is counted.
 */
export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) error(401, 'Not signed in');
  const { success, data } = wire.safeParse(await request.json().catch(() => null));
  if (!success) error(400, `expected { start?, segments: [[from, to], ...] }, at most ${MAX_SEGMENTS}, in milliseconds`);
  const purpose = `session:${locals.user.id}`;
  const age = await signedAge(purpose, data.start);
  const start = age === null ? await signedTime(purpose) : data.start;
  const now = Date.now();
  return json({ now, start, summary: await recordSession(locals.user.id, data.segments, now - (age ?? 0), now) });
};
