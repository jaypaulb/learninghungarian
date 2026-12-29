import type { PageServerLoad } from './$types';
import { topicsOf } from '#lib/server/exams/cultural.ts';
import { contrasts, pronunciationOn } from '#lib/server/pron/client.ts';
import { pasteAvailable } from '#lib/server/read/paste.ts';

export const load: PageServerLoad = async () => {
  const page = { paste: await pasteAvailable(), citizenship: topicsOf('citizenship').length > 0 };
  if (!pronunciationOn()) return page;
  const { words, sentences } = await contrasts();
  return { ...page, hints: { words, sentences } };
};
