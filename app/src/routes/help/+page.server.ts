import type { PageServerLoad } from './$types';
import { topicsOf } from '$lib/server/exams/cultural';
import { contrasts, pronunciationOn } from '$lib/server/pron/client';
import { pasteAvailable } from '$lib/server/read/paste';

export const load: PageServerLoad = async () => {
  const page = { paste: await pasteAvailable(), citizenship: topicsOf('citizenship').length > 0 };
  if (!pronunciationOn()) return page;
  const { words, sentences } = await contrasts();
  return { ...page, hints: { words, sentences } };
};
