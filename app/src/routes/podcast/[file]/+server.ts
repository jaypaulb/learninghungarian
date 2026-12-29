import { error } from '@sveltejs/kit';
import { openAsBlob } from 'node:fs';
import { join } from 'node:path';
import { directory, episodes } from '#lib/server/podcast.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request, url }) => {
  const { file } = params;
  if (!/^[a-f0-9]{64}\.mp3$/.test(file) || !(await episodes()).some((e) => e.f.file === file || e.m.file === file)) error(404);
  const audio = await openAsBlob(join(directory, file));
  const size = audio.size;
  const headers = new Headers({ 'content-type': 'audio/mpeg', 'accept-ranges': 'bytes' });
  headers.set('cache-control', url.searchParams.get('v') === file.slice(0, 12)
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=2592000');
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  let start = 0, end = size - 1;
  if (range) {
    start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    if (range[1] && range[2]) end = Math.min(end, Number(range[2]));
    if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    headers.set('content-range', `bytes ${start}-${end}/${size}`);
  }
  headers.set('content-length', String(end - start + 1));
  return new Response(audio.slice(start, end + 1), { status: range ? 206 : 200, headers });
};
