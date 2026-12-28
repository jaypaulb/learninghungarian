import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isSwitchedOff } from '$lib/features';
import { record, tooMany } from '$lib/server/auth/rate-limit';
import { MAX_QUERY, search } from '$lib/server/dict/search';

/** Room for fast typing, as the page asks at most once per pause of 200 ms. */
export const _PER_MINUTE = 240;

/** Public and read-only: `?q=<Hungarian or English>`, and `&pos=verb` for verbs only. A query that is too long is 400, an empty one finds nothing. */
export const GET: RequestHandler = async ({ url, getClientAddress }) => {
  if (isSwitchedOff('/dictionary')) error(404, 'Not found');
  const key = `dictionary:${getClientAddress()}`;
  if (tooMany(key, _PER_MINUTE, 60_000)) error(429, 'Too many searches. Try again in a minute.');
  record(key);
  const q = url.searchParams.get('q') ?? '';
  if (q.length > MAX_QUERY) error(400, `Search for at most ${MAX_QUERY} characters`);
  const pos = url.searchParams.get('pos') ?? undefined;
  if (pos !== undefined && pos !== 'verb') error(400, 'pos can only be verb');
  return json({ results: await search(q, undefined, pos) });
};
