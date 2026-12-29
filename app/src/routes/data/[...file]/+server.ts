import { error } from '@sveltejs/kit';
import { download } from '#lib/server/exports.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
  const file = params.file;
  const body = await download(file);
  if (!body) error(404, 'Download not found');
  const type = file.endsWith('.tsv') ? 'text/tab-separated-values' : file.endsWith('.yaml') ? 'application/yaml' : 'text/plain';
  return new Response(body, {
    headers: {
      'Content-Type': type + '; charset=utf-8',
      'Content-Disposition': `attachment; filename="${file.split('/').pop()}"`,
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
      Vary: 'Cookie'
    }
  });
};
