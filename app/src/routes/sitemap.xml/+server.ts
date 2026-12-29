import { error } from '@sveltejs/kit';
import { sitemap } from '#lib/server/seo/sitemap.ts';
import type { RequestHandler } from './$types';

// Each file there registers its pages (docs/build-agent-handbook.md, "Public pages").
import.meta.glob('../../lib/server/seo/sources/*.ts', { eager: true });

// url.origin is the ORIGIN environment variable in the built app.
export const GET: RequestHandler = async ({ url }) => {
  const body = await sitemap(url.origin, url.searchParams.get('source'), Number(url.searchParams.get('page') ?? 1));
  if (!body) error(404, 'No such sitemap');
  return new Response(body, { headers: { 'content-type': 'application/xml; charset=utf-8' } });
};
