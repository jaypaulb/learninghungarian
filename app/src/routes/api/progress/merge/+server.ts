import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { hasProgress, mergeEvents } from '$lib/server/progress/merge';
import { readEventOptions } from '$lib/server/progress/attempt-log';
import { EXERCISE_ID_MAX, GUEST_BATCH } from '$lib/guest-progress';
import { requireSameOriginJson } from '$lib/server/same-origin-json';

const body = z.object({
  events: z
    .array(
      z.object({
        // Postgres refuses NUL, which would abort the whole batch
        exerciseId: z.string().max(EXERCISE_ID_MAX).refine((s) => !s.includes('\0')),
        result: z.enum(['correct', 'accent', 'wrong']),
        eventId: z.string().uuid(),
        occurredAt: z
          .string()
          .datetime({ offset: true })
          .refine((s) => Number.isFinite(Date.parse(s))),
        selfGraded: z.enum(['hard', 'easy']).optional()
      })
    )
    .max(GUEST_BATCH)
});

/** The page asks this before it merges: an account with answers of its own is asked first. */
export const GET: RequestHandler = async ({ locals }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  return json({ accountId: locals.user.id, hasProgress: await hasProgress(locals.user.id) });
};

export const POST: RequestHandler = async ({ locals, request, url }) => {
  requireSameOriginJson(request, url);
  if (!locals.user) throw error(401, 'Not signed in');
  const raw = await request.json().catch(() => null);
  const parsed = body.safeParse(raw);
  if (!parsed.success) throw error(400, `expected { events: [{ exerciseId, result, eventId, occurredAt }] }, at most ${GUEST_BATCH}`);
  // refuses, with 409, a merge meant for an account that is no longer the signed-in one
  readEventOptions({ accountId: raw.accountId }, locals.user.id);
  const events = parsed.data.events.map((e) => ({ ...e, occurredAt: new Date(e.occurredAt) }));
  const added = await mergeEvents(locals.user.id, events);
  if (added === null) throw error(429, 'Your answers are already being added.');
  return json({ added });
};
