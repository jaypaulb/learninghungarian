import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { hasProgress, mergeEvents } from '$lib/server/progress/merge';
import { readEventOptions } from '$lib/server/progress/attempt-log';
import { GUEST_CAP } from '$lib/guest-progress';

const body = z.object({
  events: z
    .array(
      z.object({
        exerciseId: z.string(),
        result: z.enum(['correct', 'accent', 'wrong']),
        eventId: z.string().uuid(),
        occurredAt: z
          .string()
          .datetime({ offset: true })
          .refine((s) => Number.isFinite(Date.parse(s))),
        selfGraded: z.enum(['hard', 'easy']).optional()
      })
    )
    .max(GUEST_CAP)
});

/** The page asks this before it merges: an account with answers of its own is asked first. */
export const GET: RequestHandler = async ({ locals }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  return json({ hasProgress: await hasProgress(locals.user.id) });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  const raw = await request.json().catch(() => null);
  const parsed = body.safeParse(raw);
  if (!parsed.success) throw error(400, `expected { events: [{ exerciseId, result, eventId, occurredAt }] }, at most ${GUEST_CAP}`);
  // refuses, with 409, a merge meant for an account that is no longer the signed-in one
  readEventOptions({ accountId: raw.accountId }, locals.user.id);
  const events = parsed.data.events.map((e) => ({ ...e, occurredAt: new Date(e.occurredAt) }));
  return json({ added: await mergeEvents(locals.user.id, events) });
};
