import type { RequestHandler } from './$types';
import icon from './icon.svg?raw';

// A route and not a static file: the Node adapter sends static files outside /_app without a cache header.
// As long as the file server gives images (deploy/hal/nyolc-static.nginx.conf).
export const GET: RequestHandler = () =>
  new Response(icon, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=2592000' } });
