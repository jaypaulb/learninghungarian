import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isSwitchedOff } from '#lib/features.ts';
import { MAX_QUERY, search } from '#lib/server/dict/search.ts';

/** Public and read-only: `?q=<Hungarian or English>`, and `&pos=verb` for verbs only. A query that is too long is 400, an empty one finds nothing. */
export const GET: RequestHandler = async ({ url }) => {
  if (isSwitchedOff('/dictionary')) error(404, 'Not found');
  const q = url.searchParams.get('q') ?? '';
  if (q.length > MAX_QUERY) error(400, `Search for at most ${MAX_QUERY} characters`);
  const pos = url.searchParams.get('pos') ?? undefined;
  if (pos !== undefined && pos !== 'verb') error(400, 'pos can only be verb');
  return json({ results: await search(q, undefined, pos) });
};
