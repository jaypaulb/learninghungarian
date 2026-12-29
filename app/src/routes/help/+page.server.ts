import type { PageServerLoad } from './$types';
import { contrasts, pronunciationOn } from '$lib/server/pron/client';
import { pasteAvailable } from '$lib/server/read/paste';

export const load: PageServerLoad = async () => {
  if (!pronunciationOn()) return { paste: await pasteAvailable() };
  const { words, sentences } = await contrasts();
  return { paste: await pasteAvailable(), hints: { words, sentences } };
};
