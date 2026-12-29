// A timed clip by its take (src/lib/offline/take.ts): these bytes or nothing, so that no word times are
// ever laid over another recording, whatever a browser or another host still holds under the clip's own address.
import { error } from '@sveltejs/kit';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { part } from '$lib/offline/range';
import { TAKE, takeOf } from '$lib/offline/take';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params: { take, voice, file }, request, url }) => {
  // the whole path again: it says which names can be a file at all
  if (!TAKE.test(url.pathname)) error(404);
  const bytes = await readFile(join('static', 'audio', voice, file)).catch(() => null);
  if (!bytes || (await takeOf(new Uint8Array(bytes))) !== take) error(404);
  const whole = new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes' } });
  const answer = await part(whole, request.headers.get('range'));
  answer.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  return answer;
};
