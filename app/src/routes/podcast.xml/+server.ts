import { error } from '@sveltejs/kit';
import { isSwitchedOff } from '#lib/features.ts';
import { episodes, rss } from '#lib/server/podcast.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
  const voice = url.searchParams.get('voice') ?? 'f';
  const level = url.searchParams.get('level') ?? '';
  if (voice !== 'f' && voice !== 'm') error(404);
  const items = (await episodes()).filter((e) => !level || e.level === level);
  if (!items.length) error(404);
  return new Response(rss(url.origin, items, voice, level, !isSwitchedOff('/read')), {
    headers: { 'content-type': 'application/rss+xml; charset=utf-8' }
  });
};
