import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireSameOriginJson } from '$lib/server/same-origin-json';
import { CAN_DO, setTick } from '$lib/server/placement';

const IDS = new Set(CAN_DO.flatMap((l) => l.statements.map((s) => s.id)));

export const POST: RequestHandler = async ({ locals, request, url }) => {
  requireSameOriginJson(request, url);
  if (!locals.user) error(401, 'Sign in to save a tick');
  const body = await request.json().catch(() => null);
  if (!IDS.has(body?.id) || typeof body.done !== 'boolean') error(400, 'Unknown statement');
  await setTick(locals.user.id, body.id, body.done);
  return json({ ok: true });
};
