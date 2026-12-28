import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireSameOriginJson } from '$lib/server/same-origin-json';
import { LEVELS, type Level } from '$lib/placement';
import { placementServed, savePlacement } from '$lib/server/placement';

export const POST: RequestHandler = async ({ locals, request, url }) => {
  if (!placementServed) error(404, 'Not found');
  requireSameOriginJson(request, url);
  if (!locals.user) error(401, 'Sign in to save a result');
  const body = await request.json().catch(() => null);
  if (!LEVELS.includes(body?.level)) error(400, 'Unknown level');
  await savePlacement(locals.user.id, body.level as Level);
  return json({ ok: true });
};
