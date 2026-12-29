import type { PageServerLoad } from './$types';
import { search } from '#lib/server/dict/search.ts';

// `?q=` is how the search form works before the page's scripts have loaded.
export const load: PageServerLoad = async ({ url }) => {
  const q = url.searchParams.get('q') ?? '';
  return { q, results: await search(q, undefined, 'verb') };
};
