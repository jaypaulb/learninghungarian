import type { PageServerLoad } from './$types';
import { contrasts } from '$lib/server/pron/client';
import { pasteAvailable } from '$lib/server/read/paste';

export const load: PageServerLoad = async () => {
  const { words, sentences } = await contrasts();
  return { paste: await pasteAvailable(), hints: { words, sentences } };
};
