import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { LEVELS, type Level } from '#lib/placement.ts';
import { restartPlan } from '#lib/server/exams/plan.ts';
import { placementServed, savePlacement } from '#lib/server/placement.ts';

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!placementServed) error(404, 'Not found');
  if (!locals.user) error(401, 'Sign in to save a result');
  const body = await request.json().catch(() => null);
  if (!LEVELS.includes(body?.level)) error(400, 'Unknown level');
  await savePlacement(locals.user.id, body.level as Level);
  await restartPlan(locals.user.id);
  return json({ ok: true });
};
