import type { PageServerLoad } from './$types';
import { search, starterWords } from '#lib/server/dict/search.ts';

// `?q=` is how the search form works before the page's scripts have loaded.
export const load: PageServerLoad = async ({ url }) => {
  const q = url.searchParams.get('q') ?? '';
  const [results, starters] = await Promise.all([search(q), starterWords()]);
  return { q, results, starters };
};
